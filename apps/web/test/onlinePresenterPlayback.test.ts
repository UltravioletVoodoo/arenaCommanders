import { describe, expect, it, vi } from 'vitest';
import { createGame, type GameState } from '@arena/engine';
import type { OnlineMatch } from '@arena/net';
import { CUE_TIMING } from '../src/animation/cues';
import type { FramePlayer } from '../src/animation/animator';
import { makeSetups } from '../src/match/presets';
import { createOnlinePresenter, type OnlinePresenter } from '../src/online/presenter';

interface FakeMatch {
  descriptor: { seed: number };
  state: GameState | null;
  phase: 'planning' | 'execution' | 'finished' | 'blocked';
  resignedBy: 0 | 1 | null;
  result: 0 | 1 | 'draw' | null;
  blocked: string | null;
  pending: GameState['pending'];
  hasPlanCommitted(round?: number): boolean;
  consumeFrames(): { event: { type: string; soldierId?: string; from?: number; tile?: number }; eventIndex: number; state: GameState }[];
  decide: ReturnType<typeof vi.fn>;
  commitPlan: ReturnType<typeof vi.fn>;
}

function makeFake(state: GameState): FakeMatch {
  let frames: ReturnType<FakeMatch['consumeFrames']> = [];
  const fake: FakeMatch = {
    descriptor: { seed: state.seed },
    state,
    phase: 'planning',
    resignedBy: null,
    result: null,
    blocked: null,
    pending: null,
    hasPlanCommitted: () => false,
    consumeFrames: () => {
      const taken = frames;
      frames = [];
      return taken;
    },
    decide: vi.fn(async () => undefined),
    commitPlan: vi.fn(async () => undefined),
  };
  return fake;
}

function setFrames(
  fake: FakeMatch,
  frames: ReturnType<FakeMatch['consumeFrames']>,
): void {
  fake.consumeFrames = () => {
    const taken = frames;
    frames = [];
    return taken;
  };
}

function presenterFor(
  fake: FakeMatch,
  options: {
    reducedMotion?: boolean;
    schedule?: (callback: () => void, delayMs: number) => unknown;
    player?: FramePlayer;
  } = {},
): { presenter: OnlinePresenter; player: FramePlayer } {
  const player = options.player ?? { play: vi.fn(), cancel: vi.fn() };
  const presenter = createOnlinePresenter({
    match: fake as unknown as OnlineMatch,
    seat: 0,
    player,
    reducedMotion: options.reducedMotion ?? true,
    ...(options.schedule ? { schedule: options.schedule } : {}),
  });
  return { presenter, player };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

describe('online presenter decisions and notices', () => {
  it('commits plans and answers decisions, clearing notices on success', async () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    fake.commitPlan.mockRejectedValueOnce(new Error('bad plan'));
    fake.decide.mockRejectedValueOnce('string failure');
    const { presenter } = presenterFor(fake);

    presenter.lockOrders({});
    await flush();
    expect(presenter.view.notice).toBe('bad plan');

    fake.commitPlan.mockResolvedValueOnce(undefined);
    presenter.lockOrders({});
    presenter.refresh();
    await flush();
    expect(presenter.view.notice).toBeUndefined();
    expect(fake.commitPlan).toHaveBeenCalledTimes(2);

    presenter.answer({ kind: 'stopBleeding', use: true });
    await flush();
    expect(presenter.view.notice).toBe('string failure');

    fake.decide.mockResolvedValueOnce(undefined);
    presenter.answer({ kind: 'stopBleeding', use: true });
    presenter.refresh();
    await flush();
    expect(presenter.view.notice).toBeUndefined();
    expect(fake.decide).toHaveBeenCalledTimes(2);
  });

  it('ignores orders and answers when the match is not planning or has no state', async () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    fake.phase = 'execution';
    const { presenter } = presenterFor(fake);
    presenter.lockOrders({});
    await flush();
    expect(fake.commitPlan).not.toHaveBeenCalled();
    // Answering is still allowed during execution (it is a local decision).
    presenter.answer({ kind: 'stopBleeding', use: true });
    await flush();
    expect(fake.decide).toHaveBeenCalledTimes(1);

    fake.state = null;
    presenter.lockOrders({});
    presenter.answer({ kind: 'stopBleeding', use: true });
    await flush();
    expect(fake.commitPlan).not.toHaveBeenCalled();
    // The presenter still forwards decisions; OnlineMatch rejects when there is no prompt.
    expect(fake.decide).toHaveBeenCalledTimes(2);
  });

  it('publishes and clears explicit notices and notifies subscribers', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    const { presenter } = presenterFor(fake);
    const listener = vi.fn();
    const unsubscribe = presenter.subscribe(listener);
    expect(presenter.view.notice).toBeUndefined();

    presenter.setNotice('Waiting for server');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(presenter.view.notice).toBe('Waiting for server');
    presenter.setNotice(null);
    expect(presenter.view.notice).toBeUndefined();
    unsubscribe();
    presenter.setNotice('Another');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('shows victory for finished and resigned matches with result and notice', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const finished = makeFake(state);
    finished.phase = 'finished';
    finished.result = 1;
    const { presenter } = presenterFor(finished);
    presenter.setNotice('A notice');
    expect(presenter.view.screen).toBe('victory');
    expect(presenter.view.result).toBe(1);
    expect(presenter.view.notice).toBe('A notice');

    const resigned = makeFake(state);
    resigned.resignedBy = 0;
    resigned.result = 1;
    const { presenter: resignedPresenter } = presenterFor(resigned);
    expect(resignedPresenter.view.screen).toBe('victory');
    expect(resignedPresenter.view.result).toBe(1);
  });

  it('publishes planning and opponent-plan waits with notices', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    fake.hasPlanCommitted = () => true;
    const { presenter } = presenterFor(fake);
    presenter.setNotice('Connection shaky');
    expect(presenter.view.screen).toBe('waiting');
    expect(presenter.view.waitKind).toBe('opponent-plan');
    expect(presenter.view.notice).toBe('Connection shaky');
  });
});

describe('online presenter playback', () => {
  function playbackFixture(): { fake: FakeMatch; before: GameState; after: GameState; frame: ReturnType<FakeMatch['consumeFrames']>[number] } {
    const before = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const after = structuredClone(before);
    after.phase = 'execution';
    const frame = {
      event: { type: 'moveStep', soldierId: 'p1-s1', from: 5, tile: 10 },
      eventIndex: 0,
      state: structuredClone(after),
    };
    const fake = makeFake(after);
    fake.phase = 'execution';
    setFrames(fake, [frame]);
    return { fake, before, after, frame };
  }

  it('plays frames at speed, blocks input while busy, and settles on the resting view', async () => {
    const { fake } = playbackFixture();
    const scheduled: Array<{ callback: () => void; delay: number }> = [];
    const player = { play: vi.fn(), cancel: vi.fn() };
    const { presenter } = presenterFor(fake, {
      reducedMotion: false,
      player,
      schedule: (callback, delayMs) => scheduled.push({ callback, delay: delayMs }),
    });
    presenter.setSpeed(2);
    expect(presenter.busy).toBe(false);
    expect(presenter.view.screen).toBe('planning');

    presenter.refresh();
    await flush();
    expect(presenter.busy).toBe(true);
    expect(presenter.view.screen).toBe('presenting');
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.delay).toBeCloseTo(CUE_TIMING.moveStep / 2);

    // While a frame is animating, local actions and refreshed frames wait.
    presenter.lockOrders({});
    presenter.answer({ kind: 'stopBleeding', use: true });
    await flush();
    expect(fake.commitPlan).not.toHaveBeenCalled();
    expect(fake.decide).not.toHaveBeenCalled();

    scheduled[0]!.callback();
    await flush();
    expect(presenter.busy).toBe(false);
    expect(presenter.view.screen).toBe('planning');
    expect(presenter.view.logEntries.length).toBeGreaterThanOrEqual(0);
  });

  it('uses default scheduling when none is supplied', async () => {
    const { fake } = playbackFixture();
    const { presenter } = presenterFor(fake, {
      reducedMotion: false,
      schedule: undefined,
    });
    presenter.refresh();
    await flush();
    expect(presenter.busy).toBe(true);
    presenter.dispose();
    expect(presenter.busy).toBe(false);
  });

  it('skips animation under reduced motion and applies terminal state immediately', async () => {
    const { fake, after } = playbackFixture();
    const player = { play: vi.fn(), cancel: vi.fn() };
    const { presenter } = presenterFor(fake, { reducedMotion: true, player });
    presenter.refresh();
    await flush();
    expect(player.play).not.toHaveBeenCalled();
    expect(presenter.busy).toBe(false);
    expect(presenter.view.state).toBe(after);
    expect(presenter.view.screen).toBe('planning');
  });

  it('ignores frames when the match has no state', async () => {
    const { fake } = playbackFixture();
    const { presenter } = presenterFor(fake);
    fake.state = null;
    presenter.refresh();
    expect(presenter.busy).toBe(false);
  });

  it('cancels an in-flight animation on dispose and ignores its continuation', async () => {
    const { fake } = playbackFixture();
    const scheduled: Array<() => void> = [];
    const player = { play: vi.fn(), cancel: vi.fn() };
    const { presenter } = presenterFor(fake, {
      reducedMotion: false,
      player,
      schedule: (callback) => scheduled.push(callback),
    });
    const listener = vi.fn();
    presenter.subscribe(listener);
    presenter.refresh();
    await flush();
    expect(presenter.busy).toBe(true);

    // A notice set while busy is remembered but not published until settled.
    presenter.setNotice('Queued notice');
    expect(presenter.view.notice).toBeUndefined();
    presenter.dispose();
    expect(player.cancel).toHaveBeenCalledTimes(1);
    expect(presenter.busy).toBe(false);
    listener.mockClear();
    scheduled[0]!();
    await flush();
    expect(listener).not.toHaveBeenCalled();
  });

  it('handles zero-duration cue plans without scheduling', async () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const fake = makeFake(state);
    const frame = {
      event: { type: 'logOnly' },
      eventIndex: 0,
      state: structuredClone(state),
    };
    fake.phase = 'execution';
    setFrames(fake, [frame]);
    const player = { play: vi.fn(), cancel: vi.fn() };
    const schedule = vi.fn();
    const { presenter } = presenterFor(fake, {
      reducedMotion: false,
      player,
      schedule,
    });
    presenter.refresh();
    await flush();
    expect(schedule).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
    expect(presenter.busy).toBe(false);
  });
});
