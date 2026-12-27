import type { Decision, GameState, OrderPlan } from '@arena/engine';
import type { FramePlayer } from '../animation/animator';
import { createFrameSequence, type FrameSequence } from '../animation/playback';
import type { FrameSoundPlayer } from '../audio/player';
import { snapshotState, type PresentationFrame } from './frames';
import {
  createReplayTimelineRecorder,
  type ReplayTimeline,
} from './replayTimeline';
import {
  createMatchSession,
  type MatchConfig,
  type MatchSession,
  type MatchView,
} from './session';

export interface MatchPresenter {
  readonly view: MatchView;
  /** True while recorded frames are being presented and input is locked. */
  readonly busy: boolean;
  lockOrders(plan: OrderPlan): void;
  answer(decision: Decision): void;
  reset(config: MatchConfig): void;
  subscribe(listener: (view: MatchView) => void): () => void;
  /** Playback speed multiplier (1 = normal, 2 = twice as fast). */
  setSpeed(speed: number): void;
  /** Resolves once the current presentation queue has settled. */
  whenIdle(): Promise<void>;
  /** Complete match timeline when the just-finished match is replayable. */
  replayTimeline(): ReplayTimeline | null;
  /** Drop the archived timeline when leaving the match for good. */
  discardReplay(): void;
}

export interface MatchPresenterOptions {
  readonly player: FramePlayer;
  /** Client-local combat sounds, offered every presented frame. */
  readonly sound?: FrameSoundPlayer;
  /** Optional session override for tests and scripted presentations. */
  readonly session?: MatchSession;
  /** Skip cue playback and jump straight to the terminal state. */
  readonly reducedMotion?: boolean;
  readonly schedule?: (callback: () => void, delayMs: number) => unknown;
  readonly cancelSchedule?: (handle: unknown) => void;
}

/**
 * UI-facing match driver. The session resolves a whole engine advance
 * synchronously and records one frame per event; the presenter plays those
 * frames at animation pace, locks input while busy and only then exposes the
 * next interactive view (prompt, planning or victory).
 */
export function createMatchPresenter(
  initialConfig: MatchConfig,
  options: MatchPresenterOptions,
): MatchPresenter {
  const session: MatchSession = options.session ?? createMatchSession(initialConfig);
  const player = options.player;
  const sound = options.sound;
  const reducedMotion = options.reducedMotion === true;
  const schedule =
    options.schedule ??
    ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs));
  const cancelSchedule =
    options.cancelSchedule ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  const recorder = createReplayTimelineRecorder({
    opening: session.view.state,
    config: session.view.config,
    matchId: session.view.matchId,
    openingLogs: session.view.logEntries,
  });

  let view: MatchView = session.view;
  let speed = 1;
  let busy = false;
  let runId = 0;
  let activeSequence: FrameSequence | null = null;
  let resolveIdle: (() => void) | null = null;
  let idlePromise: Promise<void> = Promise.resolve();
  const listeners = new Set<(view: MatchView) => void>();

  const publish = (next: MatchView): void => {
    view = next;
    for (const listener of listeners) listener(view);
  };

  const presentingView = (
    state: GameState,
    logEnd: number,
    base: MatchView,
  ): MatchView => ({
    state,
    screen: 'presenting',
    prompt: null,
    logEntries: logEnd >= 0 ? base.logEntries.slice(0, logEnd + 1) : [],
    matchId: base.matchId,
    round: state.round,
    config: base.config,
  });

  const finishIdle = (): void => {
    busy = false;
    const resolve = resolveIdle;
    resolveIdle = null;
    resolve?.();
  };

  const play = async (
    id: number,
    previousState: GameState,
    previousLogEnd: number,
    frames: readonly PresentationFrame[],
    terminal: MatchView,
    sequence: FrameSequence,
  ): Promise<void> => {
    const result = await sequence.run(frames, {
      state: previousState,
      logEnd: previousLogEnd,
    });
    if (id !== runId) return;
    if (activeSequence === sequence) activeSequence = null;
    if (!result.completed) return;
    finishIdle();
    publish(terminal);
  };

  const startPresentation = (
    previousState: GameState,
    previousLogEnd: number,
    frames: readonly PresentationFrame[],
  ): void => {
    const terminal = session.view;
    busy = true;
    idlePromise = new Promise((resolve) => {
      resolveIdle = resolve;
    });
    runId += 1;
    const id = runId;
    publish(presentingView(previousState, previousLogEnd, terminal));
    const sequence = createFrameSequence({
      player,
      ...(sound ? { sound } : {}),
      getSpeed: () => speed,
      schedule,
      cancelSchedule,
      isCurrent: () => id === runId,
      beforeAnimation: (state, logEnd, _frame, _plan, pending) => {
        if (!pending) return;
        publish(presentingView(state, logEnd, terminal));
      },
      commit: (state, logEnd) => {
        publish(presentingView(state, logEnd, terminal));
      },
    });
    activeSequence = sequence;
    void play(id, previousState, previousLogEnd, frames, terminal, sequence);
  };

  const cancelPresentation = (): void => {
    runId += 1;
    activeSequence?.cancel();
    activeSequence = null;
    player.cancel();
    sound?.cancel();
    if (busy) finishIdle();
  };

  const perform = (run: () => void): void => {
    if (busy) throw new Error('Wait for the current action to finish');
    const previousState = snapshotState(session.view.state);
    const previousLogEnd = session.view.logEntries.length - 1;
    run();
    const frames = session.takeFrames();
    const terminal = session.view;
    recorder.append(frames, terminal.logEntries);
    if (frames.length === 0 || reducedMotion) {
      publish(terminal);
      return;
    }
    startPresentation(previousState, previousLogEnd, frames);
  };

  return {
    get view() {
      return view;
    },
    get busy() {
      return busy;
    },

    lockOrders: (plan) => {
      perform(() => session.lockOrders(plan));
    },

    answer: (decision) => {
      perform(() => session.answer(decision));
    },

    reset: (config) => {
      cancelPresentation();
      session.reset(config);
      session.takeFrames();
      recorder.reset({
        opening: session.view.state,
        config: session.view.config,
        matchId: session.view.matchId,
        openingLogs: session.view.logEntries,
      });
      publish(session.view);
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setSpeed: (next) => {
      speed = Number.isFinite(next) && next > 0 ? next : 1;
    },

    whenIdle: () => idlePromise,

    replayTimeline: () => {
      if (view.screen !== 'victory') return null;
      return recorder.timeline(view.result ?? view.state.winner);
    },

    discardReplay: () => {
      recorder.clear();
    },
  };
}
