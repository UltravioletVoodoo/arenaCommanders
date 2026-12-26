import type { Decision, GameState, OrderPlan } from '@arena/engine';
import type { FramePlayer } from '../animation/animator';
import { cuesForFrame } from '../animation/cues';
import type { FrameSoundPlayer } from '../audio/player';
import { snapshotState, type PresentationFrame } from './frames';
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

  let view: MatchView = session.view;
  let speed = 1;
  let busy = false;
  let runId = 0;
  let timerHandle: unknown = null;
  let resolveWait: (() => void) | null = null;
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

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (ms <= 0) {
        resolve();
        return;
      }
      resolveWait = resolve;
      timerHandle = schedule(() => {
        timerHandle = null;
        resolveWait = null;
        resolve();
      }, ms);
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
  ): Promise<void> => {
    let previous = previousState;
    let logEnd = previousLogEnd;
    let dirty = false;

    for (const frame of frames) {
      if (id !== runId) return;
      const plan = cuesForFrame(frame.event, previous, frame.state);
      // Audio is offered for every presented event, including injury/death
      // frames whose visual plan is empty.
      sound?.play(frame.event, speed);
      if (plan.cues.length > 0 && plan.duration > 0) {
        if (dirty) {
          publish(presentingView(previous, logEnd, terminal));
          dirty = false;
        }
        player.play(previous, frame, plan);
        await wait(plan.duration / speed);
        if (id !== runId) return;
        previous = frame.state;
        logEnd = frame.eventIndex;
        publish(presentingView(previous, logEnd, terminal));
        // Let the settled result breathe before the next beat starts.
        if (plan.hold > 0) {
          await wait(plan.hold / speed);
          if (id !== runId) return;
        }
      } else {
        previous = frame.state;
        logEnd = frame.eventIndex;
        dirty = true;
      }
    }

    if (id !== runId) return;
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
    void play(id, previousState, previousLogEnd, frames, terminal);
  };

  const cancelPresentation = (): void => {
    runId += 1;
    if (timerHandle !== null) {
      cancelSchedule(timerHandle);
      timerHandle = null;
    }
    const resolve = resolveWait;
    resolveWait = null;
    resolve?.();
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
  };
}
