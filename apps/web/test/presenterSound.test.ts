import { describe, expect, it, vi } from 'vitest';
import { createGame, type GameEvent, type GameState, type OrderPlan } from '@arena/engine';
import type { OnlineMatch } from '@arena/net';
import type { FramePlayer } from '../src/animation/animator';
import { snapshotState, type PresentationFrame } from '../src/match/frames';
import { makeSetups } from '../src/match/presets';
import { createMatchPresenter } from '../src/match/presenter';
import type { MatchConfig, MatchSession, MatchView } from '../src/match/session';
import { createOnlinePresenter } from '../src/online/presenter';

const CONFIG: MatchConfig = {
  p1Roster: { soldiers: [] },
  p2Preset: 'men-at-arms',
  seed: 42,
};

function sampleFrames(): PresentationFrame[] {
  const base = snapshotState(createGame(makeSetups('men-at-arms', 'archers'), 42));
  const events: GameEvent[] = [
    { type: 'ordersSet', player: 0, text: 'Orders written' },
    {
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'none',
      severity: 1,
    },
    { type: 'injury', soldierId: 'p2-s1' },
    { type: 'death', soldierId: 'p2-s1', cause: 'injury' },
  ];
  return events.map((event, eventIndex) => ({ event, eventIndex, state: base }));
}

describe('combat sound presentation wiring', () => {
  it('offers every local frame to sound, including visual cue-less injury frames', async () => {
    const base = snapshotState(createGame(makeSetups('men-at-arms', 'archers'), 42));
    const frames = sampleFrames();
    const terminal: MatchView = {
      state: base,
      screen: 'planning',
      prompt: null,
      logEntries: [],
      matchId: 1,
      round: 1,
      config: CONFIG,
    };
    let current = terminal;
    let pending: PresentationFrame[] = [];
    const session: MatchSession = {
      get view() {
        return current;
      },
      lockOrders(_plan: OrderPlan) {
        pending = frames;
        current = terminal;
      },
      answer() {
        pending = [];
      },
      reset() {
        pending = [];
        current = terminal;
      },
      subscribe() {
        return () => {};
      },
      takeFrames() {
        const taken = pending;
        pending = [];
        return taken;
      },
    };
    const callbacks: Array<() => void> = [];
    const player = { play: vi.fn(), cancel: vi.fn() };
    const sound = { play: vi.fn(), cancel: vi.fn() };
    const presenter = createMatchPresenter(CONFIG, {
      player,
      sound,
      session,
      schedule: (callback) => {
        callbacks.push(callback);
        return callbacks.length;
      },
      cancelSchedule: () => undefined,
    });
    presenter.setSpeed(2);
    presenter.lockOrders({});

    // Cue-less ordersSet batches immediately into the attack frame.
    expect(sound.play.mock.calls.map((call) => call[0].type)).toEqual([
      'ordersSet',
      'attackResolved',
    ]);
    while (callbacks.length > 0) {
      callbacks.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
    await presenter.whenIdle();

    expect(sound.play.mock.calls.map((call) => call[0].type)).toEqual([
      'ordersSet',
      'attackResolved',
      'injury',
      'death',
    ]);
    expect(sound.play.mock.calls.every((call) => call[1] === 2)).toBe(true);
    // Attack and death animate; the cue-less injury frame still sounded.
    expect(player.play).toHaveBeenCalledTimes(2);

    presenter.reset({ ...CONFIG, seed: 99 });
    expect(sound.cancel).toHaveBeenCalledTimes(1);
    expect(player.cancel).toHaveBeenCalledTimes(1);
  });

  it('stays silent under reduced motion', () => {
    const frames = sampleFrames();
    const base = snapshotState(createGame(makeSetups('men-at-arms', 'archers'), 42));
    let current: MatchView = {
      state: base,
      screen: 'planning',
      prompt: null,
      logEntries: [],
      matchId: 1,
      round: 1,
      config: CONFIG,
    };
    let pending: PresentationFrame[] = [];
    const session: MatchSession = {
      get view() {
        return current;
      },
      lockOrders() {
        pending = frames;
        current = { ...current, state: frames[frames.length - 1]!.state };
      },
      answer() {},
      reset() {},
      subscribe() {
        return () => {};
      },
      takeFrames() {
        const taken = pending;
        pending = [];
        return taken;
      },
    };
    const sound = { play: vi.fn(), cancel: vi.fn() };
    const presenter = createMatchPresenter(CONFIG, {
      player: { play: vi.fn(), cancel: vi.fn() },
      sound,
      session,
      reducedMotion: true,
    });
    presenter.lockOrders({});
    expect(sound.play).not.toHaveBeenCalled();
  });

  it('offers verified online frames to sound and cancels on dispose', async () => {
    const state = snapshotState(createGame(makeSetups('men-at-arms', 'archers'), 42));
    const frames = sampleFrames().map((frame) => ({
      event: frame.event,
      eventIndex: frame.eventIndex,
      state,
    }));
    const fake = {
      descriptor: { seed: 42 },
      state,
      phase: 'execution' as const,
      resignedBy: null,
      result: null,
      blocked: null,
      pending: null,
      hasPlanCommitted: () => false,
      consumeFrames: () => frames.splice(0),
      decide: vi.fn(),
      commitPlan: vi.fn(),
    };
    const callbacks: Array<() => void> = [];
    const player: FramePlayer = { play: vi.fn(), cancel: vi.fn() };
    const sound = { play: vi.fn(), cancel: vi.fn() };
    const presenter = createOnlinePresenter({
      match: fake as unknown as OnlineMatch,
      seat: 0,
      player,
      sound,
      schedule: (callback) => {
        callbacks.push(callback);
        return callbacks.length;
      },
    });
    presenter.refresh();
    for (let guard = 0; guard < 5 && callbacks.length > 0; guard += 1) {
      callbacks.shift()?.();
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
    }
    expect(sound.play.mock.calls.map((call) => call[0].type)).toEqual([
      'ordersSet',
      'attackResolved',
      'injury',
      'death',
    ]);
    expect(player.play).toHaveBeenCalledTimes(2); // attackResolved and death animate

    presenter.dispose();
    expect(sound.cancel).toHaveBeenCalledTimes(1);
  });
});
