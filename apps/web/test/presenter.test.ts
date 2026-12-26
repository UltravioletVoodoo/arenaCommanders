import { describe, expect, it, vi } from 'vitest';
import { createGame, type GameState, type OrderPlan } from '@arena/engine';
import { CUE_TIMING } from '../src/animation/cues';
import { snapshotState, type PresentationFrame } from '../src/match/frames';
import { createMatchPresenter } from '../src/match/presenter';
import {
  presetMatchConfig,
  setupsForConfig,
  type LogEntry,
  type MatchConfig,
  type MatchSession,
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

function makeView(state: GameState, patch: Partial<MatchView> = {}): MatchView {
  return {
    state,
    screen: 'planning',
    prompt: null,
    logEntries: [],
    matchId: 1,
    round: state.round,
    config: CONFIG,
    ...patch,
  };
}

function scriptedFixture() {
  const baseState = snapshotState(createGame(setupsForConfig(CONFIG), CONFIG.seed));
  const initialView = makeView(baseState, { logEntries: [] });

  const entries: LogEntry[] = [
    { id: 0, type: 'ordersSet', text: 'Orders written', notable: false, round: 1 },
    { id: 1, type: 'moveStep', text: 'Moves', notable: false, round: 1 },
    { id: 2, type: 'attackResolved', text: 'Target is hit', notable: true, round: 1 },
  ];

  const afterOrder = snapshotState(baseState);
  const moved = snapshotState(baseState);
  const mover = moved.soldiers.find((soldier) => soldier.id === 'p1-s1')!;
  mover.tile = 6;
  const hit = snapshotState(moved);
  const victim = hit.soldiers.find((soldier) => soldier.id === 'p2-s1')!;
  victim.injuries.push({ uid: 'inj-1', kind: 'fleshWound' });

  const frames: PresentationFrame[] = [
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
    {
      event: {
        type: 'attackResolved',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'melee',
        defense: 'none',
        severity: 1,
        baseSeverity: 1,
        armorReduced: false,
        text: 'Target is hit',
        notable: true,
      },
      eventIndex: 2,
      state: hit,
    },
  ];

  const terminal = makeView(hit, {
    screen: 'prompt',
    prompt: { kind: 'activation', chooser: 0, options: ['p1-s1'] },
    logEntries: entries,
  });
  const resetState = snapshotState(createGame(setupsForConfig(CONFIG), 99));
  const resetView = makeView(resetState, { logEntries: [] });

  let current = initialView;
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
      current = terminal;
    },
    reset() {
      pending = [];
      current = resetView;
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
  return { session, initialView, frames, terminal, resetView };
}

async function flushQueue(clock: ReturnType<typeof makeClock>, presenter: ReturnType<typeof createMatchPresenter>) {
  for (let guard = 0; guard < 100; guard += 1) {
    await Promise.resolve();
    await Promise.resolve();
    const next = clock.queue.find((entry) => !entry.cancelled);
    if (!next) break;
    clock.queue.splice(clock.queue.indexOf(next), 1);
    next.callback();
  }
  await Promise.resolve();
  await Promise.resolve();
  await presenter.whenIdle();
}

function setup(options: { reducedMotion?: boolean } = {}) {
  const fixture = scriptedFixture();
  const clock = makeClock();
  const player = { play: vi.fn(), cancel: vi.fn() };
  const presenter = createMatchPresenter(CONFIG, {
    player,
    session: fixture.session,
    schedule: clock.schedule,
    cancelSchedule: clock.cancelSchedule,
    reducedMotion: options.reducedMotion ?? false,
  });
  return { ...fixture, clock, player, presenter };
}

describe('match presenter', () => {
  it('presents frames before exposing the terminal prompt and locks input while busy', async () => {
    const { presenter, clock, player, terminal, initialView } = setup();
    const seen: MatchView[] = [];
    presenter.subscribe((view) => seen.push(view));
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(initialView);
    await expect(presenter.whenIdle()).resolves.toBeUndefined();

    presenter.lockOrders({});
    expect(presenter.busy).toBe(true);
    expect(presenter.view.screen).toBe('presenting');
    expect(presenter.view.prompt).toBeNull();
    expect(presenter.view.logEntries).toHaveLength(1);
    expect(presenter.view.logEntries.some((entry) => entry.type === 'attackResolved')).toBe(false);
    expect(() => presenter.answer({ kind: 'activation', soldierId: 'p1-s1' })).toThrow(/Wait/);
    expect(() => presenter.lockOrders({})).toThrow(/Wait/);

    // Frame 0 has no cues and is batched; frame 1 starts a movement cue and waits.
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(player.play.mock.calls[0]?.[2].cues[0]).toMatchObject({
      kind: 'move',
      soldierId: 'p1-s1',
      from: 11,
      to: 6,
    });
    expect(clock.queue).toHaveLength(1);
    expect(clock.queue[0]?.delayMs).toBe(CUE_TIMING.moveStep);
    expect(seen.some((view) => view.screen === 'prompt')).toBe(false);

    await flushQueue(clock, presenter);
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(terminal);
    expect(presenter.view.screen).toBe('prompt');
    // Attack frame triggered a second wait and play, after movement.
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(seen[seen.length - 1]).toBe(terminal);
    const firstPromptView = seen.find((view) => view.screen === 'prompt');
    expect(firstPromptView).toBe(terminal);
    // Intermediate views showed progressive log entries and never the prompt.
    const presenting = seen.filter((view) => view.screen === 'presenting');
    expect(presenting.length).toBeGreaterThan(0);
    expect(presenting.every((view) => view.prompt === null)).toBe(true);
    expect(presenting.some((view) => view.logEntries.length === 2)).toBe(true);
  });

  it('skips playback for reduced motion and still exposes the terminal view', () => {
    const { presenter, clock, player, terminal } = setup({ reducedMotion: true });
    presenter.lockOrders({});
    expect(player.play).not.toHaveBeenCalled();
    expect(clock.queue).toHaveLength(0);
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(terminal);
  });

  it('scales scheduled delays by the playback speed', () => {
    const { presenter, clock } = setup();
    presenter.setSpeed(2);
    presenter.lockOrders({});
    expect(clock.queue[0]?.delayMs).toBe(CUE_TIMING.moveStep / 2);
  });

  it('cancels pending playback and effects on reset', async () => {
    const { presenter, clock, player, resetView } = setup();
    presenter.lockOrders({});
    expect(presenter.busy).toBe(true);
    expect(clock.queue).toHaveLength(1);

    presenter.reset({ ...CONFIG, seed: 99 });
    expect(player.cancel).toHaveBeenCalledTimes(1);
    expect(clock.queue[0]?.cancelled).toBe(true);
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(resetView);
    // A late callback from the cancelled wait must not resurrect old frames.
    clock.queue[0]!.callback();
    await Promise.resolve();
    await Promise.resolve();
    expect(presenter.view).toBe(resetView);
    await expect(presenter.whenIdle()).resolves.toBeUndefined();
  });

  it('holds the settled state for the plan hold before starting the next beat', async () => {
    const baseState = snapshotState(createGame(setupsForConfig(CONFIG), CONFIG.seed));
    const after = snapshotState(baseState);
    const frames: PresentationFrame[] = [
      {
        event: {
          type: 'attackResolved',
          soldierId: 'p1-s1',
          targetId: 'p2-s1',
          attackMode: 'melee',
          defense: 'none',
          severity: 3,
        },
        eventIndex: 0,
        state: after,
      },
      {
        event: { type: 'death', soldierId: 'p2-s1', tile: 12 },
        eventIndex: 1,
        state: after,
      },
    ];
    const terminal = makeView(after, {
      logEntries: [
        { id: 0, type: 'attackResolved', text: 'Critical injury', notable: true, round: 1 },
        { id: 1, type: 'death', text: 'Fallen', notable: true, round: 1 },
      ],
    });
    let current = makeView(baseState, { logEntries: [] });
    let pending: PresentationFrame[] = [];
    const session: MatchSession = {
      get view() {
        return current;
      },
      lockOrders() {
        pending = frames;
        current = terminal;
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
    const clock = makeClock();
    const player = { play: vi.fn(), cancel: vi.fn() };
    const presenter = createMatchPresenter(CONFIG, {
      player,
      session,
      schedule: clock.schedule,
      cancelSchedule: clock.cancelSchedule,
    });
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    };

    presenter.lockOrders({});
    expect(clock.queue).toHaveLength(1);
    expect(clock.queue[0]?.delayMs).toBe(CUE_TIMING.meleeImpactDelay + CUE_TIMING.hitCritical);
    expect(player.play).toHaveBeenCalledTimes(1);

    // The hit animation finishes and commits; the pause before the death beat
    // is then scheduled from the plan's hold.
    clock.queue.shift()!.callback();
    await settle();
    expect(clock.queue).toHaveLength(1);
    expect(clock.queue[0]?.delayMs).toBe(CUE_TIMING.holdCritical);
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(presenter.busy).toBe(true);
    expect(presenter.view.state).toBe(after);
    expect(presenter.view.logEntries.map((entry) => entry.id)).toEqual([0]);

    // Only after the hold does the death beat play, followed by its own hold.
    clock.queue.shift()!.callback();
    await settle();
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(clock.queue.map((entry) => entry.delayMs)).toEqual([CUE_TIMING.death]);
    clock.queue.shift()!.callback();
    await settle();
    expect(presenter.view.logEntries.map((entry) => entry.id)).toEqual([0, 1]);
    expect(clock.queue.map((entry) => entry.delayMs)).toEqual([CUE_TIMING.holdDeath]);

    clock.queue.shift()!.callback();
    await settle();
    await presenter.whenIdle();
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(terminal);
  });

  it('publishes immediately when an action produced no frames', () => {
    const { presenter, clock, player, terminal } = setup();
    presenter.answer({ kind: 'activation', soldierId: 'p1-s1' });
    expect(player.play).not.toHaveBeenCalled();
    expect(clock.queue).toHaveLength(0);
    expect(presenter.busy).toBe(false);
    expect(presenter.view).toBe(terminal);
  });
});
