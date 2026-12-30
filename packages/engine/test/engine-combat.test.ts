import { describe, expect, it } from 'vitest';
import { NORTH, SOUTH, SOUTH_WEST, UNARMORED, blockerVariants } from '../src/index';
import type {
  AttackOption,
  AttackPrompt,
  ArmorId,
  ArmorStack,
  Decision,
  GameState,
  GivePrompt,
  LootPrompt,
  Order,
  Prompt,
  ReceiveGivePrompt,
  SeveredArmPrompt,
  SoldierState,
  Stance,
} from '../src/index';
import {
  countInjury,
  decide,
  isBleeding,
  makeTool,
  makeWeapon,
  soldierById,
  wear,
} from '../src/index';
import {
  PASS,
  aggressiveStance,
  blankGame,
  defaultDecision,
  dodgeStance,
  findSeed,
  lockBoth,
  parryStance,
  place,
  type SoldierPatch,
} from './helpers';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

type Policy = (prompt: Prompt) => Decision;

type Handlers = {
  [K in Prompt['kind']]?: (prompt: Extract<Prompt, { kind: K }>) => Decision;
};

/** Policy that overrides selected prompt kinds and falls back to defaultDecision. */
function policyWith(handlers: Handlers): Policy {
  return (prompt) => {
    const handler = handlers[prompt.kind] as unknown as
      | ((p: Prompt) => Decision)
      | undefined;
    return handler ? handler(prompt) : defaultDecision(prompt);
  };
}

/**
 * Answer prompts with `policy` until planning resumes, the game ends, or —
 * when `stopAtNextActivation` is set — until a second activation prompt is
 * reached (keeping the round mid-execution for per-round flag assertions).
 */
function runRound(
  state: GameState,
  policy: Policy = defaultDecision,
  stopAtNextActivation = false,
): GameState {
  let guard = 0;
  let activationsSeen = 0;
  while (state.pending) {
    guard += 1;
    if (guard > 5000) throw new Error('runRound did not terminate');
    if (state.pending.kind === 'activation') {
      activationsSeen += 1;
      if (stopAtNextActivation && activationsSeen > 1) break;
    }
    decide(state, policy(state.pending));
  }
  return state;
}

function armorOf(...ids: ArmorId[]): ArmorStack {
  return ids.reduce<ArmorStack>((stack, id) => wear(stack, id), UNARMORED);
}

function soldier(state: GameState, id: string): SoldierState {
  return soldierById(state, id);
}

function eventsOf(state: GameState, type: string) {
  return state.events.filter((event) => event.type === type);
}

function pickAttack(
  prompt: AttackPrompt,
  predicate: (option: AttackOption) => boolean,
): AttackOption {
  const option = prompt.options.find(predicate);
  if (!option) {
    throw new Error(
      `No attack option matched among: ${prompt.options.map((o) => o.label).join('; ')}`,
    );
  }
  return option;
}

/** An aggressive stance preferring the given melee reaction profiles in order. */
function reactionAttack(
  ...preferences: Stance['reactions']
): Stance {
  return aggressiveStance(preferences);
}

interface DuelOptions {
  seed?: number;
  attackerTile?: number;
  defenderTile?: number;
  attacker?: SoldierPatch;
  defender?: SoldierPatch;
  attackerOrders?: [Order, Order];
  defenderOrders?: [Order, Order];
  attackerStance?: Stance;
  defenderStance?: Stance;
  /**
   * Adds an unacted P1 soldier parked at 21 so that execution pauses at an
   * activation prompt after the attacker's turn instead of resetting the
   * round. Lets tests inspect per-round flags such as reactionAvailable.
   */
  holdOpen?: boolean;
  setup?: (state: GameState) => void;
}

/**
 * P1's soldier 1 (default tile 12, facing SOUTH) against P2's soldier 1.
 * The defender is marked as having acted so the coin flip is skipped and the
 * first roll is the first roll of the attack itself.
 */
function duel(options: DuelOptions = {}): GameState {
  const state = blankGame(options.seed ?? 1);
  place(state, 'p1-s1', options.attackerTile ?? 12, {
    facing: SOUTH,
    ...options.attacker,
  });
  place(state, 'p2-s1', options.defenderTile ?? 13, {
    facing: NORTH,
    actedThisRound: true,
    ...options.defender,
  });
  options.setup?.(state);
  if (options.holdOpen) {
    // Park two unacted P1 soldiers so the next activation still has a real
    // choice and the round pauses after the attacker's turn.
    const spares = state.soldiers
      .filter((s) => s.owner === 0 && s.id !== 'p1-s1' && !s.alive)
      .slice(0, 2);
    spares.forEach((spare, index) => {
      place(state, spare.id, index === 0 ? 21 : 22, { facing: NORTH });
    });
  }
  const attackerOrders = options.attackerOrders ?? [{ kind: 'attack' }, PASS];
  const defenderOrders = options.defenderOrders ?? [PASS, PASS];
  lockBoth(
    state,
    {
      'p1-s1':
        options.attackerStance !== undefined
          ? { orders: attackerOrders, stance: options.attackerStance }
          : attackerOrders,
    },
    {
      'p2-s1':
        options.defenderStance !== undefined
          ? { orders: defenderOrders, stance: options.defenderStance }
          : defenderOrders,
    },
  );
  return state;
}

/* ------------------------------------------------------------------ */
/* Attack order basics                                                 */
/* ------------------------------------------------------------------ */

describe('attack basics', () => {
  it('wastes an Attack order when there is no legal target', () => {
    const state = duel({
      holdOpen: true,
      defenderTile: 15,
      attackerOrders: [{ kind: 'attack' }, { kind: 'attack' }],
    });
    let attackPromptSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          attackPromptSeen = true;
          return defaultDecision(prompt);
        },
      }),
      true,
    );
    expect(attackPromptSeen).toBe(false);
    expect(eventsOf(state, 'orderWasted')).toHaveLength(2);
    expect(eventsOf(state, 'orderWasted')[0]!.soldierId).toBe('p1-s1');
    expect(eventsOf(state, 'attackRoll')).toHaveLength(0);
    expect(state.cursor).toBe(0);
  });

  it('does not prompt for longsword mode, defaulting to slashing when unarmoured', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
    });
    let attackPromptSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          attackPromptSeen = true;
          return defaultDecision(prompt);
        },
      }),
      true,
    );

    expect(attackPromptSeen).toBe(false);
    // Auto-selected slashing (minor on a roll of 2 -> Bleeding).
    const defender = soldier(state, 'p2-s1');
    expect(defender.injuries.map((c) => c.kind)).toEqual(['bleeding']);
    expect(eventsOf(state, 'attackDeclared')[0]).toMatchObject({
      damageType: 'slashing',
    });
  });

  it('auto-selects piercing against chainmail and applies a minor piercing hit as Impaled', () => {
    const seed = findSeed(
      [20],
      (v) => v === 14,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('ls', 'longsword')] },
      defender: { armor: armorOf('chainmail') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['impaled']);
    // Chainmail is vulnerable to piercing, so the same hit also damages it.
    expect(defender.armor).toEqual([{ id: 'chainmail', damage: 1 }]);
    expect(eventsOf(state, 'armorDamaged')).toHaveLength(1);
    expect(eventsOf(state, 'attackDeclared')[0]).toMatchObject({
      damageType: 'piercing',
    });
    expect(eventsOf(state, 'attackResolved')).toHaveLength(1);
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      severity: 1,
      injuryType: 'piercing',
    });
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(state.cursor).toBe(1);
  });

  it('natural 1 misses and leaves armour untouched', () => {
    const seed = findSeed(
      [20],
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('gambeson') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries).toEqual([]);
    expect(defender.armor).toEqual(armorOf('gambeson'));
    expect(eventsOf(state, 'armorDamaged')).toHaveLength(0);
    expect(eventsOf(state, 'attackMissed')).toHaveLength(1);
    expect(eventsOf(state, 'attackMissed')[0]).toMatchObject({ roll: 1, reason: 'miss' });
  });

  it('an unarmed Fist deals bludgeoning and Dazes both attacker and defender on a hit', () => {
    const seed = findSeed(
      [20],
      (v) => v === 5,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defender: { facing: NORTH },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(attacker.alive).toBe(true);
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(attacker.injuries.map((c) => c.kind)).toEqual(['dazed']);
    const resolved = eventsOf(state, 'attackResolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      weaponId: 'fist',
      injuryType: 'bludgeoning',
      severity: 1,
    });
    const injuries = eventsOf(state, 'injury');
    expect(injuries.map((e) => e.soldierId).sort()).toEqual(['p1-s1', 'p2-s1']);
    expect(injuries.every((e) => e.damageType === 'bludgeoning')).toBe(true);
  });

  it('a natural 1 with a Fist is a miss: no defender or attacker injury', () => {
    const seed = findSeed(
      [20],
      (v) => v === 1,
    );
    const state = duel({ seed, holdOpen: true });
    runRound(state, defaultDecision, true);

    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
    expect(soldier(state, 'p1-s1').injuries).toEqual([]);
    expect(eventsOf(state, 'attackMissed')).toHaveLength(1);
  });

  it('a parried Fist still injures the attacker but not the defender', () => {
    const seed = findSeed(
      [4, 20],
      () => true,
      (v) => v === 8,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defender: { held: [makeTool('sh', 'shield')] },
      defenderStance: parryStance('sh'),
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(defender.injuries).toEqual([]);
    expect(attacker.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(eventsOf(state, 'parry')).toHaveLength(1);
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      defense: 'parry',
      severity: 0,
    });
  });

  it('a dodged Fist hurts neither the defender nor the attacker', () => {
    const seed = findSeed(
      [4, 20],
      () => true,
      (v) => v === 8,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
    expect(soldier(state, 'p1-s1').injuries).toEqual([]);
    expect(eventsOf(state, 'dodge')).toHaveLength(1);
  });

  it('a Fist still Dazes the attacker when armour prevents the defender injury', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defender: { armor: armorOf('fullPlate') },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(defender.injuries).toEqual([]);
    expect(defender.armor).toEqual([{ id: 'fullPlate', damage: 1 }]);
    expect(attacker.injuries.map((c) => c.kind)).toEqual(['dazed']);
  });

  it('Fist recoil can kill the attacker after the blow still lands', () => {
    const seed = findSeed(
      [20],
      (v) => v === 5,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: {
        injuries: [
          { uid: 'd1', kind: 'dazed' },
          { uid: 'd2', kind: 'dazed' },
          { uid: 'd3', kind: 'dazed' },
        ],
      },
    });
    runRound(state, defaultDecision, true);

    expect(soldier(state, 'p1-s1').alive).toBe(false);
    expect(soldier(state, 'p2-s1').alive).toBe(true);
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['dazed']);
  });

  it('natural 20 kills outright through full plate and leaves the armour untouched', () => {
    const seed = findSeed(
      [20],
      (v) => v === 20,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('fullPlate') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(false);
    expect(defender.injuries).toEqual([]);
    expect(defender.armor).toEqual(armorOf('fullPlate'));
    expect(eventsOf(state, 'armorDamaged')).toHaveLength(0);
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({ instantDeath: true });
    expect(eventsOf(state, 'death')).toHaveLength(1);
    expect(eventsOf(state, 'death')[0]).toMatchObject({ soldierId: 'p2-s1', cause: 'attack' });
  });

  it('gambeson turns a major slash into minor bleeding and fails after one hit', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('gambeson') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['bleeding']);
    expect(isBleeding(defender)).toBe(true);
    // The defender already acted this round, so the first tick is next round.
    expect(defender.bleedingFromRound).toBe(2);
    expect(defender.armor).toEqual([]);
    const damaged = eventsOf(state, 'armorDamaged');
    expect(damaged).toHaveLength(1);
    expect(damaged[0]!.failed).toBe('gambeson');
  });

  it('full plate stops a minor slash but still takes damage as bludgeoning', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('fullPlate') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries).toEqual([]);
    expect(defender.armor).toEqual([{ id: 'fullPlate', damage: 1 }]);
    const damaged = eventsOf(state, 'armorDamaged');
    expect(damaged).toHaveLength(1);
    expect(damaged[0]).toMatchObject({ failed: null, value: 1 });
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({ severity: 0 });
  });

  it('Brutal warhammer still inflicts Dazed through full plate', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('wh', 'warhammer')] },
      defender: { armor: armorOf('fullPlate') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(defender.armor).toEqual([{ id: 'fullPlate', damage: 1 }]);
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({ severity: 1 });
  });

  it('Katana Deadly upgrades injuries against an unarmoured target', () => {
    const minorSeed = findSeed(
      [20],
      (v) => v === 5,
    );
    const minorState = duel({
      seed: minorSeed,
      holdOpen: true,
      attacker: { held: [makeWeapon('kt', 'katana')] },
    });
    runRound(minorState, defaultDecision, true);
    const lightlyHit = soldier(minorState, 'p2-s1');
    expect(lightlyHit.alive).toBe(true);
    expect(lightlyHit.injuries.map((c) => c.kind)).toEqual(['fleshWound']);

    const critSeed = findSeed(
      [20],
      (v) => v === 15,
    );
    const critState = duel({
      seed: critSeed,
      holdOpen: true,
      attacker: { held: [makeWeapon('kt', 'katana')] },
    });
    runRound(critState, defaultDecision, true);
    const victim = soldier(critState, 'p2-s1');
    expect(victim.alive).toBe(false);
    expect(victim.injuries).toEqual([]);
    expect(eventsOf(critState, 'attackResolved')[0]).toMatchObject({
      severity: 4,
      instantDeath: true,
    });
  });

  it('Katana Deadly does not apply against an armoured target', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('kt', 'katana')] },
      defender: { armor: armorOf('gambeson') },
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    // Major slash (2) - gambeson protection (1) = minor bleeding.
    expect(defender.injuries.map((c) => c.kind)).toEqual(['bleeding']);
    expect(defender.armor).toEqual([]);
  });

  it('dagger Backstab ignores full plate when striking from outside the target’s vision', () => {
    const seed = findSeed(
      [20],
      (v) => v === 15,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('dg', 'dagger')] },
      defender: { facing: SOUTH, armor: armorOf('fullPlate'), stance: dodgeStance() },
      setup: (s) => {
        // A second visible enemy keeps the target choice pending.
        place(s, 'p2-s2', 7, { facing: NORTH, actedThisRound: true });
      },
    });
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(
            prompt,
            (o) =>
              o.profile.damageType === 'piercing' &&
              o.profile.backstabProperty &&
              !o.profile.flurry,
          ).id,
        }),
      }),
      true,
    );

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    // Critical piercing (Punctured Organ) with no armour reduction at all.
    expect(defender.injuries.map((c) => c.kind)).toEqual(['puncturedOrgan']);
    expect(defender.armor).toEqual(armorOf('fullPlate'));
    expect(eventsOf(state, 'armorDamaged')).toHaveLength(0);
    // The defender cannot see the attacker, so the planned Dodge is not legal.
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(defender.reactionAvailable).toBe(true);
    expect(state.cursor).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Flurry                                                              */
/* ------------------------------------------------------------------ */

describe('Flurry', () => {
  it('makes two independent downgraded attacks with no runtime defense prompt', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 16,
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('dg', 'dagger')] },
    });
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.flurry).id,
        }),
      }),
      true,
    );

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    // 16 is critical, downgraded to major slashing (Flesh Wound);
    // 10 is major, downgraded to minor slashing (Bleeding).
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound', 'bleeding']);
    // Taking the hits leaves the single reaction unused.
    expect(defender.reactionAvailable).toBe(true);
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    const rolls = eventsOf(state, 'attackRoll');
    expect(rolls.map((e) => e.roll)).toEqual([16, 10]);
    expect(rolls.every((e) => e.isFlurryAttack === true)).toBe(true);
    expect(rolls.every((e) => e.targetId === 'p2-s1')).toBe(true);
  });

  it('downgrades a Flurry natural 20 to a critical Severed Arm instead of instant death', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 20,
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('dg', 'dagger')] },
    });
    let severedPromptSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.flurry).id,
        }),
        severedArm: (prompt) => {
          severedPromptSeen = true;
          return defaultDecision(prompt);
        },
      }),
      true,
    );

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.armsLost).toBe(1);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['severedArm']);
    // The victim still chooses which of their two arms is lost, even unarmed.
    expect(severedPromptSeen).toBe(true);
    expect(defender.lostArm).toBe('left');
    expect(eventsOf(state, 'death')).toHaveLength(0);
    const rolls = eventsOf(state, 'attackRoll');
    expect(rolls.map((e) => e.roll)).toEqual([20, 1]);
    expect(rolls[0]).toMatchObject({ isFlurryAttack: true, roll: 20 });
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      severity: 3,
      injuryType: 'slashing',
    });
    expect(eventsOf(state, 'attackMissed')).toHaveLength(1);
  });

  it('wastes the second Flurry attack when the first kills its target', () => {
    const seed = findSeed(
      [20],
      (v) => v === 20,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('dg', 'dagger')] },
      defender: {
        injuries: [{ uid: 'prior', kind: 'concussed' }],
        held: [makeWeapon('ls', 'longsword')],
      },
    });
    let severedSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.flurry).id,
        }),
        severedArm: (prompt) => {
          severedSeen = true;
          return defaultDecision(prompt);
        },
      }),
      true,
    );

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(false);
    // The second critical (Severed Arm) kills before its arm-loss effect applies.
    expect(defender.injuries.map((c) => c.kind)).toEqual(['concussed', 'severedArm']);
    expect(severedSeen).toBe(false);
    // Concussed soldiers cannot use reactions, defensive or otherwise.
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'attackWasted')).toHaveLength(1);
    expect(eventsOf(state, 'attackWasted')[0]).toMatchObject({ targetId: 'p2-s1' });
    expect(eventsOf(state, 'attackRoll')).toHaveLength(1);
    expect(eventsOf(state, 'death')).toHaveLength(1);
    // The held weapon stays on the corpse.
    expect(defender.held.map((i) => i.uid)).toEqual(['ls']);
  });

  it('declares two different Flurry targets up front and resolves them in order', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 8,
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('dg', 'dagger')] },
      setup: (s) => {
        place(s, 'p2-s2', 7, { facing: NORTH, actedThisRound: true });
      },
    });
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          const option = pickAttack(
            prompt,
            (o) =>
              o.profile.flurry &&
              o.targets[0] === 'p2-s1' &&
              o.targets[1] === 'p2-s2',
          );
          return { kind: 'attack', optionId: option.id };
        },
      }),
      true,
    );

    const first = soldier(state, 'p2-s1');
    const second = soldier(state, 'p2-s2');
    // Both rolls are major, downgraded to minor slashing (Bleeding).
    expect(first.injuries.map((c) => c.kind)).toEqual(['bleeding']);
    expect(second.injuries.map((c) => c.kind)).toEqual(['bleeding']);
    expect(first.alive && second.alive).toBe(true);
    // Both already acted this round, so their bleeding is due next round.
    expect(first.bleedingFromRound).toBe(2);
    expect(second.bleedingFromRound).toBe(2);
    const rolls = eventsOf(state, 'attackRoll');
    expect(rolls.map((e) => [e.targetId, e.roll])).toEqual([
      ['p2-s1', 8],
      ['p2-s2', 10],
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* Dodge, Parry, and reaction eligibility                              */
/* ------------------------------------------------------------------ */

describe('Dodge and Parry', () => {
  it('Dodge at encumbrance 0 avoids even a natural 20 and consumes the reaction', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 20,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('dg', 'dagger')] },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    const dodge = eventsOf(state, 'dodge');
    expect(dodge).toHaveLength(1);
    expect(dodge[0]).toMatchObject({ roll: 1, success: true });
    expect(defender.alive).toBe(true);
    expect(defender.injuries).toEqual([]);
    expect(defender.held.map((i) => i.uid)).toEqual(['dg']);
    expect(defender.reactionAvailable).toBe(false);
    // The attacker's d20 is still rolled after the dodge roll.
    expect(eventsOf(state, 'attackRoll').map((e) => e.roll)).toEqual([20]);
    expect(eventsOf(state, 'attackRoll')[0]!.defense).toBe('dodge');
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({ severity: 0 });
    expect(state.cursor).toBe(2);
  });

  it('Dodge fails at encumbrance 1', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { stowed: [makeWeapon('sw2', 'longsword')] },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')[0]).toMatchObject({ roll: 1, success: false });
    expect(defender.reactionAvailable).toBe(false);
    // 10 is a major slash and the failed dodge does not soften it.
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
  });

  it('skips a planned Dodge at encumbrance 4 where it can never succeed', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        stowed: [makeWeapon('sw2', 'longsword')],
        injuries: [
          { uid: 'i1', kind: 'impaled' },
          { uid: 'i2', kind: 'impaled' },
          { uid: 'i3', kind: 'impaled' },
        ],
      },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'defenseUnavailable')).toHaveLength(1);
    expect(defender.reactionAvailable).toBe(true);
    expect(countInjury(defender, 'impaled')).toBe(3);
    expect(countInjury(defender, 'fleshWound')).toBe(1);
    expect(state.cursor).toBe(1);
  });

  it('Parry with a 1 HP dagger destroys it and still avoids a natural 20', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 20,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('dg', 'dagger')] },
      defenderStance: parryStance('dg'),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.injuries).toEqual([]);
    expect(defender.held).toEqual([]);
    expect(defender.reactionAvailable).toBe(false);
    expect(eventsOf(state, 'parry')[0]).toMatchObject({ item: 'dg', roll: 1, destroyed: true });
    expect(eventsOf(state, 'itemDestroyed')).toHaveLength(1);
    expect(eventsOf(state, 'death')).toHaveLength(0);
  });

  it('Parry with a shield reduces its HP by the d4', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 3,
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeTool('sh', 'shield')] },
      defenderStance: parryStance('sh'),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(defender.injuries).toEqual([]);
    expect(defender.held).toHaveLength(1);
    expect(defender.held[0]).toMatchObject({ uid: 'sh', hp: 2 });
    expect(eventsOf(state, 'parry')[0]).toMatchObject({ roll: 3, destroyed: false });
    expect(defender.reactionAvailable).toBe(false);
  });

  it('a grappled defender cannot Dodge or Parry', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        held: [makeWeapon('dg', 'dagger')],
        grapple: { kind: 'bolas', bolas: makeTool('b', 'bolas') },
      },
      defenderStance: parryStance('dg'),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(eventsOf(state, 'parry')).toHaveLength(0);
    expect(eventsOf(state, 'defenseUnavailable')).toHaveLength(1);
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
    expect(defender.held).toHaveLength(1); // the dagger could not parry
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.grapple).not.toBeNull();
  });

  it('a Concussed defender cannot use a planned Dodge', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        held: [makeWeapon('dg', 'dagger')],
        injuries: [{ uid: 'c1', kind: 'concussed' }],
      },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['concussed', 'fleshWound']);
  });

  it('a defender whose reaction is already spent cannot use a planned Dodge', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        held: [makeWeapon('dg', 'dagger')],
        reactionAvailable: false,
      },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(defender.reactionAvailable).toBe(false);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
  });

  it('a defender who cannot see the attacker cannot use a planned Dodge', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        facing: SOUTH,
        held: [makeWeapon('dg', 'dagger')],
      },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);

    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(defender.reactionAvailable).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
  });
});

/* ------------------------------------------------------------------ */
/* Ranged, thrown, and improvised attacks                              */
/* ------------------------------------------------------------------ */

describe('ranged and thrown attacks', () => {
  it('a longbow shot consumes an arrow and applies Impaled', () => {
    const seed = findSeed(
      [20],
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
    });
    let attackPromptSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          attackPromptSeen = true;
          return defaultDecision(prompt);
        },
      }),
      true,
    );

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(attackPromptSeen).toBe(false); // one legal option is auto-selected
    expect(attacker.ammo.arrow).toBe(1);
    expect(eventsOf(state, 'ammoUsed')).toHaveLength(1);
    expect(eventsOf(state, 'ammoUsed')[0]).toMatchObject({ ammo: 'arrow', remaining: 1 });
    expect(defender.alive).toBe(true);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(state.cursor).toBe(1);
  });

  it('a sling shot spends a bullet and applies Dazed', () => {
    const seed = findSeed(
      [20],
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: {
        held: [makeWeapon('sl', 'sling')],
        ammo: { arrow: 0, bullet: 1 },
      },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(attacker.ammo.bullet).toBe(0);
    expect(eventsOf(state, 'ammoUsed')[0]).toMatchObject({ ammo: 'bullet', remaining: 0 });
    expect(defender.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(state.cursor).toBe(1);
  });

  it('a Longbow cannot shoot an adjacent target; it only offers the improvised bash', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    const defender = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'inMeleeRoll')).toHaveLength(0);
    expect(eventsOf(state, 'attackRoll')[0]).toMatchObject({ attackMode: 'improvised' });
    expect(eventsOf(state, 'ammoUsed')).toHaveLength(0);
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(attacker.ammo.arrow).toBe(2);
    expect(attacker.held[0]).toMatchObject({ hp: 1 });
    expect(defender.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(state.cursor).toBe(1);
  });

  it('an adjacent enemy does not penalize a shot at a target 2 tiles away', () => {
    const seed = findSeed(
      [20],
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
      setup: (s) => {
        place(s, 'p2-s2', 11, { facing: NORTH, actedThisRound: true });
      },
    });
    runRound(state, defaultDecision, true);

    expect(eventsOf(state, 'inMeleeRoll')).toHaveLength(0);
    expect(soldier(state, 'p1-s1').ammo.arrow).toBe(1);
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(state.cursor).toBe(1);
  });

  it('a low blocking roll hits a blocker on the line instead of the target', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
      setup: (s) => {
        // Ally standing between the archer (12) and the target (14); facing
        // away from the archer so the planned Dodge is not legal.
        place(s, 'p1-s2', 13, {
          facing: SOUTH,
          actedThisRound: true,
          stance: dodgeStance(),
        });
      },
    });
    runRound(state, defaultDecision, true);

    const blocker = soldier(state, 'p1-s2');
    const target = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'blockingRoll')[0]).toMatchObject({ roll: 1, targetId: 'p1-s2' });
    expect(blocker.injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(target.injuries).toEqual([]);
    expect(eventsOf(state, 'dodge')).toHaveLength(0);
    expect(blocker.reactionAvailable).toBe(true);
    expect(soldier(state, 'p1-s1').ammo.arrow).toBe(1);
    expect(state.cursor).toBe(2);
  });

  it('a blocking roll above the blocker count hits the intended target', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 2,
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
      setup: (s) => {
        place(s, 'p1-s2', 13, { facing: SOUTH, actedThisRound: true });
      },
    });
    runRound(state, defaultDecision, true);

    expect(eventsOf(state, 'blockingRoll')[0]).toMatchObject({ roll: 2, targetId: 'p2-s1' });
    expect(soldier(state, 'p1-s2').injuries).toEqual([]);
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(state.cursor).toBe(2);
  });

  it('picks between equally-direct firing lines with the seeded RNG', () => {
    const build = (seed: number) => {
      const state = blankGame(seed);
      const attacker = place(state, 'p1-s1', 12, {
        facing: SOUTH_WEST,
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      });
      place(state, 'p1-s2', 17, { facing: SOUTH, actedThisRound: true });
      place(state, 'p1-s3', 18, { facing: SOUTH, actedThisRound: true });
      const target = place(state, 'p2-s1', 22, { facing: NORTH, actedThisRound: true });
      const variants = blockerVariants(state, attacker, target);
      expect(variants).toHaveLength(2);
      lockBoth(
        state,
        { 'p1-s1': [{ kind: 'attack' }, PASS] },
        { 'p2-s1': [PASS, PASS] },
      );
      return { state, variants };
    };

    const first = build(findSeed([2], (v) => v === 1));
    expect(eventsOf(first.state, 'blockingRoll')[0]!.blockers).toEqual(first.variants[0]);
    const second = build(findSeed([2], (v) => v === 2));
    expect(eventsOf(second.state, 'blockingRoll')[0]!.blockers).toEqual(second.variants[1]);
  });

  it('four blockers make the intended target unhittable and a roll of 4 hits the last blocker', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 4,
      (v) => v === 3,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerTile: 10,
      defenderTile: 15,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 2, bullet: 0 },
      },
      setup: (s) => {
        // Leave P1 soldiers unacted so the next activation is still a real
        // choice and the round pauses after the archer's turn.
        place(s, 'p1-s2', 11, { facing: SOUTH });
        place(s, 'p1-s3', 12, { facing: SOUTH });
        place(s, 'p1-s4', 13, { facing: SOUTH });
        place(s, 'p2-s2', 14, { facing: SOUTH, actedThisRound: true });
      },
    });
    let chosenBlockers = 0;
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          const option = pickAttack(prompt, (o) => o.targets[0] === 'p2-s1');
          chosenBlockers = option.blockerVariants[0]!.length;
          return { kind: 'attack', optionId: option.id };
        },
      }),
      true,
    );

    expect(chosenBlockers).toBe(4);
    expect(eventsOf(state, 'blockingRoll')[0]).toMatchObject({
      roll: 4,
      targetId: 'p2-s2',
    });
    expect(eventsOf(state, 'blockingRoll')[0]!.blockers).toEqual([
      'p1-s2',
      'p1-s3',
      'p1-s4',
      'p2-s2',
    ]);
    // The 4th blocker (an enemy facing away) takes the arrow.
    expect(soldier(state, 'p2-s2').injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
    expect(state.cursor).toBe(2);
  });

  it('a thrown axe that hits leaves the hand and lands on the target tile', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: { held: [makeWeapon('ax', 'axe')] },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    expect(attacker.held).toEqual([]);
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 14, item: { uid: 'ax', id: 'axe' } });
    expect(eventsOf(state, 'weaponLanded')[0]).toMatchObject({ tile: 14, item: 'ax' });
    expect(eventsOf(state, 'ammoUsed')).toHaveLength(0);
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(state.cursor).toBe(1);
  });

  it('a thrown axe that misses still lands on the target tile', () => {
    const seed = findSeed(
      [20],
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: { held: [makeWeapon('ax', 'axe')] },
    });
    runRound(state, defaultDecision, true);

    expect(eventsOf(state, 'attackMissed')[0]).toMatchObject({ roll: 1, reason: 'miss' });
    expect(soldier(state, 'p1-s1').held).toEqual([]);
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 14, item: { uid: 'ax' } });
    expect(eventsOf(state, 'weaponLanded')[0]).toMatchObject({ tile: 14 });
    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
  });

  it('a throwable weapon cannot be thrown at an adjacent target', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('ax', 'axe')] },
    });
    runRound(state, defaultDecision, true);

    const attacker = soldier(state, 'p1-s1');
    expect(attacker.held).toHaveLength(1);
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'weaponLanded')).toHaveLength(0);
    expect(eventsOf(state, 'attackRoll')[0]).toMatchObject({ attackMode: 'melee' });
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(state.cursor).toBe(1);
  });

  it('a thrown axe intercepted by a blocker lands on the blocker’s tile', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      defenderTile: 14,
      attacker: { held: [makeWeapon('ax', 'axe')] },
      setup: (s) => {
        place(s, 'p1-s2', 13, { facing: SOUTH, actedThisRound: true });
      },
    });
    runRound(state, defaultDecision, true);

    expect(eventsOf(state, 'blockingRoll')[0]).toMatchObject({ roll: 1, targetId: 'p1-s2' });
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 13, item: { uid: 'ax' } });
    expect(eventsOf(state, 'weaponLanded')[0]).toMatchObject({ tile: 13 });
    expect(soldier(state, 'p1-s2').injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
  });

  it('prompts between the Longbow improvised bash and a shot; the bash uses no arrow', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: {
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 5, bullet: 0 },
      },
      setup: (s) => {
        place(s, 'p2-s2', 14, { facing: NORTH, actedThisRound: true });
      },
    });
    let attackPromptSeen = false;
    let modes: string[] = [];
    runRound(
      state,
      policyWith({
        attack: (prompt) => {
          attackPromptSeen = true;
          modes = prompt.options.map((o) => o.profile.mode).sort();
          return defaultDecision(prompt);
        },
      }),
      true,
    );

    const attacker = soldier(state, 'p1-s1');
    expect(attackPromptSeen).toBe(true);
    expect(modes).toEqual(['improvised', 'ranged']);
    expect(attacker.held).toHaveLength(1);
    expect(attacker.held[0]).toMatchObject({ uid: 'bow', hp: 1 });
    expect(attacker.ammo.arrow).toBe(5);
    expect(eventsOf(state, 'ammoUsed')).toHaveLength(0);
    expect(eventsOf(state, 'itemDamaged')[0]).toMatchObject({
      hpBefore: 2,
      hpAfter: 1,
      destroyed: false,
    });
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(state.cursor).toBe(1);
  });

  it('a longbow at 1 HP breaks on an improvised bash but the attack still resolves', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: {
        held: [{ ...makeWeapon('bow', 'longbow'), hp: 1 }],
        ammo: { arrow: 5, bullet: 0 },
      },
    });
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.mode === 'improvised').id,
        }),
      }),
      true,
    );

    const attacker = soldier(state, 'p1-s1');
    expect(attacker.held).toEqual([]);
    expect(eventsOf(state, 'itemDestroyed')).toHaveLength(1);
    expect(eventsOf(state, 'itemDamaged')[0]).toMatchObject({ hpBefore: 1, destroyed: true });
    expect(soldier(state, 'p2-s1').injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(attacker.ammo.arrow).toBe(5);
    expect(state.cursor).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Opportunity Attacks and Pre-Emptive Strikes                         */
/* ------------------------------------------------------------------ */

describe('movement reactions', () => {
  it('an Opportunity Attack on leaving reach wounds the mover, who still completes the move', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const mover = soldier(state, 'p1-s1');
    const reactor = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'reaction')).toHaveLength(1);
    expect(eventsOf(state, 'reaction')[0]).toMatchObject({
      soldierId: 'p2-s1',
      targetId: 'p1-s1',
    });
    expect(eventsOf(state, 'reaction')[0]!.text).toContain('Opportunity Attack');
    expect(mover.alive).toBe(true);
    expect(mover.tile).toBe(13);
    expect(mover.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
    expect(reactor.reactionAvailable).toBe(false);
    expect(mover.reactionAvailable).toBe(true);
    expect(eventsOf(state, 'moveStep').map((e) => [e.from, e.tile])).toEqual([[12, 13]]);
    expect(state.cursor).toBe(1);
  });

  it('resolves a longsword reaction mode against the mover outermost armour', () => {
    const seed = findSeed(
      [20],
      (v) => v === 14,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      attacker: { armor: armorOf('chainmail') },
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: null,
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const mover = soldier(state, 'p1-s1');
    // Chainmail is vulnerable to piercing: the automatic longsword reaction
    // deals piercing and damages the chainmail, leaving a minor Impaled injury.
    expect(mover.injuries.map((c) => c.kind)).toEqual(['impaled']);
    expect(mover.armor).toEqual([{ id: 'chainmail', damage: 1 }]);
    expect(eventsOf(state, 'attackDeclared')[0]).toMatchObject({
      targetId: 'p1-s1',
      damageType: 'piercing',
    });
    expect(eventsOf(state, 'armorDamaged')).toHaveLength(1);
  });

  it('an Opportunity Attack natural 20 kills the mover at the previous tile and wins the round', () => {
    const seed = findSeed(
      [20],
      (v) => v === 20,
    );
    const state = duel({
      seed,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
    });
    runRound(state, defaultDecision);

    const mover = soldier(state, 'p1-s1');
    expect(mover.alive).toBe(false);
    expect(mover.tile).toBe(12); // the triggering step never completed
    expect(eventsOf(state, 'moveStep')).toHaveLength(0);
    expect(eventsOf(state, 'facingSet')).toHaveLength(0);
    expect(eventsOf(state, 'death')[0]).toMatchObject({ soldierId: 'p1-s1', cause: 'attack' });
    expect(state.winner).toBe(1);
    expect(state.phase).toBe('finished');
  });

  it('a mover who sees the reactor can Dodge the Opportunity Attack', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v === 1,
      (v) => v === 20,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      attacker: {
        facing: NORTH,
        held: [makeWeapon('dg', 'dagger')],
        stance: dodgeStance(),
      },
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const mover = soldier(state, 'p1-s1');
    const reactor = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'dodge')[0]).toMatchObject({ roll: 1, success: true });
    expect(eventsOf(state, 'attackRoll')[0]).toMatchObject({ roll: 20, defense: 'dodge' });
    expect(mover.alive).toBe(true);
    expect(mover.tile).toBe(13);
    expect(mover.injuries).toEqual([]);
    expect(mover.held.map((i) => i.uid)).toEqual(['dg']);
    // Both soldiers spent their one reaction this round.
    expect(mover.reactionAvailable).toBe(false);
    expect(reactor.reactionAvailable).toBe(false);
    expect(state.cursor).toBe(2);
  });

  it('two eligible reactors act in fixed order and each reacts once', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 1,
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
      setup: (s) => {
        // At 8 with a spear (reach 2) and facing NORTH: 12 is 2 away, 13 is 1.
        place(s, 'p2-s2', 8, {
          facing: NORTH,
          held: [makeWeapon('sp', 'spear')],
          actedThisRound: true,
          stance: reactionAttack({
            weaponUid: 'sp',
            mode: 'melee',
            damageType: 'piercing',
          }),
        });
      },
    });
    runRound(state, defaultDecision, true);

    expect(eventsOf(state, 'reaction').map((e) => e.soldierId)).toEqual(['p2-s1', 'p2-s2']);
    expect(eventsOf(state, 'attackRoll').map((e) => e.roll)).toEqual([1, 1]);
    expect(soldier(state, 'p2-s1').reactionAvailable).toBe(false);
    expect(soldier(state, 'p2-s2').reactionAvailable).toBe(false);
    const mover = soldier(state, 'p1-s1');
    expect(mover.alive).toBe(true);
    expect(mover.tile).toBe(13);
    expect(mover.injuries).toEqual([]);
    expect(state.cursor).toBe(2);
  });

  it('a Longbow makes an Opportunity Attack through its improvised profile and costs 1 HP', () => {
    const seed = findSeed(
      [20],
      (v) => v === 2,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('bow', 'longbow')],
        ammo: { arrow: 3, bullet: 0 },
        stance: reactionAttack({
          weaponUid: 'bow',
          mode: 'improvised',
          damageType: 'bludgeoning',
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const reactor = soldier(state, 'p2-s1');
    const mover = soldier(state, 'p1-s1');
    expect(eventsOf(state, 'reaction')[0]!.text).toContain('improvised bash');
    expect(reactor.held).toHaveLength(1);
    expect(reactor.held[0]).toMatchObject({ uid: 'bow', hp: 1 });
    expect(reactor.ammo.arrow).toBe(3); // no arrow is used in melee
    expect(eventsOf(state, 'ammoUsed')).toHaveLength(0);
    expect(mover.alive).toBe(true);
    expect(mover.injuries.map((c) => c.kind)).toEqual(['dazed']);
    expect(mover.tile).toBe(13);
    expect(reactor.reactionAvailable).toBe(false);
    expect(state.cursor).toBe(1);
  });

  it('a Dagger reaction can Flurry the mover twice, downgrading each injury', () => {
    const seed = findSeed(
      [20, 20],
      (v) => v === 8,
      (v) => v === 8,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 13 }, PASS],
      defenderTile: 11,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('dg', 'dagger')],
        stance: reactionAttack({
          weaponUid: 'dg',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const mover = soldier(state, 'p1-s1');
    const reactor = soldier(state, 'p2-s1');
    expect(eventsOf(state, 'reaction')).toHaveLength(1);
    const rolls = eventsOf(state, 'attackRoll');
    expect(rolls.map((e) => e.roll)).toEqual([8, 8]);
    expect(rolls.every((e) => e.isFlurryAttack === true && e.targetId === 'p1-s1')).toBe(true);
    expect(mover.alive).toBe(true);
    expect(countInjury(mover, 'bleeding')).toBe(2);
    // The mover is mid-activation, so its bleeding starts next round.
    expect(mover.bleedingFromRound).toBe(2);
    expect(eventsOf(state, 'bleedingStarted')).toHaveLength(1);
    expect(eventsOf(state, 'bleedingTick')).toHaveLength(0);
    expect(mover.tile).toBe(13);
    expect(reactor.reactionAvailable).toBe(false);
    expect(state.cursor).toBe(2);
  });

  it('a longer weapon triggers a Pre-Emptive Strike when the mover enters its reach', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'move', tile: 11 }, PASS],
      defenderTile: 10,
      defender: {
        facing: SOUTH,
        held: [makeWeapon('sw', 'longsword')],
        stance: reactionAttack({
          weaponUid: 'sw',
          mode: 'melee',
          damageType: 'slashing',
        }),
      },
    });
    runRound(state, defaultDecision, true);

    const mover = soldier(state, 'p1-s1');
    expect(eventsOf(state, 'reaction')).toHaveLength(1);
    expect(eventsOf(state, 'reaction')[0]!.text).toContain('Pre-Emptive Strike');
    expect(mover.alive).toBe(true);
    expect(mover.tile).toBe(11);
    expect(mover.injuries.map((c) => c.kind)).toEqual(['fleshWound']);
    expect(eventsOf(state, 'moveStep').map((e) => [e.from, e.tile])).toEqual([[12, 11]]);
    expect(state.cursor).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Grapples and bolas                                                  */
/* ------------------------------------------------------------------ */

describe('grapples and bolas', () => {
  it('melee grapple auto-selects the only adjacent visible enemy', () => {
    const state = duel({
      attackerOrders: [{ kind: 'grapple' }, PASS],
    });
    let grapplePromptSeen = false;
    runRound(
      state,
      policyWith({
        grapple: (prompt) => {
          grapplePromptSeen = true;
          return defaultDecision(prompt);
        },
      }),
    );

    const grappler = soldier(state, 'p1-s1');
    const target = soldier(state, 'p2-s1');
    expect(grapplePromptSeen).toBe(false);
    expect(target.grapple).toEqual({ kind: 'melee', grapplerId: grappler.id });
    const grappled = eventsOf(state, 'grappled');
    expect(grappled).toHaveLength(1);
    expect(grappled[0]).toMatchObject({ soldierId: 'p1-s1', targetId: 'p2-s1', mode: 'melee' });
    expect(state.cursor).toBe(0);
    expect(state.round).toBe(2);
    expect(state.phase).toBe('planning');
  });

  it('a grappled soldier’s Move is a no-op with no facing change', () => {
    const state = blankGame(1);
    const victim = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      grapple: { kind: 'melee', grapplerId: 'p2-s1' },
    });
    place(state, 'p2-s1', 11, { facing: SOUTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'move', tile: 13, facing: NORTH }, { kind: 'attack' }],
    });
    runRound(state, defaultDecision, true);

    expect(victim.tile).toBe(12);
    expect(victim.facing).toBe(SOUTH);
    expect(eventsOf(state, 'moveNoOp')).toHaveLength(1);
    expect(eventsOf(state, 'moveStep')).toHaveLength(0);
    expect(eventsOf(state, 'facingSet')).toHaveLength(0);
    // The no-op does not end or clean up the grapple.
    expect(victim.grapple).toEqual({ kind: 'melee', grapplerId: 'p2-s1' });
  });

  it('a melee grapple ends at the start of the grappler’s next activation', () => {
    const state = blankGame(1);
    place(state, 'p1-s1', 12, { facing: SOUTH });
    const victim = place(state, 'p2-s1', 13, {
      facing: NORTH,
      actedThisRound: true,
      grapple: { kind: 'melee', grapplerId: 'p1-s1' },
    });
    lockBoth(state, { 'p1-s1': [PASS, PASS] });
    runRound(state, defaultDecision, true);

    expect(victim.grapple).toBeNull();
    const ended = eventsOf(state, 'grappleEnded');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ targetId: 'p2-s1', soldierId: 'p1-s1' });
    expect(state.round).toBe(2);
  });

  it('a grappler who moves out of reach releases the victim', () => {
    const state = blankGame(1);
    const grappler = place(state, 'p1-s1', 12, { facing: SOUTH });
    const victim = place(state, 'p2-s1', 13, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'grapple' }, { kind: 'move', tile: 11 }],
    });
    runRound(state, defaultDecision, true);

    expect(grappler.tile).toBe(11);
    expect(victim.grapple).toBeNull();
    expect(eventsOf(state, 'grappled')).toHaveLength(1);
    const ended = eventsOf(state, 'grappleEnded');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ targetId: 'p2-s1', soldierId: 'p1-s1' });
    expect(eventsOf(state, 'moveStep').map((e) => [e.from, e.tile])).toEqual([[12, 11]]);
    expect(state.round).toBe(2);
  });

  it('throwing bolas grapples the target and removes the bolas from the hand', () => {
    const state = duel({
      attackerOrders: [{ kind: 'grapple' }, PASS],
      defenderTile: 14,
      attacker: { held: [makeTool('b', 'bolas')] },
    });
    runRound(state, defaultDecision);

    const thrower = soldier(state, 'p1-s1');
    const target = soldier(state, 'p2-s1');
    expect(thrower.held).toEqual([]);
    expect(target.grapple).toMatchObject({
      kind: 'bolas',
      bolas: { uid: 'b', id: 'bolas' },
    });
    expect(state.groundItems).toEqual([]);
    const grappled = eventsOf(state, 'grappled');
    expect(grappled).toHaveLength(1);
    expect(grappled[0]).toMatchObject({ soldierId: 'p1-s1', targetId: 'p2-s1', mode: 'bolas' });
    expect(state.cursor).toBe(0);
    expect(state.round).toBe(2);
    expect(state.phase).toBe('planning');
  });

  it('throwing bolas works while the other hand holds a shield', () => {
    const state = duel({
      attackerOrders: [{ kind: 'grapple' }, PASS],
      defenderTile: 14,
      attacker: { held: [makeTool('b', 'bolas'), makeTool('sh', 'shield')] },
    });
    runRound(state, defaultDecision);

    const thrower = soldier(state, 'p1-s1');
    const target = soldier(state, 'p2-s1');
    expect(thrower.held).toEqual([{ kind: 'tool', id: 'shield', uid: 'sh', hp: 5 }]);
    expect(target.grapple).toMatchObject({
      kind: 'bolas',
      bolas: { uid: 'b', id: 'bolas' },
    });
  });

  it('bolas cannot target an adjacent enemy', () => {
    const state = duel({
      attackerOrders: [{ kind: 'grapple' }, PASS],
      // One arm leaves no free hand for a melee grapple, so the adjacent bolas
      // target is the only remaining question and it is illegal (D59).
      attacker: { held: [makeTool('b', 'bolas')], armsLost: 1 },
    });
    runRound(state, defaultDecision, true);

    const thrower = soldier(state, 'p1-s1');
    expect(thrower.held).toHaveLength(1);
    expect(soldier(state, 'p2-s1').grapple).toBeNull();
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'orderWasted')[0]).toMatchObject({
      soldierId: 'p1-s1',
      text: expect.stringContaining('no legal grapple'),
    });
    expect(eventsOf(state, 'grappled')).toHaveLength(0);
    expect(state.cursor).toBe(0);
  });

  it('an adjacent enemy does not stop a bolas throw at a target 2 tiles away', () => {
    const state = duel({
      holdOpen: true,
      attackerOrders: [{ kind: 'grapple' }, PASS],
      defenderTile: 14,
      attacker: { held: [makeTool('b', 'bolas')] },
      setup: (s) => {
        place(s, 'p2-s2', 11, { facing: NORTH, actedThisRound: true });
      },
    });
    runRound(state, defaultDecision, true);

    const thrower = soldier(state, 'p1-s1');
    expect(thrower.held).toEqual([]);
    expect(soldier(state, 'p2-s1').grapple).toMatchObject({
      kind: 'bolas',
      bolas: { uid: 'b', id: 'bolas' },
    });
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'inMeleeRoll')).toHaveLength(0);
    expect(eventsOf(state, 'grappled')).toHaveLength(1);
    expect(state.cursor).toBe(0);
  });

  it('bolas blocked by an adjacent ally drop harmlessly instead of grappling them', () => {
    const seed = findSeed(
      [4],
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'grapple' }, PASS],
      defenderTile: 14,
      attacker: { held: [makeTool('b', 'bolas')] },
      setup: (s) => {
        place(s, 'p1-s2', 13, { facing: SOUTH, actedThisRound: true });
      },
    });
    runRound(state, defaultDecision, true);

    const thrower = soldier(state, 'p1-s1');
    const ally = soldier(state, 'p1-s2');
    expect(thrower.held).toEqual([]);
    expect(ally.grapple).toBeNull();
    expect(soldier(state, 'p2-s1').grapple).toBeNull();
    expect(eventsOf(state, 'grappled')).toHaveLength(0);
    expect(eventsOf(state, 'bolasDropped')).toHaveLength(1);
    expect(state.groundItems).toContainEqual({ tile: 13, item: expect.objectContaining({ uid: 'b' }) });
    expect(state.cursor).toBe(1);
  });

  it('bolas fall harmlessly on a blocker who is already grappled', () => {
    const seed = findSeed(
      [4],
      (v) => v === 1,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attackerOrders: [{ kind: 'grapple' }, PASS],
      defenderTile: 14,
      attacker: { held: [makeTool('b', 'bolas')] },
      setup: (s) => {
        place(s, 'p1-s2', 13, {
          facing: SOUTH,
          actedThisRound: true,
          grapple: { kind: 'melee', grapplerId: 'p2-s1' },
        });
      },
    });
    runRound(state, defaultDecision, true);

    const ally = soldier(state, 'p1-s2');
    expect(ally.grapple).toEqual({ kind: 'melee', grapplerId: 'p2-s1' });
    expect(soldier(state, 'p2-s1').grapple).toBeNull();
    expect(soldier(state, 'p1-s1').held).toEqual([]);
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 13, item: { uid: 'b' } });
    expect(eventsOf(state, 'bolasDropped')).toHaveLength(1);
    expect(eventsOf(state, 'bolasDropped')[0]).toMatchObject({ tile: 13, targetId: 'p1-s2' });
    expect(eventsOf(state, 'grappled')).toHaveLength(0);
    expect(state.cursor).toBe(1);
  });

  it('Break Free ends a bolas grapple and drops the bolas on the tile', () => {
    const state = blankGame(1);
    const entangled = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      grapple: { kind: 'bolas', bolas: makeTool('b', 'bolas') },
    });
    place(state, 'p2-s1', 14, { facing: NORTH, actedThisRound: true });
    lockBoth(state, { 'p1-s1': [{ kind: 'breakFree' }, PASS] });
    runRound(state, defaultDecision, true);

    expect(entangled.grapple).toBeNull();
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 12, item: { uid: 'b', id: 'bolas' } });
    const broke = eventsOf(state, 'brokeFree');
    expect(broke).toHaveLength(1);
    expect(broke[0]).toMatchObject({ soldierId: 'p1-s1', tile: 12 });
    expect(state.round).toBe(2);
    expect(state.phase).toBe('planning');
  });

  it('Break Free first lets the second Move order move the freed soldier', () => {
    const state = blankGame(1);
    const entangled = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      grapple: { kind: 'bolas', bolas: makeTool('b', 'bolas') },
    });
    place(state, 'p2-s1', 14, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'breakFree' }, { kind: 'move', tile: 11, path: [11], facing: NORTH }],
    });
    runRound(state, defaultDecision, true);

    expect(entangled.grapple).toBeNull();
    expect(entangled.tile).toBe(11);
    expect(entangled.facing).toBe(NORTH);
    expect(eventsOf(state, 'brokeFree')).toHaveLength(1);
    expect(eventsOf(state, 'moveStep').map((e) => [e.from, e.tile])).toEqual([[12, 11]]);
    expect(state.round).toBe(2);
  });

  it('Break Free is wasted when the soldier is not grappled', () => {
    const state = blankGame(1);
    place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 14, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'breakFree' }, { kind: 'breakFree' }],
    });
    runRound(state, defaultDecision, true);

    const wasted = eventsOf(state, 'orderWasted');
    expect(wasted).toHaveLength(2);
    expect(wasted.every((e) => e.soldierId === 'p1-s1')).toBe(true);
    expect(eventsOf(state, 'brokeFree')).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Loot                                                                */
/* ------------------------------------------------------------------ */

describe('Loot', () => {
  it('offers every carried item of an adjacent corpse plus its ammunition, but never its armour', () => {
    const state = duel({
      attackerOrders: [{ kind: 'loot' }, PASS],
      setup: (s) => {
        place(s, 'p2-s1', 13, {
          alive: false,
          facing: NORTH,
          held: [makeWeapon('ls', 'longsword')],
          stowed: [makeWeapon('ax', 'axe')],
          armor: armorOf('gambeson'),
          ammo: { arrow: 5, bullet: 0 },
        });
      },
    });
    let lootPrompt: LootPrompt | null = null;
    runRound(
      state,
      policyWith({
        loot: (prompt) => {
          lootPrompt = prompt;
          const option = prompt.options.find(
            (o) =>
              o.source.kind === 'corpseItem' &&
              o.source.itemUid === 'ls' &&
              o.place === 'draw',
          );
          if (!option) throw new Error('missing draw option for longsword');
          return { kind: 'loot', optionId: option.id };
        },
      }),
    );

    expect(lootPrompt!.options).toHaveLength(5);
    expect(lootPrompt!.options.map((o) => [o.source.kind, o.place])).toEqual([
      ['corpseItem', 'stow'],
      ['corpseItem', 'draw'],
      ['corpseItem', 'stow'],
      ['corpseItem', 'draw'],
      ['corpseAmmo', 'ammo'],
    ]);
    expect(lootPrompt!.options.some((o) => o.label.toLowerCase().includes('gambeson'))).toBe(
      false,
    );

    const looter = soldier(state, 'p1-s1');
    const corpse = soldier(state, 'p2-s1');
    expect(looter.held.map((i) => i.uid)).toEqual(['ls']);
    expect(looter.stowed).toEqual([]);
    expect(looter.ammo.arrow).toBe(0);
    expect(corpse.held).toEqual([]);
    expect(corpse.stowed.map((i) => i.uid)).toEqual(['ax']);
    expect(corpse.ammo.arrow).toBe(5);
    // Worn armour is not lootable and stays on the corpse.
    expect(corpse.armor).toEqual(armorOf('gambeson'));
    const looted = eventsOf(state, 'looted');
    expect(looted).toHaveLength(1);
    expect(looted[0]).toMatchObject({
      soldierId: 'p1-s1',
      item: 'ls',
      placed: 'draw',
    });
  });

  it('only offers stowing when both hands are full, and a second Loot takes the ammunition', () => {
    const state = duel({
      attacker: {
        held: [makeWeapon('ls', 'longsword'), makeTool('sh', 'shield')],
      },
      attackerOrders: [{ kind: 'loot' }, { kind: 'loot' }],
      setup: (s) => {
        place(s, 'p2-s1', 13, {
          alive: false,
          facing: NORTH,
          held: [makeWeapon('dg', 'dagger')],
          ammo: { arrow: 3, bullet: 0 },
        });
      },
    });
    const lootPrompts: LootPrompt[] = [];
    runRound(
      state,
      policyWith({
        loot: (prompt) => {
          lootPrompts.push(prompt);
          return { kind: 'loot', optionId: prompt.options[0]!.id };
        },
      }),
    );

    // First Loot: dagger (stow only) or arrows. Second Loot has a single
    // option (the remaining arrows) and is auto-selected.
    expect(lootPrompts).toHaveLength(1);
    expect(
      lootPrompts[0]!.options.map((o) => [o.source.kind, o.place]),
    ).toEqual([
      ['corpseItem', 'stow'],
      ['corpseAmmo', 'ammo'],
    ]);

    const looter = soldier(state, 'p1-s1');
    const corpse = soldier(state, 'p2-s1');
    expect(looter.held.map((i) => i.uid)).toEqual(['ls', 'sh']);
    expect(looter.stowed.map((i) => i.uid)).toEqual(['dg']);
    expect(looter.ammo.arrow).toBe(3);
    expect(corpse.held).toEqual([]);
    expect(corpse.ammo.arrow).toBe(0);
    const looted = eventsOf(state, 'looted');
    expect(looted).toHaveLength(2);
    expect(looted[0]).toMatchObject({ item: 'dg', placed: 'stow' });
    expect(looted[1]).toMatchObject({ ammo: 'arrow', amount: 3 });
  });

  it('loots loose equipment from the ground, drawing it into a free hand', () => {
    const state = duel({
      attackerOrders: [{ kind: 'loot' }, PASS],
      setup: (s) => {
        place(s, 'p2-s1', 13, { alive: false, facing: NORTH });
        s.groundItems.push({ tile: 13, item: makeWeapon('g', 'longsword') });
      },
    });
    let lootPrompt: LootPrompt | null = null;
    runRound(
      state,
      policyWith({
        loot: (prompt) => {
          lootPrompt = prompt;
          const option = prompt.options.find(
            (o) => o.source.kind === 'groundItem' && o.place === 'draw',
          );
          if (!option) throw new Error('missing draw option for ground item');
          return { kind: 'loot', optionId: option.id };
        },
      }),
    );

    expect(lootPrompt!.options).toHaveLength(2);
    expect(lootPrompt!.options.map((o) => o.source.kind)).toEqual([
      'groundItem',
      'groundItem',
    ]);
    const looter = soldier(state, 'p1-s1');
    expect(looter.held.map((i) => i.uid)).toEqual(['g']);
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'looted')[0]).toMatchObject({
      soldierId: 'p1-s1',
      item: 'g',
      placed: 'draw',
    });
  });

  it('loots loose equipment on the looter own tile without a vision check', () => {
    const state = duel({
      attackerOrders: [{ kind: 'loot' }, PASS],
      attacker: { facing: NORTH, blindness: { left: true, right: true } },
      setup: (s) => {
        s.groundItems.push({ tile: 12, item: makeWeapon('g', 'longsword') });
      },
    });
    let lootPrompt: LootPrompt | null = null;
    runRound(
      state,
      policyWith({
        loot: (prompt) => {
          lootPrompt = prompt;
          const option = prompt.options.find(
            (o) => o.source.kind === 'groundItem' && o.place === 'draw',
          );
          if (!option) throw new Error('missing draw option for own-tile ground item');
          return { kind: 'loot', optionId: option.id };
        },
      }),
    );

    expect(lootPrompt!.options.every((o) => o.targetTile === 12)).toBe(true);
    const looter = soldier(state, 'p1-s1');
    expect(looter.held.map((i) => i.uid)).toEqual(['g']);
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'looted')[0]).toMatchObject({
      soldierId: 'p1-s1',
      item: 'g',
      placed: 'draw',
    });
  });
});

/* ------------------------------------------------------------------ */
/* Give and Switch Equipment                                           */
/* ------------------------------------------------------------------ */

describe('Give', () => {
  /** Giver at 12 facing SOUTH with an adjacent, already-acted ally at 13. */
  function giveSetup(patch: SoldierPatch): GameState {
    const state = blankGame(1);
    place(state, 'p1-s1', 12, { facing: SOUTH, ...patch });
    place(state, 'p1-s2', 13, { facing: SOUTH, actedThisRound: true });
    place(state, 'p2-s1', 21, { facing: NORTH, actedThisRound: true });
    return state;
  }

  it('auto-selects the only item and lets the receiver choose to draw it', () => {
    const state = giveSetup({ held: [makeWeapon('d1', 'dagger')] });
    lockBoth(state, { 'p1-s1': [{ kind: 'give' }, PASS] });
    let giveSeen = false;
    let receivePrompt: ReceiveGivePrompt | null = null;
    runRound(
      state,
      policyWith({
        give: () => {
          giveSeen = true;
          return { kind: 'give', optionId: 'unused' };
        },
        receiveGive: (prompt) => {
          receivePrompt = prompt;
          return { kind: 'receiveGive', choice: 'draw' };
        },
      }),
    );

    expect(giveSeen).toBe(false);
    expect(receivePrompt!.options).toEqual(['stow', 'draw']);
    expect(receivePrompt!.itemName).toBe('Dagger');
    expect(receivePrompt!.giverId).toBe('p1-s1');
    expect(receivePrompt!.receiverId).toBe('p1-s2');
    expect(receivePrompt!.chooser).toBe(0);

    const giver = soldier(state, 'p1-s1');
    const receiver = soldier(state, 'p1-s2');
    expect(giver.held).toEqual([]);
    expect(receiver.held.map((i) => i.uid)).toEqual(['d1']);
    expect(receiver.stowed).toEqual([]);
    expect(eventsOf(state, 'gave')[0]).toMatchObject({
      soldierId: 'p1-s1',
      targetId: 'p1-s2',
      item: 'd1',
      placed: 'draw',
    });
    expect(state.round).toBe(2);
  });

  it('auto-stows the item with no receive prompt when the receiver has no free hands', () => {
    const state = giveSetup({ held: [makeWeapon('d1', 'dagger')] });
    soldier(state, 'p1-s2').held.push(makeWeapon('ls', 'longsword'), makeTool('sh', 'shield'));
    lockBoth(state, { 'p1-s1': [{ kind: 'give' }, PASS] });
    let receiveSeen = false;
    runRound(
      state,
      policyWith({
        receiveGive: () => {
          receiveSeen = true;
          return { kind: 'receiveGive', choice: 'stow' };
        },
      }),
    );

    expect(receiveSeen).toBe(false);
    const receiver = soldier(state, 'p1-s2');
    expect(receiver.held.map((i) => i.uid)).toEqual(['ls', 'sh']);
    expect(receiver.stowed.map((i) => i.uid)).toEqual(['d1']);
    expect(eventsOf(state, 'gave')[0]).toMatchObject({
      targetId: 'p1-s2',
      item: 'd1',
      placed: 'stow',
    });
  });

  it('offers every whole amount of each ammunition type and transfers the chosen amount', () => {
    const state = giveSetup({ ammo: { arrow: 5, bullet: 0 } });
    lockBoth(state, { 'p1-s1': [{ kind: 'give' }, PASS] });
    let givePrompt: GivePrompt | null = null;
    runRound(
      state,
      policyWith({
        give: (prompt) => {
          givePrompt = prompt;
          const option = prompt.options.find((o) => o.ammo?.type === 'arrow');
          if (!option) throw new Error('missing arrow quantity option');
          return { kind: 'give', optionId: option.id, amount: 3 };
        },
      }),
    );

    expect(givePrompt!.options).toHaveLength(1);
    expect(givePrompt!.options[0]!.ammo).toEqual({ type: 'arrow', max: 5 });
    const giver = soldier(state, 'p1-s1');
    const receiver = soldier(state, 'p1-s2');
    expect(giver.ammo.arrow).toBe(2);
    expect(receiver.ammo.arrow).toBe(3);
    expect(eventsOf(state, 'gave')[0]).toMatchObject({
      soldierId: 'p1-s1',
      targetId: 'p1-s2',
      ammo: 'arrow',
      amount: 3,
    });
  });

  it('rejects an ammunition amount outside 1..max', () => {
    const state = giveSetup({ ammo: { arrow: 5, bullet: 0 } });
    lockBoth(state, { 'p1-s1': [{ kind: 'give' }, PASS] });
    const prompt = state.pending;
    if (!prompt || prompt.kind !== 'give') throw new Error('expected give prompt');
    const option = prompt.options[0]!;
    expect(() => decide(state, { kind: 'give', optionId: option.id, amount: 0 })).toThrow(
      /Illegal give amount/,
    );
    expect(() => decide(state, { kind: 'give', optionId: option.id, amount: 6 })).toThrow(
      /Illegal give amount/,
    );
    expect(state.pending).toBe(prompt);
    expect(soldier(state, 'p1-s1').ammo.arrow).toBe(5);
  });
});

describe('Switch Equipment', () => {
  it('stows one held item and draws one stowed item', () => {
    const state = blankGame(1);
    place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeWeapon('ls', 'longsword')],
      stowed: [makeTool('sh', 'shield')],
    });
    place(state, 'p2-s1', 21, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'switch', stow: 'ls', draw: 'sh' }, PASS],
    });
    runRound(state);

    const soldierP1 = soldier(state, 'p1-s1');
    expect(soldierP1.held.map((i) => i.uid)).toEqual(['sh']);
    expect(soldierP1.stowed.map((i) => i.uid)).toEqual(['ls']);
    const events = eventsOf(state, 'switchEquipment');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ soldierId: 'p1-s1', stowed: 'ls', drawn: 'sh' });
    expect(state.round).toBe(2);
  });

  it('fails to draw into full hands and emits switchFailed', () => {
    const state = blankGame(1);
    place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeWeapon('ls', 'longsword'), makeTool('sh', 'shield')],
      stowed: [makeWeapon('dg', 'dagger')],
    });
    place(state, 'p2-s1', 21, { facing: NORTH, actedThisRound: true });
    lockBoth(state, {
      'p1-s1': [{ kind: 'switch', draw: 'dg' }, PASS],
    });
    runRound(state);

    const soldierP1 = soldier(state, 'p1-s1');
    expect(soldierP1.held.map((i) => i.uid)).toEqual(['ls', 'sh']);
    expect(soldierP1.stowed.map((i) => i.uid)).toEqual(['dg']);
    expect(eventsOf(state, 'switchFailed')).toHaveLength(1);
    expect(eventsOf(state, 'switchEquipment')).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Severed Arm                                                         */
/* ------------------------------------------------------------------ */

describe('Severed Arm', () => {
  const critSeed = () =>
    findSeed(
      [20],
      (v) => v === 15,
    );

  it('lets the victim choose which held one-handed item drops onto their tile', () => {
    const state = duel({
      seed: critSeed(),
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        held: [makeWeapon('ls', 'longsword'), makeWeapon('dd', 'dagger')],
      },
    });
    let severedPrompt: SeveredArmPrompt | null = null;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.damageType === 'slashing').id,
        }),
        severedArm: (prompt) => {
          severedPrompt = prompt;
          const option = prompt.options.find((o) => o.dropUid === 'dd');
          if (!option) throw new Error('missing option to drop the dagger');
          return { kind: 'severedArm', optionId: option.id };
        },
      }),
    );

    // Dual-wield: the dagger fills the left hand, the longsword the right.
    expect(severedPrompt!.options.map((o) => o.side)).toEqual(['left', 'right']);
    expect(severedPrompt!.options.map((o) => o.dropUid)).toEqual(['dd', 'ls']);
    expect(severedPrompt!.options.map((o) => o.label)).toEqual([
      'Lose the left arm holding Dagger (it drops)',
      'Lose the right arm holding Longsword (it drops)',
    ]);
    const defender = soldier(state, 'p2-s1');
    expect(defender.alive).toBe(true);
    expect(defender.armsLost).toBe(1);
    expect(defender.lostArm).toBe('left');
    expect(defender.held.map((i) => i.uid)).toEqual(['ls']);
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({ tile: 13, item: { uid: 'dd', id: 'dagger' } });
    expect(eventsOf(state, 'itemDropped')[0]).toMatchObject({
      soldierId: 'p2-s1',
      item: 'dd',
      tile: 13,
    });
    expect(eventsOf(state, 'severedArm')[0]).toMatchObject({
      soldierId: 'p2-s1',
      armsLost: 1,
      side: 'left',
      dropUid: 'dd',
    });
    expect(state.round).toBe(2);
    expect(state.phase).toBe('planning');
  });

  it('may sacrifice an empty arm to keep a single held one-handed weapon', () => {
    const state = duel({
      seed: critSeed(),
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('ls', 'longsword')] },
    });
    let severedPrompt: SeveredArmPrompt | null = null;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.damageType === 'slashing').id,
        }),
        severedArm: (prompt) => {
          severedPrompt = prompt;
          const option = prompt.options.find((o) => o.dropUid === null);
          if (!option) throw new Error('missing empty-arm option');
          return { kind: 'severedArm', optionId: option.id };
        },
      }),
    );

    expect(severedPrompt!.options.map((o) => o.side)).toEqual(['left', 'right']);
    expect(severedPrompt!.options.map((o) => o.dropUid)).toEqual([null, 'ls']);
    const defender = soldier(state, 'p2-s1');
    expect(defender.armsLost).toBe(1);
    expect(defender.lostArm).toBe('left');
    expect(defender.held.map((i) => i.uid)).toEqual(['ls']);
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'itemDropped')).toHaveLength(0);
    expect(eventsOf(state, 'severedArm')[0]).toMatchObject({
      soldierId: 'p2-s1',
      armsLost: 1,
      side: 'left',
      dropUid: null,
    });
  });

  it('gives both arms as choices when a two-handed weapon drops either way', () => {
    const state = duel({
      seed: critSeed(),
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('bow', 'longbow')] },
    });
    let severedPrompt: SeveredArmPrompt | null = null;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.damageType === 'slashing').id,
        }),
        severedArm: (prompt) => {
          severedPrompt = prompt;
          return defaultDecision(prompt);
        },
      }),
    );

    expect(severedPrompt).not.toBeNull();
    expect(severedPrompt!.options.map((o) => o.side)).toEqual(['left', 'right']);
    expect(severedPrompt!.options.map((o) => o.dropUid)).toEqual(['bow', 'bow']);
    const defender = soldier(state, 'p2-s1');
    expect(defender.armsLost).toBe(1);
    expect(defender.lostArm).toBe('left');
    expect(defender.held).toEqual([]);
    expect(state.groundItems).toHaveLength(1);
    expect(state.groundItems[0]).toMatchObject({
      tile: 13,
      item: { uid: 'bow', id: 'longbow' },
    });
    expect(eventsOf(state, 'severedArm')[0]).toMatchObject({
      side: 'left',
      dropUid: 'bow',
    });
    expect(eventsOf(state, 'itemDropped')[0]).toMatchObject({ item: 'bow', tile: 13 });
  });

  it('may lose the arm maintaining a melee grapple, releasing the victim', () => {
    const state = duel({
      seed: critSeed(),
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('dd', 'dagger')] },
      setup: (s) => {
        place(s, 'p1-s2', 14, { facing: NORTH, actedThisRound: true });
        soldier(s, 'p1-s2').grapple = { kind: 'melee', grapplerId: 'p2-s1' };
      },
    });
    let severedPrompt: SeveredArmPrompt | null = null;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.damageType === 'slashing').id,
        }),
        severedArm: (prompt) => {
          severedPrompt = prompt;
          const option = prompt.options.find(
            (o) => o.releaseGrappleVictimId === 'p1-s2',
          );
          if (!option) throw new Error('missing grapple-release option');
          return { kind: 'severedArm', optionId: option.id };
        },
      }),
    );

    // Dagger defaults to the right arm; the left arm maintains the grapple.
    expect(severedPrompt!.options.map((o) => o.side)).toEqual(['left', 'right']);
    expect(severedPrompt!.options.map((o) => o.releaseGrappleVictimId)).toEqual([
      'p1-s2',
      undefined,
    ]);
    const defender = soldier(state, 'p2-s1');
    const held = soldier(state, 'p1-s2');
    expect(defender.armsLost).toBe(1);
    expect(defender.lostArm).toBe('left');
    expect(defender.held.map((i) => i.uid)).toEqual(['dd']);
    expect(held.grapple).toBeNull();
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'severedArm')[0]).toMatchObject({ side: 'left', dropUid: null });
    const ended = eventsOf(state, 'grappleEnded');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ targetId: 'p1-s2', soldierId: 'p2-s1' });
  });

  it('does not apply the arm loss when the injury itself kills the victim', () => {
    const state = duel({
      seed: critSeed(),
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: {
        held: [makeWeapon('ls', 'longsword')],
        injuries: [{ uid: 'prior', kind: 'concussed' }],
      },
    });
    let severedSeen = false;
    runRound(
      state,
      policyWith({
        attack: (prompt) => ({
          kind: 'attack',
          optionId: pickAttack(prompt, (o) => o.profile.damageType === 'slashing').id,
        }),
        severedArm: (prompt) => {
          severedSeen = true;
          return defaultDecision(prompt);
        },
      }),
    );

    const defender = soldier(state, 'p2-s1');
    expect(severedSeen).toBe(false);
    expect(defender.alive).toBe(false);
    expect(defender.injuries.map((c) => c.kind)).toEqual(['concussed', 'severedArm']);
    expect(defender.armsLost).toBe(0);
    // Gear stays on the corpse rather than dropping.
    expect(defender.held.map((i) => i.uid)).toEqual(['ls']);
    expect(state.groundItems).toEqual([]);
    expect(eventsOf(state, 'severedArm')).toHaveLength(0);
    expect(eventsOf(state, 'death')).toHaveLength(1);
    expect(state.winner).toBe(0);
    expect(state.phase).toBe('finished');
  });

  it('emits attackDeclared before resolution without prompting, and records resolution semantics', () => {
    const seed = findSeed(
      [20],
      (v) => v === 5,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('fullPlate') },
    });
    runRound(state, defaultDecision, true);

    const declared = eventsOf(state, 'attackDeclared');
    expect(declared[0]).toMatchObject({
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      intendedTargetId: 'p2-s1',
      attackMode: 'melee',
      weaponId: 'longsword',
      damageType: 'slashing',
    });
    const declaredIndex = state.events.indexOf(declared[0]!);
    const resolvedIndex = state.events.indexOf(eventsOf(state, 'attackResolved')[0]!);
    expect(declaredIndex).toBeLessThan(resolvedIndex);
    // Minor slash (1) is stopped completely by full plate.
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      severity: 0,
      baseSeverity: 1,
      armorReduced: true,
      defense: 'none',
      attackMode: 'melee',
    });
    expect(soldier(state, 'p2-s1').injuries).toEqual([]);
  });

  it('reports armor mitigation when a hit still injures through armour', () => {
    const seed = findSeed(
      [20],
      (v) => v === 10,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { armor: armorOf('gambeson') },
    });
    runRound(state, defaultDecision, true);

    // Major slash (2) minus gambeson's 1 protection leaves a minor injury.
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      severity: 1,
      baseSeverity: 2,
      armorReduced: true,
      armorDamaged: true,
      armorFailed: 'gambeson',
    });
  });

  it('reports a successful Dodge on the resolution even at zero damage', () => {
    const seed = findSeed(
      [4, 20],
      (v) => v > 0,
    );
    const state = duel({
      seed,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('ls', 'longsword')] },
      defenderStance: dodgeStance(),
    });
    runRound(state, defaultDecision, true);
    expect(eventsOf(state, 'dodge')[0]).toMatchObject({ success: true });
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      defense: 'dodge',
      severity: 0,
    });
  });

  it('reports a Parry on the resolution', () => {
    const state = duel({
      seed: 5,
      holdOpen: true,
      attacker: { held: [makeWeapon('sw', 'longsword')] },
      defender: { held: [makeWeapon('ls', 'longsword')] },
      defenderStance: parryStance('ls'),
    });
    runRound(state, defaultDecision, true);
    expect(eventsOf(state, 'parry')).toHaveLength(1);
    const parry = eventsOf(state, 'parry')[0]!;
    expect(eventsOf(state, 'attackResolved')[0]).toMatchObject({
      defense: 'parry',
      severity: 0,
      parryItem: 'ls',
      parryBroken: parry.destroyed === true,
    });
  });
});
