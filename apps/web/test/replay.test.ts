import { describe, expect, it, vi } from 'vitest';
import { createGame } from '@arena/engine';
import { CUE_TIMING } from '../src/animation/cues';
import { snapshotState } from '../src/match/frames';
import { createReplayPresenter } from '../src/match/replay';
import type { ReplayTimeline } from '../src/match/replayTimeline';
import {
  presetMatchConfig,
  setupsForConfig,
  type LogEntry,
  type MatchConfig,
  type MatchView,
} from '../src/match/session';

const CONFIG: MatchConfig = presetMatchConfig('men-at-arms', 'archers', 42);

interface Scheduled {
  readonly callback: () => void;
  readonly delayMs: number;
  cancelled: boolean;
}

function makeClock() {
  const queue: Scheduled[] = [];
  return {
    queue,
    schedule: (callback: () => void, delayMs: number): unknown => {
      const entry: Scheduled = { callback, delayMs, cancelled: false };
      queue.push(entry);
      return entry;
    },
    cancelSchedule: (handle: unknown): void => {
      (handle as Scheduled).cancelled = true;
    },
  };
}

function makeTimeline(): ReplayTimeline {
  const opening = snapshotState(createGame(setupsForConfig(CONFIG), CONFIG.seed));
  const afterOrder = snapshotState(opening);
  const moved = snapshotState(afterOrder);
  moved.soldiers.find((soldier) => soldier.id === 'p1-s1')!.tile = 6;
  const logs: LogEntry[] = [
    { id: 0, type: 'ordersSet', text: 'Orders written', notable: false, round: 1 },
    { id: 1, type: 'moveStep', text: 'Moves', notable: false, round: 1 },
  ];
  return {
    opening,
    frames: [
      {
        event: { type: 'ordersSet', player: 0, text: 'Orders written' },
        eventIndex: 0,
        state: afterOrder,
      },
      {
        event: { type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 6, text: 'Moves' },
        eventIndex: 1,
        state: moved,
      },
    ],
    logs,
    result: 0,
    config: CONFIG,
    matchId: 77,
    localSeat: 0,
  };
}

function setup() {
  const timeline = makeTimeline();
  const clock = makeClock();
  const player = { play: vi.fn(), cancel: vi.fn() };
  const sound = { play: vi.fn(), cancel: vi.fn() };
  const onComplete = vi.fn();
  const presenter = createReplayPresenter(timeline, {
    player,
    sound,
    schedule: clock.schedule,
    cancelSchedule: clock.cancelSchedule,
    onComplete,
  });
  const seen: MatchView[] = [];
  presenter.subscribe((view) => seen.push(view));
  return { timeline, clock, player, sound, onComplete, presenter, seen };
}

async function settle(
  presenter: ReturnType<typeof createReplayPresenter>,
  clock: ReturnType<typeof makeClock>,
): Promise<void> {
  for (let guard = 0; guard < 50; guard += 1) {
    await Promise.resolve();
    await Promise.resolve();
    const next = clock.queue.find((entry) => !entry.cancelled);
    if (next) {
      clock.queue.splice(clock.queue.indexOf(next), 1);
      next.callback();
      continue;
    }
    if (!presenter.busy) return;
  }
  throw new Error('Replay did not settle');
}

describe('replay presenter', () => {
  it('plays the opening position then each recorded frame with sound and progressive logs', async () => {
    const { presenter, clock, player, sound, onComplete, seen, timeline } = setup();
    expect(presenter.view.state).toBe(timeline.opening);
    expect(presenter.view.screen).toBe('presenting');
    expect(presenter.view.logEntries).toHaveLength(0);
    expect(presenter.busy).toBe(false);

    presenter.start();
    expect(presenter.busy).toBe(true);
    expect(presenter.complete).toBe(false);
    // Frame 0 has no animation and is batched; frame 1 starts the move cue.
    expect(sound.play).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(player.play.mock.calls[0]?.[0]).toBe(timeline.frames[0]!.state);
    expect(player.play.mock.calls[0]?.[1]).toBe(timeline.frames[1]);
    expect(player.play.mock.calls[0]?.[2].cues[0]).toMatchObject({
      kind: 'move',
      soldierId: 'p1-s1',
      from: 11,
      to: 6,
    });
    expect(clock.queue).toHaveLength(1);
    expect(clock.queue[0]?.delayMs).toBe(CUE_TIMING.moveStep);
    // The cue-less order event is visible in the log before the move resolves.
    expect(presenter.view.logEntries.map((entry) => entry.id)).toEqual([0]);
    expect(presenter.view.state).toBe(timeline.frames[0]!.state);

    // Replay is read-only: stale match actions are ignored.
    presenter.lockOrders({});
    presenter.answer({ kind: 'stopBleeding', use: true });
    expect(presenter.view.logEntries.map((entry) => entry.id)).toEqual([0]);

    await settle(presenter, clock);
    expect(presenter.busy).toBe(false);
    expect(presenter.complete).toBe(true);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(presenter.view.state).toBe(timeline.frames[1]!.state);
    expect(presenter.view.state.soldiers.find((soldier) => soldier.id === 'p1-s1')?.tile).toBe(6);
    expect(presenter.view.logEntries).toEqual(timeline.logs);
    expect(presenter.view.localSeat).toBe(0);
    expect(presenter.replayTimeline()).toBeNull();
    expect(seen.some((view) => view.logEntries.length === 2)).toBe(true);
  });

  it('replays again from the opening position and can complete repeatedly', async () => {
    const { presenter, clock, player, onComplete, seen } = setup();
    presenter.start();
    await settle(presenter, clock);
    expect(onComplete).toHaveBeenCalledTimes(1);

    const firstAfterRestart = seen.length;
    presenter.restart();
    expect(presenter.busy).toBe(true);
    expect(presenter.complete).toBe(false);
    // The first view of the new run is the opening position with no new log.
    expect(seen[firstAfterRestart]?.state).toBe(presenter.timeline.opening);
    expect(seen[firstAfterRestart]?.logEntries).toHaveLength(0);
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(clock.queue).toHaveLength(1);

    await settle(presenter, clock);
    expect(presenter.complete).toBe(true);
    expect(onComplete).toHaveBeenCalledTimes(2);
    expect(presenter.view.logEntries).toHaveLength(2);
  });

  it('cancels in-flight playback and ignores the late scheduled callback', async () => {
    const { presenter, clock, player, sound, onComplete, seen } = setup();
    presenter.start();
    expect(clock.queue).toHaveLength(1);
    const publishedBeforeCancel = seen.length;

    presenter.dispose();
    expect(presenter.busy).toBe(false);
    expect(clock.queue[0]?.cancelled).toBe(true);
    expect(player.cancel).toHaveBeenCalled();
    expect(sound.cancel).toHaveBeenCalled();

    clock.queue[0]!.callback();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(publishedBeforeCancel);
    expect(onComplete).not.toHaveBeenCalled();
    expect(presenter.complete).toBe(false);
  });

  it('completes a cue-less timeline immediately and publishes its final state', async () => {
    const base = snapshotState(createGame(setupsForConfig(CONFIG), CONFIG.seed));
    const after = snapshotState(base);
    after.round = 2;
    const timeline: ReplayTimeline = {
      opening: base,
      frames: [{ event: { type: 'logOnly' }, eventIndex: 0, state: after }],
      logs: [{ id: 0, type: 'logOnly', text: 'Nothing to animate', notable: false, round: 2 }],
      result: 'draw',
      config: CONFIG,
      matchId: 9,
    };
    const player = { play: vi.fn(), cancel: vi.fn() };
    const onComplete = vi.fn();
    const presenter = createReplayPresenter(timeline, { player, onComplete });
    presenter.start();
    expect(player.play).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(presenter.busy).toBe(false);
    expect(presenter.complete).toBe(true);
    expect(presenter.view.state).toBe(after);
    expect(presenter.view.logEntries).toHaveLength(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
