import type { GameState, PlayerId } from '@arena/engine';
import { eventText } from './presentation';
import { snapshotState, type PresentationFrame } from './frames';
import type { LogEntry, MatchConfig } from './session';

/**
 * Everything needed to play a completed match again as a movie. The timeline
 * is in memory only and owns presentation snapshots, never live engine state.
 */
export interface ReplayTimeline {
  readonly opening: GameState;
  /** Contiguous presentation frames, starting at event index 0. */
  readonly frames: readonly PresentationFrame[];
  /** Display log entries aligned with frame event indexes. */
  readonly logs: readonly LogEntry[];
  readonly result: PlayerId | 'draw';
  readonly config: MatchConfig;
  readonly matchId: number;
  readonly localSeat?: PlayerId;
}

export interface ReplayRecorderOpening {
  readonly opening: GameState;
  readonly config: MatchConfig;
  readonly matchId: number;
  readonly localSeat?: PlayerId;
  /** Log entries already present before the first recorded frame (for example gameStart). */
  readonly openingLogs?: readonly LogEntry[];
  /** False when capture begins mid-match, as with a restored online game. */
  readonly replayable?: boolean;
}

export interface ReplayTimelineRecorder {
  reset(opening: ReplayRecorderOpening): void;
  append(frames: readonly PresentationFrame[], logEntries: readonly LogEntry[]): void;
  /** Drop the archive immediately (leaving the match or disposing a presenter). */
  clear(): void;
  /** Null unless the archive covers the match from its opening frame. */
  timeline(result: PlayerId | 'draw' | null): ReplayTimeline | null;
}

export interface ReplayRecorderOptions {
  readonly maxFrames?: number;
}

/**
 * Keep a match bounded in memory. Long matches still play normally; they just
 * lose the optional replay rather than retaining unbounded snapshots.
 */
export const MAX_REPLAY_FRAMES = 3000;

function fallbackLog(frame: PresentationFrame): LogEntry {
  return {
    id: frame.eventIndex,
    type: frame.event.type,
    text: eventText(frame.event, frame.state),
    notable: frame.event.notable === true,
    round: typeof frame.event.round === 'number' ? frame.event.round : frame.state.round,
  };
}

export function createReplayTimelineRecorder(
  initial: ReplayRecorderOpening,
  options: ReplayRecorderOptions = {},
): ReplayTimelineRecorder {
  const maxFrames = options.maxFrames ?? MAX_REPLAY_FRAMES;
  let opening = snapshotState(initial.opening);
  let config = initial.config;
  let matchId = initial.matchId;
  let localSeat = initial.localSeat;
  let frames: PresentationFrame[] = [];
  let logs: LogEntry[] = (initial.openingLogs ?? []).slice();
  let intact = initial.replayable !== false;

  const reset = (next: ReplayRecorderOpening): void => {
    opening = snapshotState(next.opening);
    config = next.config;
    matchId = next.matchId;
    localSeat = next.localSeat;
    frames = [];
    logs = (next.openingLogs ?? []).slice();
    intact = next.replayable !== false;
  };

  const append = (
    incoming: readonly PresentationFrame[],
    logEntries: readonly LogEntry[],
  ): void => {
    if (!intact || incoming.length === 0) return;
    if (frames.length + incoming.length > maxFrames) {
      intact = false;
      frames = [];
      logs = [];
      return;
    }
    const byId = new Map(logEntries.map((entry) => [entry.id, entry]));
    for (const frame of incoming) {
      if (frame.eventIndex !== logs.length) {
        intact = false;
        frames = [];
        logs = [];
        return;
      }
      frames.push(frame);
      logs.push(byId.get(frame.eventIndex) ?? fallbackLog(frame));
    }
  };

  return {
    reset,
    append,
    clear: () => {
      intact = false;
      frames = [];
      logs = [];
    },
    timeline: (result) => {
      if (!intact || result === null || frames.length === 0) return null;
      return {
        opening,
        frames: frames.slice(),
        logs: logs.slice(),
        result,
        config,
        matchId,
        ...(localSeat !== undefined ? { localSeat } : {}),
      };
    },
  };
}
