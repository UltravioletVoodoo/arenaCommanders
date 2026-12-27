import { describe, expect, it, vi } from 'vitest';
import { createGame, type GameState } from '@arena/engine';
import type { OnlineMatch } from '@arena/net';
import { makeSetups } from '../src/match/presets';
import { createOnlinePresenter, type OnlinePresenter } from '../src/online/presenter';

interface FakeFrame {
  readonly event: { type: string; soldierId?: string; from?: number; tile?: number; [key: string]: unknown };
  readonly eventIndex: number;
  readonly state: GameState;
}

interface FakeMatch {
  descriptor: { seed: number };
  state: GameState | null;
  phase: 'planning' | 'execution' | 'finished' | 'blocked';
  resignedBy: 0 | 1 | null;
  result: 0 | 1 | 'draw' | null;
  blocked: string | null;
  pending: GameState['pending'];
  frames: FakeFrame[];
  hasPlanCommitted(): boolean;
  consumeFrames(): FakeFrame[];
  decide: ReturnType<typeof vi.fn>;
  commitPlan: ReturnType<typeof vi.fn>;
}

function makeFake(state: GameState): FakeMatch {
  const fake: FakeMatch = {
    descriptor: { seed: state.seed },
    state,
    phase: 'planning',
    resignedBy: null,
    result: null,
    blocked: null,
    pending: null,
    frames: [],
    hasPlanCommitted: () => false,
    consumeFrames: () => {
      const taken = fake.frames;
      fake.frames = [];
      return taken;
    },
    decide: vi.fn(async () => undefined),
    commitPlan: vi.fn(async () => undefined),
  };
  return fake;
}

function presenterFor(fake: FakeMatch): OnlinePresenter {
  return createOnlinePresenter({
    match: fake as unknown as OnlineMatch,
    seat: 0,
    player: { play: vi.fn(), cancel: vi.fn() },
    reducedMotion: true,
  });
}

describe('online presenter replay capture', () => {
  it('records verified frames from the opening and exposes the finished timeline', () => {
    const opening = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(opening);
    const presenter = presenterFor(fake);

    const afterOrder = structuredClone(opening);
    afterOrder.events.push({ type: 'ordersSet', player: 0 } as GameState['events'][number]);
    const moved = structuredClone(afterOrder);
    moved.soldiers.find((soldier) => soldier.id === 'p1-s1')!.tile = 6;
    moved.events.push({
      type: 'moveStep',
      soldierId: 'p1-s1',
      from: 11,
      tile: 6,
    } as GameState['events'][number]);
    const frames: FakeFrame[] = [
      { event: { type: 'ordersSet', player: 0 }, eventIndex: 1, state: afterOrder },
      { event: { type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 6 }, eventIndex: 2, state: moved },
    ];
    fake.phase = 'finished';
    fake.result = 0;
    fake.state = moved;
    fake.frames = frames;
    presenter.refresh();

    const timeline = presenter.replayTimeline();
    expect(timeline).not.toBeNull();
    expect(timeline?.frames.map((frame) => frame.eventIndex)).toEqual([1, 2]);
    expect(timeline?.logs).toHaveLength(3);
    expect(timeline?.logs[0]?.type).toBe('gameStart');
    expect(timeline?.logs[1]?.type).toBe('ordersSet');
    expect(timeline?.result).toBe(0);
    expect(timeline?.localSeat).toBe(0);
    expect(timeline?.matchId).toBeGreaterThanOrEqual(1_000_000);
    expect(presenter.replayTimeline()).not.toBeNull();
    presenter.dispose();
    expect(presenter.replayTimeline()).toBeNull();
  });

  it('does not offer a partial timeline when this tab missed the opening frames', () => {
    const opening = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(opening);
    const presenter = presenterFor(fake);
    const later = structuredClone(opening);
    fake.phase = 'finished';
    fake.result = 1;
    fake.state = later;
    fake.frames = [{ event: { type: 'moveStep' }, eventIndex: 4, state: later }];
    presenter.refresh();
    expect(presenter.replayTimeline()).toBeNull();
  });

  it('does not replay a workspace restored after the opening even if new frames follow', () => {
    const restored = createGame(makeSetups('men-at-arms', 'archers'), 42);
    restored.events.push({
      type: 'ordersSet',
      player: 0,
      text: 'Orders written',
    } as GameState['events'][number]);
    const fake = makeFake(restored);
    const presenter = presenterFor(fake);

    const later = structuredClone(restored);
    later.events.push({
      type: 'moveStep',
      soldierId: 'p1-s1',
      from: 11,
      tile: 6,
    } as GameState['events'][number]);
    fake.phase = 'finished';
    fake.result = 0;
    fake.state = later;
    fake.frames = [
      {
        event: { type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 6 },
        eventIndex: 2,
        state: later,
      },
    ];
    presenter.refresh();
    expect(presenter.replayTimeline()).toBeNull();
  });

  it('does not offer replay for a finished match restored with no observed frames', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    fake.phase = 'finished';
    fake.result = 'draw';
    const presenter = presenterFor(fake);
    presenter.refresh();
    expect(presenter.replayTimeline()).toBeNull();
  });
});
