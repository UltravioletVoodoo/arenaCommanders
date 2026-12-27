import type { Decision, OrderPlan } from '@arena/engine';
import type { FramePlayer } from '../animation/animator';
import type { FrameSequence, PlaybackCancelScheduler, PlaybackScheduler } from '../animation/playback';
import { createFrameSequence } from '../animation/playback';
import type { FrameSoundPlayer } from '../audio/player';
import type { LogEntry, MatchView } from './session';
import type { ReplayTimeline } from './replayTimeline';

export interface ReplayPresenterOptions {
  readonly player: FramePlayer;
  readonly sound?: FrameSoundPlayer;
  readonly schedule?: PlaybackScheduler;
  readonly cancelSchedule?: PlaybackCancelScheduler;
  /** Fired after the last frame has been shown and committed. */
  readonly onComplete?: () => void;
}

/**
 * Read-only view source that plays a recorded match through the normal board
 * presentation. Its match action methods intentionally do nothing: input is
 * locked for the whole replay.
 */
export interface ReplayPresenter {
  readonly view: MatchView;
  readonly busy: boolean;
  readonly complete: boolean;
  readonly timeline: ReplayTimeline;
  lockOrders(plan: OrderPlan): void;
  answer(decision: Decision): void;
  subscribe(listener: (view: MatchView) => void): () => void;
  replayTimeline(): ReplayTimeline | null;
  start(): void;
  restart(): void;
  cancel(): void;
  dispose(): void;
}

export function createReplayPresenter(
  timeline: ReplayTimeline,
  options: ReplayPresenterOptions,
): ReplayPresenter {
  const { player, sound } = options;
  const listeners = new Set<(view: MatchView) => void>();
  const openingLogEnd = (timeline.frames[0]?.eventIndex ?? timeline.logs.length) - 1;
  let state = timeline.opening;
  let logEnd = openingLogEnd;
  let busy = false;
  let complete = false;
  let runId = 0;
  let sequence: FrameSequence | null = null;
  let disposed = false;

  const viewFor = (): MatchView => ({
    state,
    screen: 'presenting',
    prompt: null,
    logEntries: logEnd >= 0 ? timeline.logs.slice(0, Math.min(logEnd + 1, timeline.logs.length)) : [],
    matchId: timeline.matchId,
    round: state.round,
    config: timeline.config,
    ...(timeline.localSeat !== undefined ? { localSeat: timeline.localSeat } : {}),
  });

  let currentView: MatchView = viewFor();

  const publish = (): void => {
    currentView = viewFor();
    for (const listener of listeners) listener(currentView);
  };

  const start = (): void => {
    if (disposed) return;
    runId += 1;
    const id = runId;
    sequence?.cancel();
    sequence = null;
    player.cancel();
    sound?.cancel();
    state = timeline.opening;
    logEnd = openingLogEnd;
    busy = true;
    complete = false;
    publish();

    const active = createFrameSequence({
      player,
      ...(sound ? { sound } : {}),
      ...(options.schedule ? { schedule: options.schedule } : {}),
      ...(options.cancelSchedule ? { cancelSchedule: options.cancelSchedule } : {}),
      isCurrent: () => id === runId,
      beforeAnimation: (nextState, nextLogEnd, _frame, _plan, pending) => {
        if (!pending) return;
        state = nextState;
        logEnd = nextLogEnd;
        publish();
      },
      commit: (nextState, nextLogEnd) => {
        state = nextState;
        logEnd = nextLogEnd;
        publish();
      },
    });
    sequence = active;

    void active
      .run(timeline.frames, { state: timeline.opening, logEnd: openingLogEnd })
      .then((result) => {
        if (id !== runId) return;
        if (sequence === active) sequence = null;
        if (!result.completed) return;
        state = result.state;
        logEnd = result.logEnd;
        busy = false;
        complete = true;
        publish();
        options.onComplete?.();
      });
  };

  const cancel = (): void => {
    runId += 1;
    sequence?.cancel();
    sequence = null;
    player.cancel();
    sound?.cancel();
    busy = false;
    complete = false;
  };

  return {
    get view() {
      return currentView;
    },
    get busy() {
      return busy;
    },
    get complete() {
      return complete;
    },
    timeline,
    // Replay is a movie: stale UI actions are ignored rather than reaching a session.
    lockOrders: (_plan) => {},
    answer: (_decision) => {},
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replayTimeline: () => null,
    start,
    restart: start,
    cancel,
    dispose: () => {
      disposed = true;
      cancel();
      listeners.clear();
    },
  };
}
