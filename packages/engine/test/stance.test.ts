import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  createGame,
  decide,
  defensePreferenceOptionsFor,
  makeTool,
  makeWeapon,
  placeReceivedItem,
  reactionPreferenceOptionsFor,
  sanitizeStance,
  soldierById,
  stepExecuteOrder,
  type DefensePreference,
  type GameState,
  type Item,
  type Order,
  type ReactionAttackPreference,
  type Stance,
} from '../src/index';
import {
  PASS,
  autoResolve,
  blankGame,
  defaultDecision,
  findSeed,
  lockBoth,
  makeSetups,
  place,
  plan,
  type SoldierPatch,
} from './helpers';

function eventsOf(state: GameState, type: string) {
  return state.events.filter((event) => event.type === type);
}

function pref(
  weaponUid: string,
  damageType: ReactionAttackPreference['damageType'] = 'slashing',
  mode: ReactionAttackPreference['mode'] = 'melee',
): ReactionAttackPreference {
  return { weaponUid, mode, damageType };
}

function defensive(...defenses: DefensePreference[]): Stance {
  return { mode: 'defensive', reactions: [], defenses };
}

function aggressive(...reactions: ReactionAttackPreference[]): Stance {
  return { mode: 'aggressive', reactions, defenses: [] };
}

/** Stop after the next activation prompt so per-round flags can be inspected. */
function runRound(state: GameState, stopAtNextActivation: boolean): GameState {
  let activationsSeen = 0;
  let guard = 0;
  while (state.pending) {
    guard += 1;
    if (guard > 5000) throw new Error('runRound did not terminate');
    if (state.pending.kind === 'activation') {
      activationsSeen += 1;
      if (stopAtNextActivation && activationsSeen > 1) break;
    }
    decide(state, defaultDecision(state.pending));
  }
  return state;
}

/** P1 soldier 1 on 12 (SOUTH) attacks P2 soldier 1 on 13 (NORTH). */
function duel(options: {
  seed?: number;
  attackerHeld?: Item[];
  defenderHeld?: Item[];
  defenderStowed?: Item[];
  defenderStance?: Stance;
  defenderPatch?: SoldierPatch;
  attackerOrders?: [Order, Order];
}): GameState {
  const state = blankGame(options.seed ?? 1);
  place(state, 'p1-s1', 12, {
    facing: SOUTH,
    held: options.attackerHeld ?? [makeWeapon('sw', 'longsword')],
  });
  place(state, 'p2-s1', 13, {
    facing: NORTH,
    actedThisRound: true,
    held: options.defenderHeld ?? [],
    stowed: options.defenderStowed ?? [],
    ...(options.defenderStance ? { stance: options.defenderStance } : {}),
    ...options.defenderPatch,
  });
  // Two unacted spares keep the next activation a real choice, so execution
  // pauses right after the attacker's turn.
  place(state, 'p1-s2', 21, { facing: NORTH });
  place(state, 'p1-s3', 22, { facing: NORTH });
  lockBoth(
    state,
    { 'p1-s1': options.attackerOrders ?? [{ kind: 'attack' }, PASS] },
    { 'p2-s1': [PASS, PASS] },
  );
  return state;
}

/* ------------------------------------------------------------------ */
/* Defaults, stickiness, validation                                    */
/* ------------------------------------------------------------------ */

describe('stance defaults and plan validation', () => {
  it('starts every soldier defensive with Dodge first and all melee profiles queued', () => {
    const state = createGame(
      makeSetups([{ held: [{ kind: 'weapon', id: 'longsword' }] }], []),
      1,
    );
    const soldier = state.soldiers[0]!;
    expect(soldier.stance.mode).toBe('defensive');
    expect(soldier.stance.defenses).toEqual([{ kind: 'dodge' }]);
    expect(soldier.stance.reactions).toEqual([
      { weaponUid: 'p1-s1-h1', mode: 'melee', damageType: 'slashing' },
      { weaponUid: 'p1-s1-h1', mode: 'melee', damageType: 'piercing' },
    ]);
  });

  it('starts a shield holder with shield Parry first and Dodge as fallback', () => {
    const state = createGame(
      makeSetups(
        [
          {
            held: [
              { kind: 'weapon', id: 'longsword' },
              { kind: 'tool', id: 'shield' },
            ],
          },
        ],
        [],
      ),
      1,
    );
    const soldier = state.soldiers[0]!;
    expect(soldier.stance.mode).toBe('defensive');
    expect(soldier.stance.defenses).toEqual([
      { kind: 'parry', itemUid: 'p1-s1-h2' },
      { kind: 'dodge' },
    ]);
  });

  it('uses the stance written in the setup instead of the default', () => {
    const [p1, p2] = makeSetups(
      [
        {
          held: [
            { kind: 'weapon', id: 'longsword' },
            { kind: 'tool', id: 'shield' },
          ],
        },
      ],
      [],
    );
    // The setup carries gear references, not runtime uids.
    const withStance = {
      soldiers: p1.soldiers.map((soldier, index) =>
        index === 0
          ? {
              ...soldier,
              stance: {
                mode: 'defensive' as const,
                reactions: [],
                defenses: [
                  {
                    kind: 'parry' as const,
                    item: { kind: 'weapon' as const, id: 'longsword' as const },
                  },
                  { kind: 'dodge' as const },
                ],
              },
            }
          : soldier,
      ),
    };
    const state = createGame([withStance, p2], 1);
    expect(state.soldiers[0]!.stance).toEqual({
      mode: 'defensive',
      reactions: [],
      defenses: [
        { kind: 'parry', itemUid: 'p1-s1-h1' },
        { kind: 'dodge' },
      ],
    });
    expect(state.soldiers[1]!.stance.defenses).toEqual([{ kind: 'dodge' }]);
  });

  it('rejects an invalid setup stance', () => {
    const [p1, p2] = makeSetups([{ held: [{ kind: 'weapon', id: 'longsword' }] }], []);
    const withStance = {
      soldiers: p1.soldiers.map((soldier, index) =>
        index === 0
          ? {
              ...soldier,
              stance: {
                mode: 'defensive' as const,
                reactions: [],
                defenses: [
                  {
                    kind: 'parry' as const,
                    item: { kind: 'weapon' as const, id: 'dagger' as const },
                  },
                ],
              },
            }
          : soldier,
      ),
    };
    expect(() => createGame([withStance, p2], 1)).toThrow(/defense item is not carried/);
  });

  it('does not default to parrying with a stowed shield', () => {
    const state = createGame(
      makeSetups([{ held: [], stowed: [{ kind: 'tool', id: 'shield' }] }], []),
      1,
    );
    expect(state.soldiers[0]!.stance.defenses).toEqual([{ kind: 'dodge' }]);
  });

  it('queues the Fist reaction profile for an unarmed soldier', () => {
    const state = createGame(makeSetups([{ held: [] }], []), 1);
    const soldier = state.soldiers[0]!;
    expect(soldier.stance.reactions).toEqual([
      { weaponUid: 'fist', mode: 'melee', damageType: 'bludgeoning' },
    ]);
  });

  it('keeps a soldier’s stance across rounds when the plan omits it', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeWeapon('sw', 'longsword')],
    });
    place(state, 'p2-s1', 13, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': {
        orders: [PASS, PASS],
        stance: aggressive(pref('sw')),
      },
    });
    autoResolve(state);

    expect(state.round).toBe(2);
    expect(state.phase).toBe('planning');
    expect(soldier.stance.mode).toBe('aggressive');
    expect(soldier.stance.reactions).toEqual([pref('sw')]);

    // A second round that does not mention the stance keeps it.
    lockBoth(state);
    expect(soldier.stance.mode).toBe('aggressive');
    expect(soldier.stance.reactions).toEqual([pref('sw')]);
  });

  it('rejects stances naming gear the soldier does not carry or cannot use', () => {
    const state = blankGame();
    place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword'), makeTool('bo', 'bolas')],
    });
    const overrides = (stance: Stance) => ({
      'p1-s1': { orders: [PASS, PASS] as [Order, Order], stance },
    });
    expect(plan(state, 0, overrides(defensive({ kind: 'dodge' })))).toBeDefined();
    expect(() => lockBoth(state, overrides(aggressive(pref('missing'))))).toThrow(
      /not carried/,
    );
    expect(() => lockBoth(state, overrides(aggressive(pref('bo'))))).toThrow(
      /cannot make/,
    );
    expect(() =>
      lockBoth(
        state,
        overrides(aggressive({ weaponUid: 'sw', mode: 'ranged', damageType: 'piercing' })),
      ),
    ).toThrow(/cannot make a ranged piercing attack/);
    expect(() =>
      lockBoth(state, overrides(defensive({ kind: 'parry', itemUid: 'bo' }))),
    ).toThrow(/cannot parry/);
    expect(() =>
      lockBoth(
        state,
        overrides(aggressive(pref('fist', 'bludgeoning'))),
      ),
    ).toThrow(/Unarmed reaction/);
  });

  it('accepts a Fist reaction preference for an unarmed soldier', () => {
    const state = blankGame();
    place(state, 'p1-s1', 12, { facing: SOUTH });
    const stance = aggressive(pref('fist', 'bludgeoning'));
    expect(() =>
      lockBoth(state, {
        'p1-s1': { orders: [PASS, PASS], stance },
      }),
    ).not.toThrow();
  });

  it('drops stance preferences for gear lost before the next round', () => {
    const missingParry: DefensePreference = { kind: 'parry', itemUid: 'gone' };
    const stance: Stance = {
      mode: 'defensive',
      reactions: [pref('sw'), pref('gone')],
      defenses: [missingParry, { kind: 'parry', itemUid: 'sh' }, { kind: 'dodge' }],
    };
    const raw: Stance = {
      mode: 'aggressive',
      reactions: [pref('missing'), pref('sw')],
      defenses: stance.defenses,
    };
    const carried = {
      held: [makeWeapon('sw', 'longsword')],
      stowed: [makeTool('sh', 'shield')],
    };
    const clean = sanitizeStance(raw, carried);
    expect(clean.mode).toBe('aggressive');
    expect(clean.reactions).toEqual([pref('sw')]);
    expect(clean.defenses).toEqual([
      { kind: 'parry', itemUid: 'sh' },
      { kind: 'dodge' },
    ]);
  });

  it('lists the reaction and defense options available for planning', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword')],
      stowed: [makeTool('sh', 'shield'), makeWeapon('sl', 'sling')],
    });
    expect(reactionPreferenceOptionsFor(soldier).map((o) => [o.label, o.held])).toEqual([
      ['Longsword (slashing)', true],
      ['Longsword (versatile piercing)', true],
    ]);
    expect(defensePreferenceOptionsFor(soldier).map((o) => [o.label, o.held])).toEqual([
      ['Dodge (d4 > 1)', true],
      ['Parry with Longsword', true],
      ['Parry with Shield (stowed)', false],
    ]);
  });
});

describe('gaining a shield during combat', () => {
  it('switches to shield Parry first when a shield is drawn with Switch Equipment', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword')],
      stowed: [makeTool('sh', 'shield')],
      stance: defensive({ kind: 'dodge' }),
    });
    stepExecuteOrder(state, {
      kind: 'executeOrder',
      soldierId: soldier.id,
      order: { kind: 'switch', draw: 'sh' },
      stage: 'init',
    });
    expect(soldier.held.map((item) => item.uid)).toEqual(['sw', 'sh']);
    expect(soldier.stance.defenses).toEqual([
      { kind: 'parry', itemUid: 'sh' },
      { kind: 'dodge' },
    ]);
  });

  it('switches to shield Parry first when a shield is picked up into hand', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword')],
      stance: defensive({ kind: 'dodge' }),
    });
    const shield = makeTool('sh', 'shield');
    expect(placeReceivedItem(state, soldier, shield, 'draw')).toBe('draw');
    expect(soldier.stance.defenses).toEqual([
      { kind: 'parry', itemUid: 'sh' },
      { kind: 'dodge' },
    ]);
  });

  it('leaves the stance alone when a picked-up shield is stowed', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword')],
      stance: defensive({ kind: 'dodge' }),
    });
    expect(placeReceivedItem(state, soldier, makeTool('sh', 'shield'), 'stow')).toBe('stow');
    expect(soldier.stance.defenses).toEqual([{ kind: 'dodge' }]);
  });

  it('promotes a shield preference that was ranked below other defenses', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, {
      held: [makeWeapon('sw', 'longsword')],
      stowed: [makeTool('sh', 'shield')],
      stance: defensive(
        { kind: 'dodge' },
        { kind: 'parry', itemUid: 'sw' },
        { kind: 'parry', itemUid: 'sh' },
      ),
    });
    stepExecuteOrder(state, {
      kind: 'executeOrder',
      soldierId: soldier.id,
      order: { kind: 'switch', draw: 'sh' },
      stage: 'init',
    });
    expect(soldier.stance.defenses).toEqual([
      { kind: 'parry', itemUid: 'sh' },
      { kind: 'dodge' },
      { kind: 'parry', itemUid: 'sw' },
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* Defensive resolution                                                */
/* ------------------------------------------------------------------ */

describe('defensive commitment', () => {
  it('uses the first legal preference, skipping a parry item that is not held', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 20,
    );
    const state = duel({
      seed,
      defenderHeld: [makeWeapon('dg', 'dagger')],
      defenderStowed: [makeTool('sh', 'shield')],
      defenderStance: defensive(
        { kind: 'parry', itemUid: 'sh' },
        { kind: 'parry', itemUid: 'dg' },
        { kind: 'dodge' },
      ),
    });
    runRound(state, true);

    const defender = soldierById(state, 'p2-s1');
    expect(eventsOf(state, 'parry')[0]).toMatchObject({ item: 'dg', roll: 1, destroyed: true });
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(defender.alive).toBe(true);
    expect(defender.injuries).toEqual([]);
    expect(defender.held).toEqual([]);
    expect(defender.reactionAvailable).toBe(false);
  });

  it('falls back to Dodge when the preferred parry item is only stowed', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 20,
    );
    const state = duel({
      seed,
      defenderStowed: [makeWeapon('dg', 'dagger')],
      defenderStance: defensive(
        { kind: 'parry', itemUid: 'dg' },
        { kind: 'dodge' },
      ),
    });
    runRound(state, true);

    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'dodge')[0]).toMatchObject({ roll: 1, success: true });
    expect(soldierById(state, 'p2-s1').reactionAvailable).toBe(false);
    expect(eventsOf(state, 'attackRoll')[0]).toMatchObject({ roll: 20, defense: 'dodge' });
  });

  it('skips Dodge and Parry while grappled and takes the hit with the reaction unspent', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      defenderHeld: [makeWeapon('dg', 'dagger')],
      defenderStance: defensive({
        kind: 'dodge',
      }, {
        kind: 'parry',
        itemUid: 'dg',
      }),
      defenderPatch: {
        grapple: { kind: 'bolas', bolas: makeTool('b', 'bolas') },
      },
    });
    runRound(state, true);

    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'defenseUnavailable')).toHaveLength(1);
    const defender = soldierById(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.held).toHaveLength(1);
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
  });

  it('exhausts the preference list and takes the hit with the reaction unspent', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      defenderStowed: [makeTool('sh', 'shield')],
      defenderStance: defensive({ kind: 'parry', itemUid: 'sh' }),
    });
    runRound(state, true);

    const defender = soldierById(state, 'p2-s1');
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'defenseUnavailable')).toHaveLength(1);
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
    expect(state.cursor).toBe(1);
  });

  it('an aggressive soldier never defends even if defensive preferences are listed', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      defenderHeld: [makeWeapon('dg', 'dagger')],
      defenderStance: {
        mode: 'aggressive',
        reactions: [],
        defenses: [{ kind: 'dodge' }],
      },
    });
    runRound(state, true);

    const defender = soldierById(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'defenseUnavailable')).toHaveLength(0);
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
    expect(state.cursor).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Aggressive commitment                                               */
/* ------------------------------------------------------------------ */

function movementDuel(options: {
  seed?: number;
  reactorStance: Stance;
  reactorHeld?: Item[];
  reactorPatch?: SoldierPatch;
  moverHeld?: Item[];
}): GameState {
  const state = blankGame(options.seed ?? 1);
  place(state, 'p1-s1', 12, {
    facing: SOUTH,
    held: options.moverHeld ?? [],
  });
  place(state, 'p2-s1', 11, {
    facing: SOUTH,
    actedThisRound: true,
    held: options.reactorHeld ?? [makeWeapon('sw', 'longsword')],
    stance: options.reactorStance,
    ...options.reactorPatch,
  });
  place(state, 'p1-s2', 21, { facing: NORTH });
  place(state, 'p1-s3', 22, { facing: NORTH });
  lockBoth(state, {
    'p1-s1': {
      orders: [{ kind: 'move', tile: 13 }, PASS],
      stance: defensive(),
    },
  });
  return state;
}

describe('aggressive commitment', () => {
  it('uses the highest-priority triggered profile (dagger Flurry before the longsword)', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 8,
      (v) => v === 8,
    );
    const state = movementDuel({
      seed,
      reactorHeld: [makeWeapon('sw', 'longsword'), makeWeapon('dg', 'dagger')],
      reactorStance: aggressive(pref('dg', 'slashing'), pref('sw', 'slashing')),
    });
    runRound(state, true);

    const mover = soldierById(state, 'p1-s1');
    const reactor = soldierById(state, 'p2-s1');
    expect(eventsOf(state, 'reaction')[0]).toMatchObject({
      soldierId: 'p2-s1',
      targetId: 'p1-s1',
    });
    const rolls = eventsOf(state, 'attackRoll');
    expect(rolls).toHaveLength(2);
    expect(rolls.every((e) => e.isFlurryAttack === true)).toBe(true);
    expect(mover.tile).toBe(13);
    expect(reactor.reactionAvailable).toBe(false);
    expect(eventsOf(state, 'stanceRevealed')).toHaveLength(0); // stance stays implicit
  });

  it('an aggressive soldier with an empty preference list does not react', () => {
    const state = movementDuel({
      seed: 1,
      reactorStance: aggressive(),
    });
    runRound(state, true);

    const mover = soldierById(state, 'p1-s1');
    expect(eventsOf(state, 'reaction')).toHaveLength(0);
    expect(eventsOf(state, 'attackRoll')).toHaveLength(0);
    expect(mover.tile).toBe(13);
    expect(mover.injuries).toEqual([]);
    expect(soldierById(state, 'p2-s1').reactionAvailable).toBe(true);
  });

  it('a defensive soldier does not take the Opportunity Attack', () => {
    const state = movementDuel({
      seed: 1,
      reactorStance: defensive({ kind: 'dodge' }),
    });
    runRound(state, true);

    const mover = soldierById(state, 'p1-s1');
    expect(eventsOf(state, 'reaction')).toHaveLength(0);
    expect(mover.tile).toBe(13);
    expect(mover.injuries).toEqual([]);
    expect(soldierById(state, 'p2-s1').reactionAvailable).toBe(true);
  });
});
