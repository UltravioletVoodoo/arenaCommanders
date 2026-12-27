import { describe, expect, it, vi } from 'vitest';
import type { Decision, GameState, Order, OrderPlan, Prompt } from '@arena/engine';
import type { CuePlan } from '../src/animation/cues';
import { snapshotState, type PresentationFrame } from '../src/match/frames';
import { createMatchPresenter } from '../src/match/presenter';
import { createReplayPresenter } from '../src/match/replay';
import {
  HUMAN_SEAT,
  presetMatchConfig,
  type MatchView,
} from '../src/match/session';

const CONFIG = presetMatchConfig('men-at-arms', 'archers', 42);
const IDLE: Order = { kind: 'attack' };

function idlePlan(view: MatchView): OrderPlan {
  const plan: Record<string, { readonly orders: readonly [Order, Order] }> = {};
  for (const soldier of view.state.soldiers) {
    if (soldier.alive && soldier.owner === HUMAN_SEAT) {
      plan[soldier.id] = { orders: [IDLE, IDLE] };
    }
  }
  return plan;
}

function decisionFor(prompt: Prompt): Decision {
  switch (prompt.kind) {
    case 'activation':
      return { kind: 'activation', soldierId: prompt.options[0]! };
    case 'chooseOrder':
      return { kind: 'chooseOrder', orderIndex: 0 };
    case 'stopBleeding':
      return { kind: 'stopBleeding', use: false };
    case 'attack':
      return { kind: 'attack', optionId: prompt.options[0]!.id };
    case 'severedArm':
      return { kind: 'severedArm', optionId: prompt.options[0]!.id };
    case 'grapple':
      return { kind: 'grapple', optionId: prompt.options[0]!.id };
    case 'loot':
      return { kind: 'loot', optionId: prompt.options[0]!.id };
    case 'give': {
      const option = prompt.options[0]!;
      return option.ammo
        ? { kind: 'give', optionId: option.id, amount: 1 }
        : { kind: 'give', optionId: option.id };
    }
    case 'receiveGive':
      return { kind: 'receiveGive', choice: prompt.options[0]! };
  }
}

interface Scheduled {
  readonly callback: () => void;
  readonly delayMs: number;
  cancelled: boolean;
}

function makeClock() {
  const queue: Scheduled[] = [];
  const delays: number[] = [];
  return {
    queue,
    delays,
    schedule: (callback: () => void, delayMs: number): unknown => {
      const entry: Scheduled = { callback, delayMs, cancelled: false };
      queue.push(entry);
      delays.push(delayMs);
      return entry;
    },
    cancelSchedule: (handle: unknown): void => {
      (handle as Scheduled).cancelled = true;
    },
  };
}

async function settle(
  presenter: ReturnType<typeof createMatchPresenter> | ReturnType<typeof createReplayPresenter>,
  queue: Scheduled[],
): Promise<void> {
  for (let guard = 0; guard < 10_000; guard += 1) {
    await Promise.resolve();
    await Promise.resolve();
    if (!presenter.busy) return;
    const next = queue.find((entry) => !entry.cancelled);
    if (!next) throw new Error('Presenter is busy with no scheduled animation');
    queue.splice(queue.indexOf(next), 1);
    next.callback();
  }
  throw new Error('Presenter never settled');
}

interface PlayRecord {
  readonly previous: GameState;
  readonly frame: PresentationFrame;
  readonly plan: CuePlan;
}

describe('local match replay capture', () => {
  it('records every presented frame of a completed match and discards it on reset', () => {
    const presenter = createMatchPresenter(CONFIG, {
      player: { play: vi.fn(), cancel: vi.fn() },
      reducedMotion: true,
    });
    expect(presenter.replayTimeline()).toBeNull();

    for (let step = 0; step < 500; step += 1) {
      const view = presenter.view;
      if (view.screen === 'victory') break;
      if (view.screen === 'planning') {
        presenter.lockOrders(idlePlan(view));
      } else if (view.screen === 'prompt' && view.prompt) {
        presenter.answer(decisionFor(view.prompt));
      } else {
        throw new Error(`Unexpected screen ${view.screen}`);
      }
    }

    expect(presenter.view.screen).toBe('victory');
    const timeline = presenter.replayTimeline();
    expect(timeline).not.toBeNull();
    expect(timeline?.result).toBe(presenter.view.state.winner);
    expect(timeline?.logs).toEqual(presenter.view.logEntries);
    const openingLogCount = timeline!.logs.length - timeline!.frames.length;
    expect(openingLogCount).toBeGreaterThan(0);
    expect(timeline?.frames.map((frame) => frame.eventIndex)).toEqual(
      presenter.view.logEntries.slice(openingLogCount).map((entry) => entry.id),
    );
    expect(timeline?.opening.phase).toBe('planning');
    expect(timeline?.opening.round).toBe(1);
    expect(timeline?.opening.winner).toBeNull();
    expect(timeline?.opening.events).toEqual([]);
    expect(timeline?.localSeat).toBeUndefined();

    presenter.discardReplay();
    expect(presenter.replayTimeline()).toBeNull();
    presenter.reset({ ...CONFIG, seed: 99 });
    expect(presenter.replayTimeline()).toBeNull();
  });

  it('replays the same animated frames, plans and scheduled delays as the original match', async () => {
    const originalClock = makeClock();
    const originalPlays: PlayRecord[] = [];
    const originalPlayer = {
      play: vi.fn((previous: GameState, frame: PresentationFrame, plan: CuePlan) => {
        originalPlays.push({ previous, frame, plan });
      }),
      cancel: vi.fn(),
    };
    const presenter = createMatchPresenter(CONFIG, {
      player: originalPlayer,
      schedule: originalClock.schedule,
      cancelSchedule: originalClock.cancelSchedule,
    });

    for (let step = 0; step < 500; step += 1) {
      const view = presenter.view;
      if (view.screen === 'victory') break;
      if (view.screen === 'planning') {
        presenter.lockOrders(idlePlan(view));
      } else if (view.screen === 'prompt' && view.prompt) {
        presenter.answer(decisionFor(view.prompt));
      } else {
        throw new Error(`Unexpected screen ${view.screen}`);
      }
      await settle(presenter, originalClock.queue);
    }

    expect(presenter.view.screen).toBe('victory');
    const timeline = presenter.replayTimeline();
    expect(timeline).not.toBeNull();
    expect(originalPlays.length).toBeGreaterThan(0);

    const replayClock = makeClock();
    const replayPlays: PlayRecord[] = [];
    const replay = createReplayPresenter(timeline!, {
      player: {
        play: vi.fn((previous: GameState, frame: PresentationFrame, plan: CuePlan) => {
          replayPlays.push({ previous, frame, plan });
        }),
        cancel: vi.fn(),
      },
      schedule: replayClock.schedule,
      cancelSchedule: replayClock.cancelSchedule,
    });
    replay.start();
    await settle(replay, replayClock.queue);

    expect(replay.complete).toBe(true);
    expect(replayClock.delays).toEqual(originalClock.delays);
    expect(replayPlays.map((record) => record.frame.eventIndex)).toEqual(
      originalPlays.map((record) => record.frame.eventIndex),
    );
    expect(replayPlays.map((record) => record.plan)).toEqual(
      originalPlays.map((record) => record.plan),
    );
    for (let index = 0; index < originalPlays.length; index += 1) {
      expect(replayPlays[index]?.previous).toEqual(originalPlays[index]?.previous);
    }
    expect(replay.view.logEntries).toEqual(presenter.view.logEntries);
    expect(replay.view.state).toEqual(snapshotState(presenter.view.state));
  });
});
