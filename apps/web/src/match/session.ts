import {
  createGame,
  currentPrompt,
  decide,
  submitPlan,
  type Decision,
  type GameState,
  type GameEvent,
  type OrderPlan,
  type PlayerId,
  type Prompt,
} from '@arena/engine';
import { eventText } from './presentation';
import { validateOrderPlan } from './planning';
import {
  DEFAULT_P1_PRESET,
  DEFAULT_P2_PRESET,
  makeSetups,
  type PresetId,
} from './presets';

export type MatchScreen = 'planning' | 'pass' | 'prompt' | 'notable' | 'victory';

export interface MatchConfig {
  readonly p1Preset: PresetId;
  readonly p2Preset: PresetId;
  readonly seed: number;
}

export interface MatchPass {
  readonly from: PlayerId;
  readonly to: PlayerId;
  readonly reason: 'planning' | 'prompt';
  readonly round: number;
  readonly title: string;
  readonly detail: string;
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
  readonly viewer: PlayerId;
  readonly screen: MatchScreen;
  readonly pass: MatchPass | null;
  readonly prompt: Prompt | null;
  readonly notable: readonly LogEntry[];
  readonly logEntries: readonly LogEntry[];
  readonly matchId: number;
  readonly round: number;
  readonly config: MatchConfig;
}

export interface MatchSession {
  readonly view: MatchView;
  lockOrders(plan: OrderPlan): void;
  answer(decision: Decision): void;
  acknowledgeNotable(): void;
  confirmPass(): void;
  reset(config: MatchConfig): void;
  subscribe(listener: (view: MatchView) => void): () => void;
}

export function randomSeed(): number {
  const time = Date.now() >>> 0;
  const noise = Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
  return (time ^ noise) >>> 0;
}

export function defaultMatchConfig(seed: number = randomSeed()): MatchConfig {
  return { p1Preset: DEFAULT_P1_PRESET, p2Preset: DEFAULT_P2_PRESET, seed };
}

function nextPlanner(state: GameState): PlayerId | null {
  if (state.phase !== 'planning') return null;
  if (!state.locked[0]) return 0;
  if (!state.locked[1]) return 1;
  return null;
}

function require(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function createMatchSession(initialConfig: MatchConfig): MatchSession {
  let config = initialConfig;
  let state!: GameState;
  let viewer: PlayerId = 0;
  let screen: MatchScreen = 'planning';
  let pass: MatchPass | null = null;
  let logEntries: LogEntry[] = [];
  let pendingNotable: LogEntry[] = [];
  let eventCursor = 0;
  let logRound = 1;
  let matchId = 0;
  let currentView!: MatchView;
  const listeners = new Set<(view: MatchView) => void>();

  const makePass = (to: PlayerId, reason: 'planning' | 'prompt'): MatchPass => {
    if (reason === 'planning') {
      return {
        from: viewer,
        to,
        reason,
        round: state.round,
        title: `Pass to Player ${to + 1}`,
        detail: `Round ${state.round} planning. Player ${to + 1} writes orders in secret.`,
      };
    }
    return {
      from: viewer,
      to,
      reason,
      round: state.round,
      title: `Pass to Player ${to + 1}`,
      detail: `Player ${to + 1} has a decision to make. Hand over the device to continue.`,
    };
  };

  const resolveScreen = (): void => {
    if (pendingNotable.length > 0) {
      screen = 'notable';
      pass = null;
      return;
    }
    if (state.phase === 'finished') {
      screen = 'victory';
      pass = null;
      return;
    }
    if (state.pending) {
      if (state.pending.chooser === viewer) {
        screen = 'prompt';
        pass = null;
      } else {
        screen = 'pass';
        pass = makePass(state.pending.chooser, 'prompt');
      }
      return;
    }
    const planner = nextPlanner(state);
    if (planner === null) {
      screen = 'victory';
      pass = null;
      return;
    }
    if (planner === viewer) {
      screen = 'planning';
      pass = null;
    } else {
      screen = 'pass';
      pass = makePass(planner, 'planning');
    }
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
      if (entry.notable && event.type !== 'gameOver') {
        pendingNotable.push(entry);
      }
    }
  };

  const buildView = (): MatchView => ({
    state,
    viewer,
    screen,
    pass,
    prompt: screen === 'prompt' ? currentPrompt(state) : null,
    notable: pendingNotable.slice(),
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

  const advance = (): void => {
    processEvents();
    resolveScreen();
    publish();
  };

  const reset = (nextConfig: MatchConfig): void => {
    config = nextConfig;
    state = createGame(makeSetups(config.p1Preset, config.p2Preset), config.seed);
    viewer = 0;
    screen = 'planning';
    pass = null;
    logEntries = [];
    pendingNotable = [];
    eventCursor = 0;
    logRound = 1;
    matchId += 1;
    processEvents();
    resolveScreen();
    publish();
  };

  reset(initialConfig);

  return {
    get view() {
      return currentView;
    },

    lockOrders: (plan) => {
      require(screen === 'planning', 'Orders can only be locked during planning');
      const error = validateOrderPlan(state, viewer, plan);
      if (error) throw new Error(error);
      submitPlan(state, viewer, plan);
      advance();
    },

    answer: (decision) => {
      require(
        screen === 'prompt' && state.pending !== null,
        'There is no prompt waiting for this player',
      );
      decide(state, decision);
      advance();
    },

    acknowledgeNotable: () => {
      require(screen === 'notable', 'There are no notable events to acknowledge');
      pendingNotable = [];
      resolveScreen();
      publish();
    },

    confirmPass: () => {
      require(screen === 'pass' && pass !== null, 'There is no pass waiting to be confirmed');
      viewer = pass.to;
      pass = null;
      resolveScreen();
      publish();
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
  };
}
