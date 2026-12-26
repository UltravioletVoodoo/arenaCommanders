import type { Decision, GameState, OrderPlan, PlayerId } from '@arena/engine';
import type { MatchFrame, OnlineMatch } from '@arena/net';
import type { FramePlayer } from '../animation/animator';
import { cuesForFrame } from '../animation/cues';
import type { FrameSoundPlayer } from '../audio/player';
import type { PresentationFrame } from '../match/frames';
import { eventText } from '../match/presentation';
import type { LogEntry, MatchView } from '../match/session';
import './online.css';

let nextOnlineMatchId = 1_000_000;

export interface OnlinePresenterOptions {
  readonly match: OnlineMatch;
  readonly seat: PlayerId;
  readonly player: FramePlayer;
  /** Client-local combat sounds, offered every presented frame. */
  readonly sound?: FrameSoundPlayer;
  readonly reducedMotion?: boolean;
  readonly schedule?: (callback: () => void, delayMs: number) => unknown;
}

/**
 * Drives the existing board UI from verified OnlineMatch state. Local input
 * only records a signed choice; a view transition appears when OnlineMatch has
 * accepted it. Remote decisions arrive through the same callback path.
 */
export function createOnlinePresenter(options: OnlinePresenterOptions) {
  const match = options.match;
  const seat = options.seat;
  const player = options.player;
  const sound = options.sound;
  const reducedMotion = options.reducedMotion === true;
  const schedule =
    options.schedule ??
    ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs));

  const config = {
    p1Roster: { soldiers: [] },
    p2Preset: 'men-at-arms' as const,
    seed: match.descriptor.seed,
  };
  // Never collide with the local AI presenter's incrementing small ids: the
  // planning layer keys draft/stance resets on (matchId, round, seat).
  const uiMatchId = nextOnlineMatchId++;

  const listeners = new Set<(view: MatchView) => void>();
  let queue: MatchFrame[] = [];
  let previousState: GameState = match.state!;
  let shownState: GameState = match.state!;
  let shownLogEnd = -1;
  let busy = false;
  let runId = 0;
  let notice: string | null = null;
  let speed = 1;
  let currentView: MatchView;

  const allLogEntries = (state: GameState): LogEntry[] =>
    state.events.map((event, index) => ({
      id: index,
      type: event.type,
      text: eventText(event, state),
      notable: event.notable === true,
      round: typeof event.round === 'number' ? event.round : state.round,
    }));

  const publish = (view: MatchView): void => {
    currentView = view;
    for (const listener of listeners) listener(view);
  };

  const waitingNotice = (): string | null => {
    if (notice) return notice;
    if (match.blocked) return `Match paused: ${match.blocked}`;
    return null;
  };

  const restingView = (): MatchView => {
    const state = match.state!;
    const logEntries = allLogEntries(state);
    const log = { logEntries, matchId: uiMatchId, round: state.round, config, localSeat: seat };
    const paused = waitingNotice();

    if (match.phase === 'finished' || match.resignedBy !== null) {
      return {
        ...log,
        state,
        screen: 'victory',
        prompt: null,
        result: match.result,
        ...(paused ? { notice: paused } : {}),
      };
    }
    if (match.blocked) {
      return { ...log, state, screen: 'waiting', prompt: null, notice: waitingNotice()!, waitKind: 'paused' };
    }
    if (state.phase === 'planning' && match.hasPlanCommitted(state.round)) {
      return {
        ...log,
        state,
        screen: 'waiting',
        prompt: null,
        waitKind: 'opponent-plan',
        ...(paused ? { notice: paused } : {}),
      };
    }
    const prompt = match.pending;
    if (prompt) {
      if (prompt.chooser === seat) {
        return { ...log, state, screen: 'prompt', prompt, ...(paused ? { notice: paused } : {}) };
      }
      return {
        ...log,
        state,
        screen: 'waiting',
        prompt: null,
        waitKind: 'opponent-decision',
        ...(paused ? { notice: paused } : {}),
      };
    }
    return { ...log, state, screen: 'planning', prompt: null, ...(paused ? { notice: paused } : {}) };
  };

  const presentingView = (state: GameState, logEnd: number): MatchView => {
    const authoritative = match.state!;
    const logEntries = allLogEntries(authoritative);
    return {
      state,
      screen: 'presenting',
      prompt: null,
      logEntries: logEnd >= 0 ? logEntries.slice(0, logEnd + 1) : [],
      matchId: uiMatchId,
      round: state.round,
      config,
      localSeat: seat,
    };
  };

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (ms <= 0) {
        resolve();
        return;
      }
      schedule(resolve, ms);
    });

  const play = async (id: number): Promise<void> => {
    busy = true;
    while (queue.length > 0 && id === runId) {
      const frame = queue.shift()!;
      const presentationFrame: PresentationFrame = {
        event: frame.event,
        eventIndex: frame.eventIndex,
        state: frame.state,
      };
      const plan = cuesForFrame(frame.event, previousState, frame.state);
      // Sounds follow every presented event, including cue-less injury/death
      // frames that skip the animator.
      sound?.play(frame.event, speed);
      if (plan.cues.length > 0 && plan.duration > 0) {
        publish(presentingView(previousState, shownLogEnd));
        player.play(previousState, presentationFrame, plan);
        await wait(plan.duration / speed);
        if (id !== runId) return;
        previousState = frame.state;
        shownState = frame.state;
        shownLogEnd = frame.eventIndex;
        publish(presentingView(shownState, shownLogEnd));
        // Let the settled result breathe before the next beat starts.
        if (plan.hold > 0) {
          await wait(plan.hold / speed);
          if (id !== runId) return;
        }
      } else {
        previousState = frame.state;
        shownState = frame.state;
        shownLogEnd = frame.eventIndex;
      }
    }
    if (id !== runId) return;
    busy = false;
    publish(restingView());
  };

  const onMatchChange = (): void => {
    const frames = match.consumeFrames();
    if (frames.length > 0) queue.push(...frames);
    if (!match.state) return;
    if (queue.length > 0 && !reducedMotion) {
      if (!busy) {
        shownState = previousState;
        runId += 1;
        void play(runId);
      }
      return;
    }
    if (busy) return; // Playback will publish the terminal view.
    previousState = match.state;
    shownState = match.state;
    shownLogEnd = match.state.events.length - 1;
    queue = [];
    publish(restingView());
  };

  currentView = restingView();

  return {
    get view(): MatchView {
      return currentView;
    },
    get busy(): boolean {
      return busy;
    },
    lockOrders(plan: OrderPlan): void {
      if (busy || !match.state || match.phase !== 'planning') return;
      notice = null;
      void match.commitPlan(plan).catch((error: unknown) => {
        notice = error instanceof Error ? error.message : String(error);
        publish(restingView());
      });
    },
    answer(decision: Decision): void {
      if (busy) return;
      notice = null;
      void match.decide(decision).catch((error: unknown) => {
        notice = error instanceof Error ? error.message : String(error);
        publish(restingView());
      });
    },
    subscribe(listener: (view: MatchView) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setSpeed(next: number): void {
      speed = Number.isFinite(next) && next > 0 ? next : 1;
    },
    /** Called after the room reports any match or connection change. */
    refresh(): void {
      onMatchChange();
    },
    setNotice(next: string | null): void {
      notice = next;
      if (!busy) publish(restingView());
    },
    dispose(): void {
      runId += 1;
      queue = [];
      busy = false;
      player.cancel();
      sound?.cancel();
      listeners.clear();
    },
  };
}

export type OnlinePresenter = ReturnType<typeof createOnlinePresenter>;
