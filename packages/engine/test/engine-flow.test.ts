import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  START_TILES,
  createGame,
  decide,
  hashSeed,
  livingSoldiers,
  lockPlan,
  setOrders,
  submitPlan,
  type Decision,
  type Direction,
  type GameState,
  type Prompt,
} from '../src/index';
import { countInjury, isBleeding } from '../src/soldier';
import { makeWeapon } from '../src/inventory';
import {
  IDLE,
  autoResolve,
  blankGame,
  defaultDecision,
  findSeed,
  lockBoth,
  makeSetups,
  newGame,
  place,
  plan,
} from './helpers';

function pendingOf<K extends Prompt['kind']>(
  state: GameState,
  kind: K,
): Extract<Prompt, { kind: K }> {
  const prompt = state.pending;
  if (!prompt || prompt.kind !== kind) {
    throw new Error(`Expected a ${kind} prompt, got ${prompt ? prompt.kind : 'none'}`);
  }
  return prompt as Extract<Prompt, { kind: K }>;
}

function eventTypes(state: GameState): string[] {
  return state.events.map((event) => event.type);
}

/** Two living soldiers, one per side, adjacent at 12 and 11. */
function twoSoldierGame(seed = 1): GameState {
  const state = blankGame(seed);
  place(state, 'p1-s1', 12, { facing: SOUTH });
  place(state, 'p2-s1', 11, { facing: NORTH });
  return state;
}

/** Only Player 1 has a soldier; every round immediately ends in victory. */
function soloGame(seed = 1): GameState {
  const state = blankGame(seed);
  place(state, 'p1-s1', 12, { facing: SOUTH });
  return state;
}

describe('createGame', () => {
  it('builds eight soldiers from the two deployment zones', () => {
    const state = newGame();
    expect(state.soldiers).toHaveLength(8);
    expect(state.soldiers.map((s) => s.id)).toEqual([
      'p1-s1',
      'p1-s2',
      'p1-s3',
      'p1-s4',
      'p2-s1',
      'p2-s2',
      'p2-s3',
      'p2-s4',
    ]);
    expect(state.soldiers.map((s) => s.name)).toEqual([
      'P1 Soldier 1',
      'P1 Soldier 2',
      'P1 Soldier 3',
      'P1 Soldier 4',
      'P2 Soldier 1',
      'P2 Soldier 2',
      'P2 Soldier 3',
      'P2 Soldier 4',
    ]);
    expect(state.soldiers.slice(0, 4).map((s) => s.tile)).toEqual([...START_TILES[0]!]);
    expect(state.soldiers.slice(4).map((s) => s.tile)).toEqual([...START_TILES[1]!]);
    expect(state.soldiers.slice(0, 4).every((s) => s.facing === SOUTH)).toBe(true);
    expect(state.soldiers.slice(4).every((s) => s.facing === NORTH)).toBe(true);
    expect(state.soldiers.every((s) => s.alive && s.held.length === 0 && s.armor.length === 0)).toBe(
      true,
    );
    expect(state.phase).toBe('planning');
    expect(state.round).toBe(1);
    expect(state.seed).toBe(1);
    expect(state.cursor).toBe(0);
    expect(state.locked).toEqual([false, false]);
    expect(state.winner).toBeNull();
    expect(state.events[0]?.type).toBe('gameStart');
  });

  it('names item uids per soldier and slot', () => {
    const state = newGame([
      { held: [{ kind: 'weapon', id: 'longsword' }], stowed: [{ kind: 'tool', id: 'shield' }] },
    ]);
    const soldier = state.soldiers[0]!;
    expect(soldier.held.map((item) => item.uid)).toEqual(['p1-s1-h1']);
    expect(soldier.stowed.map((item) => item.uid)).toEqual(['p1-s1-t1']);
    expect(soldier.held[0]).toMatchObject({ kind: 'weapon', id: 'longsword' });
  });

  it('rejects deployments that are not exactly four soldiers', () => {
    expect(() => createGame([{ soldiers: [] }, { soldiers: [] }])).toThrow(/exactly 4 soldiers/);
    expect(() =>
      createGame([
        { soldiers: makeSetups()[0]!.soldiers.slice(0, 3) },
        makeSetups()[1]!,
      ]),
    ).toThrow(/exactly 4 soldiers/);
  });

  it('rejects soldiers outside the deployment zone or on a duplicate tile', () => {
    expect(() => newGame([{ tile: 1 }])).toThrow(/deployment zone/);
    expect(() => newGame([{ tile: 5 }, { tile: 5 }])).toThrow(/already occupied/);
  });

  it('rejects invalid facings and more than two hands of held equipment', () => {
    expect(() => newGame([{ facing: 6 as Direction }])).toThrow(/invalid facing/);
    expect(() =>
      newGame([
        {
          held: [
            { kind: 'weapon', id: 'longbow' },
            { kind: 'weapon', id: 'longbow' },
          ],
        },
      ]),
    ).toThrow(/two hands/);
  });

  it('rejects duplicate armour layers and invalid ammunition', () => {
    expect(() => newGame([{ armor: ['gambeson', 'gambeson'] }])).toThrow(/two layers/);
    expect(() => newGame([{ ammo: { arrow: -1 } }])).toThrow(/non-negative integers/);
    expect(() => newGame([{ ammo: { bullet: 1.5 } }])).toThrow(/non-negative integers/);
  });
});

describe('planning', () => {
  it('requires exactly the living soldiers of that side', () => {
    const state = blankGame();
    place(state, 'p1-s1', 12);
    place(state, 'p1-s2', 10);
    expect(() => setOrders(state, 0, { 'p1-s1': [IDLE, IDLE] })).toThrow(/Missing orders for p1-s2/);
    expect(() => setOrders(state, 0, { nope: [IDLE, IDLE] })).toThrow(/Unknown or dead soldier/);
    expect(() => setOrders(state, 0, { 'p2-s2': [IDLE, IDLE] })).toThrow(/Unknown or dead soldier/);
  });

  it('validates order arguments at planning time', () => {
    const state = blankGame();
    place(state, 'p1-s1', 12);
    expect(() =>
      setOrders(state, 0, plan(state, 0, { 'p1-s1': [{ kind: 'move', tile: 99 }, IDLE] })),
    ).toThrow(/not a tile/);
    expect(() =>
      setOrders(state, 0, plan(state, 0, { 'p1-s1': [{ kind: 'switch', stow: 'missing' }, IDLE] })),
    ).toThrow(/currently held/);
    expect(() =>
      setOrders(state, 0, plan(state, 0, { 'p1-s1': [{ kind: 'switch', draw: 'missing' }, IDLE] })),
    ).toThrow(/currently stowed/);
    expect(() =>
      setOrders(state, 0, plan(state, 0, { 'p1-s1': [{ kind: 'switch' }, IDLE] })),
    ).toThrow(/must stow or draw/);
  });

  it('normalizes a zero-step same-facing Move and Do Nothing slot order', () => {
    const state = soloGame();
    setOrders(
      state,
      0,
      plan(state, 0, {
        'p1-s1': [
          { kind: 'move', tile: 12, path: [], facing: SOUTH },
          { kind: 'attack' },
        ],
      }),
    );
    expect(state.soldiers[0]!.orders).toEqual([{ kind: 'attack' }, IDLE]);
  });

  it('will not lock a plan before every soldier has orders', () => {
    const state = twoSoldierGame();
    expect(() => lockPlan(state, 0)).toThrow(/No orders have been set/);
  });

  it('will not lock twice and will not accept orders after execution starts', () => {
    const state = twoSoldierGame();
    const activePlan = plan(state, 0, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    submitPlan(state, 0, activePlan);
    expect(() => lockPlan(state, 0)).toThrow(/already locked/);
    submitPlan(state, 1, plan(state, 1));
    expect(state.phase).toBe('execution');
    expect(() => setOrders(state, 0, plan(state, 0))).toThrow(/planning phase/);
  });

  it('reveals the seed only after both players lock', () => {
    const state = twoSoldierGame();
    const activePlan = plan(state, 0, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    submitPlan(state, 0, activePlan);
    expect(state.phase).toBe('planning');
    expect(state.locked).toEqual([true, false]);
    expect(eventTypes(state)).not.toContain('seedRevealed');

    submitPlan(state, 1, plan(state, 1));
    expect(state.phase).toBe('execution');
    expect(eventTypes(state)).toContain('seedRevealed');
  });

  it('resolves and stores a shortest Move path and facing at order time when omitted (D52, D53)', () => {
    const state = soloGame();
    setOrders(state, 0, plan(state, 0, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] }));
    const soldier = state.soldiers[0]!;
    expect(soldier.orders?.[0]).toEqual({
      kind: 'move',
      tile: 13,
      path: [13],
      facing: SOUTH,
    });
  });

  it('keeps an explicit Move path and facing on the order', () => {
    const state = soloGame();
    setOrders(
      state,
      0,
      plan(state, 0, {
        'p1-s1': [{ kind: 'move', tile: 15, path: [13, 14, 15], facing: NORTH }, IDLE],
      }),
    );
    expect(state.soldiers[0]!.orders?.[0]).toEqual({
      kind: 'move',
      tile: 15,
      path: [13, 14, 15],
      facing: NORTH,
    });
  });

  it('rejects a Move facing that is not one of the six directions', () => {
    const state = soloGame();
    expect(() =>
      setOrders(
        state,
        0,
        plan(state, 0, {
          'p1-s1': [{ kind: 'move', tile: 13, facing: 6 as Direction }, IDLE],
        }),
      ),
    ).toThrow(/facing 6 is invalid/);
  });
});

describe('committed Move paths (D52) and facing (D53)', () => {
  it('walks the committed path without runtime path or facing prompts', () => {
    const state = soloGame();
    const mover = state.soldiers[0]!;
    lockBoth(state, {
      'p1-s1': [{ kind: 'move', tile: 15, path: [13, 14, 15], facing: NORTH }, IDLE],
    });
    const seen: string[] = [];
    autoResolve(state, (prompt) => {
      seen.push(prompt.kind);
      return defaultDecision(prompt);
    });

    expect(seen).not.toContain('path');
    expect(seen).not.toContain('facing');
    expect(mover.tile).toBe(15);
    expect(mover.facing).toBe(NORTH);
    expect(state.events.filter((event) => event.type === 'moveStep')).toHaveLength(3);
    expect(eventTypes(state)).toContain('facingSet');
  });

  it('rotates in place with a zero-step Move order, spending that order', () => {
    const state = soloGame();
    const mover = state.soldiers[0]!;
    lockBoth(state, {
      'p1-s1': [
        { kind: 'move', tile: 12, path: [], facing: NORTH },
        { kind: 'doNothing' },
      ],
    });
    autoResolve(state);

    expect(mover.tile).toBe(12);
    expect(mover.facing).toBe(NORTH);
    expect(eventTypes(state)).toContain('facingSet');
    expect(eventTypes(state)).not.toContain('moveStep');
  });

  it('stops with moveBlocked when the board changes mid-path, then applies committed facing', () => {
    const state = blankGame(1);
    const mover = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 14, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'move', tile: 15, path: [13, 14, 15], facing: NORTH }, IDLE],
    });

    const before = pendingOf(state, 'beforeOrder');
    expect(before.soldierId).toBe('p1-s1');
    decide(state, { kind: 'beforeOrder', choice: 'continue' });

    // Tile 14 is occupied, so the walk stops on 13 and the committed facing still applies.
    expect(mover.tile).toBe(13);
    expect(mover.facing).toBe(NORTH);
    expect(eventTypes(state)).toContain('moveBlocked');
    expect(state.events.find((event) => event.type === 'moveBlocked')).toMatchObject({
      soldierId: 'p1-s1',
      tile: 14,
    });
    expect(eventTypes(state).filter((type) => type === 'moveStep')).toHaveLength(1);
    expect(eventTypes(state)).toContain('facingSet');
    expect(state.pending?.kind).not.toBe('facing');

    autoResolve(state);
    expect(mover.tile).toBe(13);
    expect(mover.facing).toBe(NORTH);
  });
});

describe('activation and the turn coin', () => {
  it('gives the choice to Player 1 on a 1 and Player 2 on a 2', () => {
    const withExtras = (seed: number) => {
      const state = twoSoldierGame(seed);
      place(state, 'p1-s2', 22, { facing: SOUTH });
      place(state, 'p2-s2', 23, { facing: NORTH });
      return state;
    };
    const seed1 = findSeed([2], (value) => value === 1);
    const state1 = withExtras(seed1);
    lockBoth(state1);
    const first = pendingOf(state1, 'activation');
    expect(first.chooser).toBe(0);
    expect(first.options).toEqual(['p1-s1', 'p1-s2']);

    const seed2 = findSeed([2], (value) => value === 2);
    const state2 = withExtras(seed2);
    lockBoth(state2);
    const second = pendingOf(state2, 'activation');
    expect(second.chooser).toBe(1);
    expect(second.options).toEqual(['p2-s1', 'p2-s2']);
  });

  it('auto-activates when the chooser has only one eligible soldier', () => {
    const state = soloGame();
    place(state, 'p2-s1', 11, { facing: NORTH, actedThisRound: true });
    lockBoth(state, { 'p1-s1': [{ kind: 'move', tile: 11, path: [], facing: NORTH }, IDLE] });
    // No activation prompt: the sole unacted soldier starts its first order.
    const before = pendingOf(state, 'beforeOrder');
    expect(before.soldierId).toBe('p1-s1');
    expect(before.order.kind).toBe('move');
  });

  it('rejects choosing the wrong soldier and keeps the prompt available', () => {
    const seed = findSeed([2], (value) => value === 1);
    const state = twoSoldierGame(seed);
    place(state, 'p1-s2', 22, { facing: SOUTH });
    place(state, 'p2-s2', 23, { facing: NORTH });
    lockBoth(state);
    const before = state.pending;
    expect(() => decide(state, { kind: 'activation', soldierId: 'p2-s1' })).toThrow(
      /cannot be chosen/,
    );
    expect(state.pending).toBe(before);
  });

  it('skips the coin flip when one side has no unacted soldiers (D21)', () => {
    const state = blankGame(1);
    place(state, 'p1-s1', 12);
    place(state, 'p1-s2', 22);
    place(state, 'p2-s1', 11, { actedThisRound: true });
    lockBoth(state);
    const prompt = pendingOf(state, 'activation');
    expect(prompt.chooser).toBe(0);
    expect(prompt.options).toEqual(['p1-s1', 'p1-s2']);
    expect(eventTypes(state)).toContain('activationSkippedFlip');
    expect(eventTypes(state)).not.toContain('coinFlip');
  });
});

describe('round end', () => {
  it('advances the seed chain and resets per-round state', () => {
    const state = twoSoldierGame(12345);
    const initialSeed = state.seed;
    lockBoth(state);
    autoResolve(state);

    expect(state.phase).toBe('planning');
    expect(state.round).toBe(2);
    expect(state.seed).toBe(hashSeed(initialSeed));
    expect(state.cursor).toBe(0);
    expect(state.locked).toEqual([false, false]);
    for (const soldier of livingSoldiers(state)) {
      expect(soldier.orders).toBeNull();
      expect(soldier.actedThisRound).toBe(false);
      expect(soldier.reactionAvailable).toBe(true);
    }
    expect(state.events.some((event) => event.type === 'roundStart' && event.round === 2)).toBe(true);
  });

  it('declares victory only when the round ends with one side empty', () => {
    const state = soloGame();
    // A real order keeps the round in execution until autoResolve finishes it.
    lockBoth(state, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    expect(state.phase).toBe('execution');
    expect(state.winner).toBeNull();
    autoResolve(state);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe(0);
    expect(eventTypes(state)).toContain('gameOver');
  });

  it('declares a draw when both sides are empty at round end', () => {
    const state = blankGame(1);
    lockBoth(state);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe('draw');
    expect(eventTypes(state)).toContain('gameOver');
  });

  it('keeps living survivors activating after the other side is wiped mid-round (D18)', () => {
    const seed = findSeed(
      [2, 20],
      (value) => value === 1,
      (value) => value === 20,
    );
    const state = blankGame(seed);
    place(state, 'p1-s1', 12, { facing: SOUTH, held: [makeWeapon('sw', 'longsword')] });
    place(state, 'p1-s2', 11, { facing: SOUTH });
    place(state, 'p2-s1', 13, { facing: NORTH });
    lockBoth(state, {
      'p1-s1': [{ kind: 'attack' }, IDLE],
      // A real facing change gives the second survivor a prompt to observe.
      'p1-s2': [{ kind: 'move', tile: 11, path: [], facing: NORTH }, IDLE],
    });

    const opening = pendingOf(state, 'activation');
    expect(opening.chooser).toBe(0);
    expect(opening.options).toEqual(['p1-s1', 'p1-s2']);
    decide(state, { kind: 'activation', soldierId: 'p1-s1' });
    expect(pendingOf(state, 'beforeOrder').soldierId).toBe('p1-s1');
    decide(state, { kind: 'beforeOrder', choice: 'continue' });

    // One target but two weapon modes: the attack mode is a real choice.
    const attack = pendingOf(state, 'attack');
    expect(attack.options.length).toBeGreaterThan(1);
    decide(state, { kind: 'attack', optionId: attack.options[0]!.id });

    const defense = pendingOf(state, 'defense');
    expect(defense.defenderId).toBe('p2-s1');
    decide(state, { kind: 'defense', reaction: 'none' });

    // Natural 20 killed Player 2's only soldier, but the round is not over.
    expect(state.soldiers.find((s) => s.id === 'p2-s1')?.alive).toBe(false);
    expect(state.phase).toBe('execution');
    expect(state.winner).toBeNull();

    // The sole remaining P1 soldier activates automatically and reaches its
    // first order; the winner is not declared until that order resolves.
    const next = pendingOf(state, 'beforeOrder');
    expect(next.soldierId).toBe('p1-s2');
    decide(state, { kind: 'beforeOrder', choice: 'continue' });

    autoResolve(state);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe(0);
    expect(eventTypes(state)).toContain('gameOver');
  });
});

describe('before-order reactions', () => {
  it('Halt skips one order, consumes the reaction, and still runs the second order', () => {
    const state = soloGame();
    lockBoth(state, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    const before = pendingOf(state, 'beforeOrder');
    expect(before.options).toContain('halt');
    decide(state, { kind: 'beforeOrder', choice: 'halt' });

    autoResolve(state);
    const soldier = state.soldiers.find((s) => s.id === 'p1-s1')!;
    expect(soldier.tile).toBe(12); // the Move never happened
    expect(soldier.reactionAvailable).toBe(false);
    expect(eventTypes(state)).toContain('halt');
    expect(eventTypes(state)).toContain('orderSkipped');
    expect(eventTypes(state)).toContain('doNothing'); // the second order still ran
  });

  it('does not ask before a no-op order or offer Halting it', () => {
    const state = soloGame();
    lockBoth(state, { 'p1-s1': [IDLE, IDLE] });
    // Both IDLE orders are no-ops, so the lone-soldier round resolves silently.
    expect(state.phase).toBe('finished');
    expect(eventTypes(state)).not.toContain('halt');
    expect(eventTypes(state)).not.toContain('orderSkipped');
  });

  it('offers Stop Bleeding only at the end of the activation', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'b1', kind: 'bleeding' }],
      bleedingFromRound: 1,
      reactionAvailable: true,
    });
    lockBoth(state, { 'p1-s1': [IDLE, IDLE] });
    const prompt = pendingOf(state, 'stopBleeding');
    expect(prompt.soldierId).toBe('p1-s1');
    decide(state, { kind: 'stopBleeding', use: true });

    expect(soldier.bleedingFromRound).toBeNull();
    expect(isBleeding(soldier)).toBe(false);
    expect(countInjury(soldier, 'bleeding')).toBe(1);
    expect(soldier.reactionAvailable).toBe(false);
    expect(eventTypes(state)).toContain('stopBleeding');
  });

  it('never includes stopBleeding in a beforeOrder prompt', () => {
    const state = soloGame();
    place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'b1', kind: 'bleeding' }],
      bleedingFromRound: 1,
      reactionAvailable: true,
    });
    lockBoth(state, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    const before = pendingOf(state, 'beforeOrder');
    expect(before.options).toEqual(['continue', 'halt']);
  });
});

describe('bleeding timing (D47)', () => {
  it('ticks at the end of an activation once bleeding is due', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'b1', kind: 'bleeding' }],
      bleedingFromRound: 1,
      reactionAvailable: true,
    });
    lockBoth(state, { 'p1-s1': [IDLE, IDLE] });

    autoResolve(state, (prompt) =>
      prompt.kind === 'stopBleeding' ? { kind: 'stopBleeding', use: false } : defaultDecision(prompt),
    );
    expect(countInjury(soldier, 'bleeding')).toBe(2);
    expect(eventTypes(state)).toContain('bleedingTick');
  });

  it('does not tick when Stop Bleeding is used at the end of the activation', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'b1', kind: 'bleeding' }],
      bleedingFromRound: 1,
      reactionAvailable: true,
    });
    lockBoth(state, { 'p1-s1': [IDLE, IDLE] });

    autoResolve(state, (prompt) =>
      prompt.kind === 'stopBleeding' ? { kind: 'stopBleeding', use: true } : defaultDecision(prompt),
    );
    expect(countInjury(soldier, 'bleeding')).toBe(1);
    expect(soldier.bleedingFromRound).toBeNull();
    expect(eventTypes(state)).toContain('stopBleeding');
    expect(eventTypes(state)).not.toContain('bleedingTick');
  });

  it('waits until the next activation when bleeding begins during the soldier’s own turn', () => {
    // The mover leaves a longsword-armed enemy's reach and takes a minor slashing hit.
    const seed = findSeed(
      [2, 20],
      (value) => value === 1,
      (value) => value >= 2 && value <= 7,
    );
    const state = blankGame(seed);
    const mover = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 11, {
      facing: SOUTH,
      held: [makeWeapon('ls', 'longsword')],
    });

    const policy = (prompt: Prompt): Decision => {
      if (prompt.kind === 'reaction') {
        const slashing = prompt.options.find(
          (option) => option.option?.profile.damageType === 'slashing',
        );
        if (slashing) return { kind: 'reaction', optionId: slashing.id };
      }
      return defaultDecision(prompt);
    };

    lockBoth(state, { 'p1-s1': [{ kind: 'move', tile: 13 }, IDLE] });
    autoResolve(state, policy);

    expect(state.round).toBe(2);
    expect(countInjury(mover, 'bleeding')).toBe(1);
    expect(mover.bleedingFromRound).toBe(2);
    expect(eventTypes(state)).toContain('bleedingStarted');

    lockBoth(state);
    autoResolve(state);

    expect(countInjury(mover, 'bleeding')).toBe(2);
    expect(eventTypes(state)).toContain('bleedingTick');
  });
});

describe('injury-driven order choices', () => {
  it('Punctured Organ executes only the chosen order', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'po', kind: 'puncturedOrgan' }],
    });
    lockBoth(state, {
      'p1-s1': [
        { kind: 'move', tile: 13 },
        { kind: 'move', tile: 14 },
      ],
    });

    const choice = pendingOf(state, 'chooseOrder');
    expect(choice.soldierId).toBe('p1-s1');
    expect(choice.options).toEqual([0, 1]);
    decide(state, { kind: 'chooseOrder', orderIndex: 0 });

    autoResolve(state);
    expect(soldier.tile).toBe(13); // the second order was skipped
  });

  it('skips the Punctured Organ prompt when both orders have the same effect', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'po', kind: 'puncturedOrgan' }],
    });
    lockBoth(state, {
      'p1-s1': [
        { kind: 'attack' },
        { kind: 'attack' },
      ],
    });
    autoResolve(state);
    expect(soldier.tile).toBe(12);
    // Only the first Attack ran; the second was skipped by Punctured Organ.
    expect(eventTypes(state).filter((type) => type === 'orderWasted')).toHaveLength(1);
    expect(state.phase).toBe('finished');
  });

  it('Dazed swaps the next activation and expires at the end of that round', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [{ uid: 'dz', kind: 'dazed' }],
    });
    lockBoth(state, {
      'p1-s1': [
        { kind: 'move', tile: 13 },
        { kind: 'move', tile: 14 },
      ],
    });

    autoResolve(state);
    expect(eventTypes(state)).toContain('dazedSwapped');
    expect(soldier.tile).toBe(13); // moved to 14 first, then 13
    expect(countInjury(soldier, 'dazed')).toBe(0);
    expect(eventTypes(state)).toContain('dazedExpired');
  });

  it('Dazed still swaps before a Punctured Organ choice (D45)', () => {
    const state = soloGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      injuries: [
        { uid: 'dz', kind: 'dazed' },
        { uid: 'po', kind: 'puncturedOrgan' },
      ],
    });
    lockBoth(state, {
      'p1-s1': [
        { kind: 'move', tile: 13 },
        { kind: 'move', tile: 14 },
      ],
    });

    expect(pendingOf(state, 'chooseOrder').options).toEqual([0, 1]);
    decide(state, { kind: 'chooseOrder', orderIndex: 0 });
    autoResolve(state);

    expect(eventTypes(state)).toContain('dazedSwapped');
    expect(soldier.tile).toBe(14); // index 0 of the swapped pair is the Move to 14
  });
});

describe('determinism', () => {
  it('produces identical events and positions from the same seed and policy', () => {
    const first = newGame([], [], 424242);
    const second = newGame([], [], 424242);
    lockBoth(first);
    lockBoth(second);
    autoResolve(first);
    autoResolve(second);

    expect(first.events).toEqual(second.events);
    expect(first.seed).toBe(second.seed);
    expect(first.cursor).toBe(second.cursor);
    expect(first.soldiers.map((s) => [s.id, s.tile, s.alive])).toEqual(
      second.soldiers.map((s) => [s.id, s.tile, s.alive]),
    );
  });
});
