import { describe, expect, it } from 'vitest';
import { createGame } from '@arena/engine';
import { snapshotState, type PresentationFrame } from '../src/match/frames';
import { createReplayTimelineRecorder } from '../src/match/replayTimeline';
import {
  presetMatchConfig,
  setupsForConfig,
  type LogEntry,
  type MatchConfig,
} from '../src/match/session';

const CONFIG: MatchConfig = presetMatchConfig('men-at-arms', 'archers', 42);

function makeFrames(count: number, startIndex = 0): PresentationFrame[] {
  const state = snapshotState(createGame(setupsForConfig(CONFIG), CONFIG.seed));
  return Array.from({ length: count }, (_, offset) => ({
    event: { type: 'logOnly', text: `Event ${startIndex + offset}` },
    eventIndex: startIndex + offset,
    state,
  }));
}

function makeLogs(frames: readonly PresentationFrame[]): LogEntry[] {
  return frames.map((frame) => ({
    id: frame.eventIndex,
    type: frame.event.type,
    text: frame.event.text ?? '',
    notable: false,
    round: 1,
  }));
}

function opening() {
  return {
    opening: createGame(setupsForConfig(CONFIG), CONFIG.seed),
    config: CONFIG,
    matchId: 7,
    localSeat: 1 as const,
  };
}

describe('replay timeline recorder', () => {
  it('captures the opening state, contiguous frames and their display logs', () => {
    const recorder = createReplayTimelineRecorder(opening());
    const frames = makeFrames(3);
    recorder.append(frames, makeLogs(frames));

    const timeline = recorder.timeline(0);
    expect(timeline).not.toBeNull();
    expect(timeline?.frames.map((frame) => frame.eventIndex)).toEqual([0, 1, 2]);
    expect(timeline?.logs.map((entry) => entry.text)).toEqual(['Event 0', 'Event 1', 'Event 2']);
    expect(timeline?.result).toBe(0);
    expect(timeline?.matchId).toBe(7);
    expect(timeline?.localSeat).toBe(1);
    expect(timeline?.opening.events).toEqual([]);
    expect(timeline?.opening.soldiers).toHaveLength(8);
  });

  it('keeps logs present at the opening and starts frame continuity after them', () => {
    const recorder = createReplayTimelineRecorder({
      ...opening(),
      openingLogs: [
        { id: 0, type: 'gameStart', text: 'The battle begins.', notable: false, round: 1 },
      ],
    });
    const frames = makeFrames(2, 1);
    recorder.append(frames, makeLogs(frames));

    const timeline = recorder.timeline(0);
    expect(timeline?.frames.map((frame) => frame.eventIndex)).toEqual([1, 2]);
    expect(timeline?.logs.map((entry) => entry.type)).toEqual(['gameStart', 'logOnly', 'logOnly']);
  });

  it('fills a missing log entry from the frame itself', () => {
    const recorder = createReplayTimelineRecorder(opening());
    const frames = makeFrames(1);
    recorder.append(frames, []);
    expect(recorder.timeline('draw')?.logs[0]).toMatchObject({
      id: 0,
      type: 'logOnly',
      text: 'Event 0',
    });
  });

  it('is unavailable without frames, without a result, or after a gap', () => {
    const recorder = createReplayTimelineRecorder(opening());
    expect(recorder.timeline(0)).toBeNull();

    const first = makeFrames(1);
    recorder.append(first, makeLogs(first));
    expect(recorder.timeline(null)).toBeNull();
    expect(recorder.timeline(0)).not.toBeNull();

    // A skipped event means the archive cannot reproduce the match faithfully.
    const gap = makeFrames(1, 2);
    recorder.append(gap, makeLogs(gap));
    expect(recorder.timeline(0)).toBeNull();
  });

  it('rejects a timeline that did not start at event zero', () => {
    const recorder = createReplayTimelineRecorder(opening());
    const late = makeFrames(2, 4);
    recorder.append(late, makeLogs(late));
    expect(recorder.timeline(0)).toBeNull();
  });

  it('drops the replay when the frame budget is exceeded', () => {
    const recorder = createReplayTimelineRecorder(opening(), { maxFrames: 2 });
    const first = makeFrames(2);
    recorder.append(first, makeLogs(first));
    expect(recorder.timeline(0)).not.toBeNull();

    const extra = makeFrames(1, 2);
    recorder.append(extra, makeLogs(extra));
    expect(recorder.timeline(0)).toBeNull();
  });

  it('clear drops the archive until the next reset', () => {
    const recorder = createReplayTimelineRecorder(opening());
    const first = makeFrames(1);
    recorder.append(first, makeLogs(first));
    recorder.clear();
    expect(recorder.timeline(0)).toBeNull();

    const extra = makeFrames(1, 1);
    recorder.append(extra, makeLogs(extra));
    expect(recorder.timeline(0)).toBeNull();

    recorder.reset(opening());
    recorder.append(first, makeLogs(first));
    expect(recorder.timeline(0)).not.toBeNull();
  });

  it('reset starts a fresh archive with the new opening position', () => {
    const recorder = createReplayTimelineRecorder(opening());
    const first = makeFrames(1);
    recorder.append(first, makeLogs(first));

    const nextConfig: MatchConfig = { ...CONFIG, seed: 99 };
    recorder.reset({
      opening: createGame(setupsForConfig(nextConfig), nextConfig.seed),
      config: nextConfig,
      matchId: 8,
    });
    expect(recorder.timeline(0)).toBeNull();

    const next = makeFrames(1);
    recorder.append(next, makeLogs(next));
    const timeline = recorder.timeline('draw');
    expect(timeline?.matchId).toBe(8);
    expect(timeline?.localSeat).toBeUndefined();
    expect(timeline?.frames).toHaveLength(1);
    expect(timeline?.result).toBe('draw');
  });
});
