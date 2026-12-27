import type { GameState } from '@arena/engine';
import type { FrameSoundPlayer } from '../audio/player';
import type { PresentationFrame } from '../match/frames';
import type { FramePlayer } from './animator';
import { cuesForFrame, type CuePlan } from './cues';

export type PlaybackScheduler = (callback: () => void, delayMs: number) => unknown;
export type PlaybackCancelScheduler = (handle: unknown) => void;

export interface FrameSequenceHooks {
  /**
   * Called before every animated frame with the state and log position the
   * animator is starting from. `pending` says whether cue-less frames have
   * accumulated since the previous visual commit.
   */
  readonly beforeAnimation?: (
    state: GameState,
    logEnd: number,
    frame: PresentationFrame,
    plan: CuePlan,
    pending: boolean,
  ) => void;
  /** Called after an animated frame's duration, once its state is committed. */
  readonly commit?: (
    state: GameState,
    logEnd: number,
    frame: PresentationFrame,
    plan: CuePlan,
  ) => void;
}

export interface FrameSequenceOptions extends FrameSequenceHooks {
  readonly player: FramePlayer;
  readonly sound?: FrameSoundPlayer;
  /** Playback speed multiplier, read for each wait so live speed changes apply. */
  readonly getSpeed?: () => number;
  readonly schedule?: PlaybackScheduler;
  readonly cancelSchedule?: PlaybackCancelScheduler;
  /** Returning false stops the sequence after the current wait is cancelled. */
  readonly isCurrent?: () => boolean;
}

export interface FrameSequenceStart {
  readonly state: GameState;
  readonly logEnd: number;
}

export interface FrameSequenceResult {
  readonly completed: boolean;
  /** Last committed state; on cancellation this is the last fully shown frame. */
  readonly state: GameState;
  readonly logEnd: number;
  /** True when cue-less frames after the last commit were applied. */
  readonly pending: boolean;
}

export interface FrameSequence {
  run(frames: readonly PresentationFrame[], start: FrameSequenceStart): Promise<FrameSequenceResult>;
  cancel(): void;
}

/**
 * Plays presentation frames one by one with the shared animation rhythm:
 * derive cues, offer sound, animate, commit, hold, then continue. Callers own
 * how views are published and when a new run starts.
 */
export function createFrameSequence(options: FrameSequenceOptions): FrameSequence {
  const { player, sound } = options;
  const schedule: PlaybackScheduler =
    options.schedule ??
    ((callback, delayMs) => setTimeout(callback, delayMs));
  const cancelSchedule: PlaybackCancelScheduler =
    options.cancelSchedule ??
    ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const getSpeed = options.getSpeed ?? (() => 1);

  let cancelled = false;
  let timer: unknown = null;
  let wake: (() => void) | null = null;

  const isStopped = (): boolean => cancelled || options.isCurrent?.() === false;

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (isStopped() || ms <= 0) {
        resolve();
        return;
      }
      wake = resolve;
      timer = schedule(() => {
        timer = null;
        wake = null;
        resolve();
      }, ms);
    });

  const cancel = (): void => {
    cancelled = true;
    if (timer !== null) {
      cancelSchedule(timer);
      timer = null;
    }
    const resolve = wake;
    wake = null;
    resolve?.();
  };

  const run = async (
    frames: readonly PresentationFrame[],
    start: FrameSequenceStart,
  ): Promise<FrameSequenceResult> => {
    let state = start.state;
    let logEnd = start.logEnd;
    let pending = false;

    for (const frame of frames) {
      if (isStopped()) return { completed: false, state, logEnd, pending };
      const speed = getSpeed();
      const plan = cuesForFrame(frame.event, state, frame.state);
      // Audio is offered for every presented event, including injury/death
      // frames whose visual plan is empty.
      sound?.play(frame.event, speed);
      if (plan.cues.length > 0 && plan.duration > 0) {
        options.beforeAnimation?.(state, logEnd, frame, plan, pending);
        player.play(state, frame, plan);
        await wait(plan.duration / speed);
        if (isStopped()) return { completed: false, state, logEnd, pending };
        state = frame.state;
        logEnd = frame.eventIndex;
        pending = false;
        options.commit?.(state, logEnd, frame, plan);
        // Let the settled result breathe before the next beat starts.
        if (plan.hold > 0) {
          await wait(plan.hold / speed);
          if (isStopped()) return { completed: false, state, logEnd, pending };
        }
      } else {
        state = frame.state;
        logEnd = frame.eventIndex;
        pending = true;
      }
    }

    return { completed: !isStopped(), state, logEnd, pending };
  };

  return { run, cancel };
}
