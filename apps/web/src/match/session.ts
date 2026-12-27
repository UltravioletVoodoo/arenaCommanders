import {
  createGame,
  currentPrompt,
  decide,
  submitPlan,
  withEventObserver,
  type Decision,
  type GameState,
  type GameEvent,
  type OrderPlan,
  type PlayerId,
  type PlayerSetup,
  type Prompt,
} from '@arena/engine';
import { answerPrompt, planOrders } from '@arena/ai';
import { eventText } from './presentation';
import { snapshotState, type PresentationFrame } from './frames';
import { validateOrderPlan } from './planning';
import {
  DEFAULT_P1_PRESET,
  DEFAULT_P2_PRESET,
  makePresetSetup,
  type PresetId,
} from './presets';
import { rosterFromPreset, toPlayerSetup, type MusterRoster } from '../muster/roster';

/** The human always sits in the bottom seat and owns Player 1. */
export const HUMAN_SEAT: PlayerId = 0;
/** The AI opponent owns Player 2. */
export const AI_SEAT: PlayerId = 1;

export type MatchScreen = 'planning' | 'prompt' | 'victory' | 'presenting' | 'waiting';

/** Why the local player has no action while the online match is waiting. */
export type WaitKind = 'opponent-plan' | 'opponent-decision' | 'paused';

export interface MatchConfig {
  /** The human's drafted roster, including soldier names, kit and deployment tiles. */
  readonly p1Roster: MusterRoster;
  /** The AI army, chosen before the human begins mustering. */
  readonly p2Preset: PresetId;
  readonly seed: number;
}

export interface LogEntry {
  readonly id: number;
  readonly type: string;
  readonly text: string;
  readonly notable: boolean;
  readonly round: number;
}

export interface MatchView {
  readonly state: GameState;
  readonly screen: MatchScreen;
  readonly prompt: Prompt | null;
  readonly logEntries: readonly LogEntry[];
  readonly matchId: number;
  readonly round: number;
  readonly config: MatchConfig;
  /** Which engine seat the person at this screen controls. Defaults to Player 1. */
  readonly localSeat?: PlayerId;
  /** Online-only explanation such as waiting, disconnect or a verification stop. */
  readonly notice?: string | null;
  /**
   * Online-only reason for a `waiting` screen, so the state ribbon can say
   * whose planning or decision the local player is waiting on. Local play
   * never sets it. The opponent's pending prompt itself is not exposed.
   */
  readonly waitKind?: WaitKind;
  /** Online concession result; when omitted, the engine's winner is used. */
  readonly result?: PlayerId | 'draw' | null;
}

export interface MatchSession {
  readonly view: MatchView;
  lockOrders(plan: OrderPlan): void;
  answer(decision: Decision): void;
  reset(config: MatchConfig): void;
  subscribe(listener: (view: MatchView) => void): () => void;
  /** Return the frames captured since the last call, oldest first. */
  takeFrames(): PresentationFrame[];
}

export function randomSeed(): number {
  const time = Date.now() >>> 0;
  const noise = Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
  return (time ^ noise) >>> 0;
}

export function defaultMatchConfig(seed: number = randomSeed()): MatchConfig {
  return { p1Roster: rosterFromPreset(DEFAULT_P1_PRESET), p2Preset: DEFAULT_P2_PRESET, seed };
}

/** Test and quick-start helper: build a config from two preset army ids. */
export function presetMatchConfig(
  p1Preset: PresetId,
  p2Preset: PresetId,
  seed: number,
): MatchConfig {
  return { p1Roster: rosterFromPreset(p1Preset), p2Preset, seed };
}

/** Engine deployment setups for a match config: human roster plus AI preset. */
export function setupsForConfig(config: MatchConfig): [PlayerSetup, PlayerSetup] {
  return [toPlayerSetup(config.p1Roster, HUMAN_SEAT), makePresetSetup(config.p2Preset, AI_SEAT)];
}

function require(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Upper bound on automatic AI steps per drive; guards against a stuck engine or AI. */
const MAX_DRIVE_STEPS = 100_000;

export function createMatchSession(initialConfig: MatchConfig): MatchSession {
  let config = initialConfig;
  let state!: GameState;
  let screen: MatchScreen = 'planning';
  let aiPlan: OrderPlan | null = null;
  let logEntries: LogEntry[] = [];
  let eventCursor = 0;
  let logRound = 1;
  let matchId = 0;
  let currentView!: MatchView;
  let pendingFrames: PresentationFrame[] = [];
  const listeners = new Set<(view: MatchView) => void>();

  /** Run an engine action and capture a state snapshot for every event it emits. */
  const recordFrames = (run: () => void): void => {
    withEventObserver((event, liveState) => {
      pendingFrames.push({
        event,
        eventIndex: liveState.events.length - 1,
        state: snapshotState(liveState),
      });
    }, run);
  };

  const processEvents = (): void => {
    for (; eventCursor < state.events.length; eventCursor += 1) {
      const event: GameEvent = state.events[eventCursor]!;
      if (event.type === 'roundStart' && typeof event.round === 'number') {
        logRound = event.round;
      }
      const entry: LogEntry = {
        id: eventCursor,
        type: event.type,
        text: eventText(event, state),
        notable: event.notable === true,
        round: typeof event.round === 'number' ? event.round : logRound,
      };
      logEntries.push(entry);
    }
  };

  const buildView = (): MatchView => ({
    state,
    screen,
    prompt: screen === 'prompt' ? currentPrompt(state) : null,
    logEntries: logEntries.slice(),
    matchId,
    round: state.round,
    config,
  });

  const publish = (): void => {
    currentView = buildView();
    for (const listener of listeners) {
      listener(currentView);
    }
  };

  /**
   * Resolve everything that does not need the human: answer AI prompts with
   * @arena/ai and plan the AI's round. Stops (and publishes) at the next human
   * decision, victory, or planning phase. The AI plan is
   * computed when planning begins, before any human orders are submitted, so
   * it can never depend on them; it stays in this closure until the human locks.
   */
  const drive = (): void => {
    for (let step = 0; step < MAX_DRIVE_STEPS; step += 1) {
      processEvents();
      if (state.phase === 'finished') {
        screen = 'victory';
        publish();
        return;
      }
      if (state.phase === 'planning') {
        if (aiPlan === null) aiPlan = planOrders(state, AI_SEAT);
        screen = 'planning';
        publish();
        return;
      }
      const prompt = currentPrompt(state);
      if (!prompt) {
        throw new Error('Engine stopped during execution without a pending prompt');
      }
      if (prompt.chooser === HUMAN_SEAT) {
        screen = 'prompt';
        publish();
        return;
      }
      decide(state, answerPrompt(state, prompt));
    }
    throw new Error('AI did not settle');
  };

  const reset = (nextConfig: MatchConfig): void => {
    config = nextConfig;
    state = createGame(setupsForConfig(config), config.seed);
    screen = 'planning';
    aiPlan = null;
    logEntries = [];
    eventCursor = 0;
    logRound = 1;
    matchId += 1;
    pendingFrames = [];
    recordFrames(drive);
    // Reset starts at a clean planning state; initial frames are not animated.
    pendingFrames = [];
  };

  reset(initialConfig);

  return {
    get view() {
      return currentView;
    },

    lockOrders: (plan) => {
      require(
        screen === 'planning' && state.phase === 'planning' && !state.locked[HUMAN_SEAT],
        'Orders can only be locked during planning',
      );
      const error = validateOrderPlan(state, HUMAN_SEAT, plan);
      if (error) throw new Error(error);
      let ai = aiPlan ?? planOrders(state, AI_SEAT);
      // The stored plan always matches normal play; recompute defensively if
      // the state is no longer the one the plan was prepared for.
      if (validateOrderPlan(state, AI_SEAT, ai) !== null) {
        ai = planOrders(state, AI_SEAT);
      }
      aiPlan = null;
      recordFrames(() => {
        submitPlan(state, HUMAN_SEAT, plan);
        submitPlan(state, AI_SEAT, ai);
        drive();
      });
    },

    answer: (decision) => {
      require(
        screen === 'prompt' &&
          state.pending !== null &&
          state.pending.chooser === HUMAN_SEAT,
        'There is no prompt waiting for this player',
      );
      recordFrames(() => {
        decide(state, decision);
        drive();
      });
    },

    reset: (nextConfig) => {
      reset(nextConfig);
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    takeFrames: () => {
      const taken = pendingFrames;
      pendingFrames = [];
      return taken;
    },
  };
}
