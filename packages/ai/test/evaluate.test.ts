import { describe, expect, it } from 'vitest';
import {
  DEATH_THRESHOLDS,
  FIST_PROFILE,
  INJURY_DEFS,
  NORTH,
  SOUTH,
  START_TILES,
  UNARMORED,
  createGame,
  makeTool,
  makeWeapon,
  profilesForMode,
  soldierById,
  wear,
  type AttackProfile,
  type GameState,
  type InjuryCard,
  type InjuryKind,
  type SoldierState,
  type Task,
} from '@arena/engine';
import {
  INJURY_VALUE,
  cardWouldKill,
  expectedIncomingHarm,
  expectedStrikeValue,
  fragility,
  incomingAttack,
  itemValue,
  scoreAttackOption,
  soldierThreat,
  targetPriority,
  type IncomingAttack,
} from '../src/index';
import { displayItemName } from '../src/evaluate';

function baseState(): GameState {
  return createGame(
    [
      {
        soldiers: START_TILES[0]!.map((tile) => ({
          tile,
          facing: SOUTH,
          held: [],
          stowed: [],
          armor: [],
        })),
      },
      {
        soldiers: START_TILES[1]!.map((tile) => ({
          tile,
          facing: NORTH,
          held: [],
          stowed: [],
          armor: [],
        })),
      },
    ],
    7,
  );
}

function kindFor(severity: 'minor' | 'major' | 'critical'): InjuryKind {
  return Object.values(INJURY_DEFS).find((def) => def.severity === severity)!.kind;
}

function cards(kind: InjuryKind, count: number, prefix = 'c'): InjuryCard[] {
  return Array.from({ length: count }, (_, index) => ({ uid: `${prefix}${index}`, kind }));
}

function addInjuries(soldier: SoldierState, kind: InjuryKind, count: number): void {
  soldier.injuries = [...soldier.injuries, ...cards(kind, count, `${soldier.id}-${kind}`)];
}

function meleeProfile(item: ReturnType<typeof makeWeapon>, mode: 'melee' | 'thrown' | 'improvised' = 'melee'): AttackProfile {
  const profile = profilesForMode(item, mode)[0];
  if (!profile) throw new Error(`no ${mode} profile for ${item.id}`);
  return profile;
}

/* ------------------------------------------------------------------ */
/* Injury and item valuation                                           */
/* ------------------------------------------------------------------ */

describe('AI injury and item valuation', () => {
  it('predicts whether one more card reaches a death threshold', () => {
    const minor = kindFor('minor');
    const major = kindFor('major');
    const critical = kindFor('critical');
    const soldier = baseState().soldiers[0]!;
    expect(cardWouldKill(soldier, minor)).toBe(false);
    expect(cardWouldKill(soldier, major)).toBe(false);
    expect(cardWouldKill(soldier, critical)).toBe(false);

    soldier.injuries = cards(minor, DEATH_THRESHOLDS.minor - 1);
    expect(cardWouldKill(soldier, minor)).toBe(true);
    expect(cardWouldKill(soldier, major)).toBe(false);

    soldier.injuries = cards(major, DEATH_THRESHOLDS.major - 1);
    expect(cardWouldKill(soldier, major)).toBe(true);
    expect(cardWouldKill(soldier, minor)).toBe(false);

    soldier.injuries = cards(critical, DEATH_THRESHOLDS.critical - 1);
    expect(cardWouldKill(soldier, critical)).toBe(true);
    expect(cardWouldKill(soldier, major)).toBe(false);
  });

  it('computes fragility from the closest death threshold', () => {
    const soldier = baseState().soldiers[0]!;
    expect(fragility(soldier)).toBe(0);
    addInjuries(soldier, kindFor('minor'), 2);
    expect(fragility(soldier)).toBeCloseTo(2 / DEATH_THRESHOLDS.minor);
    addInjuries(soldier, kindFor('major'), 1);
    addInjuries(soldier, kindFor('critical'), 1);
    expect(fragility(soldier)).toBeCloseTo(1 / DEATH_THRESHOLDS.critical);
  });

  it('prices tools, weapons, and longbow ammunition', () => {
    expect(itemValue(makeTool('sh', 'shield'))).toBe(2.2);
    expect(itemValue(makeTool('bo', 'bolas'))).toBe(1.4);
    const weapons = ['longsword', 'katana', 'warhammer', 'spear', 'axe', 'longbow', 'sling', 'dagger'] as const;
    for (const id of weapons) {
      expect(itemValue(makeWeapon('w', id))).toBeGreaterThan(0);
    }
    expect(itemValue(makeWeapon('bow', 'longbow'), 0)).toBe(1.2);
    expect(itemValue(makeWeapon('bow', 'longbow'), 3)).toBe(2.4);
    expect(displayItemName(makeWeapon('s', 'longsword'))).toMatch(/longsword/i);
  });

  it('scores soldier threat with armour, ammunition, and injury', () => {
    const soldier = baseState().soldiers[0]!;
    const unarmed = soldierThreat(soldier);
    soldier.held = [makeTool('sh', 'shield')];
    expect(soldierThreat(soldier)).toBeCloseTo(unarmed);
    soldier.held = [makeWeapon('sw', 'longsword')];
    const armed = soldierThreat(soldier);
    expect(armed).toBeGreaterThan(unarmed);
    soldier.armor = wear(UNARMORED, 'gambeson');
    expect(soldierThreat(soldier)).toBeGreaterThan(armed);
    // Heavily damaged armour cannot reduce threat below the unarmoured baseline.
    soldier.armor = [{ id: 'fullPlate', damage: 10 }];
    expect(soldierThreat(soldier)).toBeGreaterThan(armed - 2);
    soldier.held = [makeWeapon('bow', 'longbow')];
    soldier.ammo = { arrow: 0, bullet: 0 };
    const emptyBow = soldierThreat(soldier);
    soldier.ammo = { arrow: 2, bullet: 0 };
    expect(soldierThreat(soldier)).toBeGreaterThan(emptyBow);
    soldier.held = [makeWeapon('sl', 'sling')];
    soldier.ammo = { arrow: 0, bullet: 0 };
    const emptySling = soldierThreat(soldier);
    soldier.ammo = { arrow: 0, bullet: 2 };
    expect(soldierThreat(soldier)).toBeGreaterThan(emptySling);
    addInjuries(soldier, kindFor('critical'), 1);
    expect(soldierThreat(soldier)).toBeLessThan(soldierThreat({ ...soldier, injuries: [] }));
  });

  it('raises target priority for fragile and dangerous targets', () => {
    const target = baseState().soldiers[0]!;
    const baseline = targetPriority(target);
    target.held = [makeWeapon('sw', 'longsword')];
    expect(targetPriority(target)).toBeGreaterThan(baseline);
    const armed = targetPriority(target);
    addInjuries(target, kindFor('major'), 1);
    expect(targetPriority(target)).toBeGreaterThan(armed);
    expect(INJURY_VALUE.bleeding).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* Expected strike value                                               */
/* ------------------------------------------------------------------ */

describe('AI expected strike value', () => {
  it('values hits, misses, armour damage and lethal injuries', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    const target = soldierById(state, 'p2-s1');
    const sword = meleeProfile(makeWeapon('sw', 'longsword'));
    const healthy = expectedStrikeValue(attacker, target, sword);
    expect(healthy).toBeGreaterThan(0);

    // A target one card from death is worth more than a healthy one.
    const fragileTarget = soldierById(state, 'p2-s2');
    const minor = kindFor('minor');
    addInjuries(fragileTarget, minor, DEATH_THRESHOLDS.minor - 1);
    expect(expectedStrikeValue(attacker, fragileTarget, sword)).toBeGreaterThan(healthy);

    // Armour absorbs some value and can be damaged.
    const armored = soldierById(state, 'p2-s3');
    armored.armor = wear(UNARMORED, 'gambeson');
    expect(expectedStrikeValue(attacker, armored, sword)).toBeGreaterThan(0);

    // Flesh Wound raises the attacker's miss threshold, lowering expected value.
    const wounded = soldierById(state, 'p1-s2');
    addInjuries(wounded, 'fleshWound', 1);
    expect(expectedStrikeValue(wounded, target, sword)).toBeLessThan(healthy);
  });

  it('penalises unarmed recoil and adds lethal recoil risk near death', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    const target = soldierById(state, 'p2-s1');
    const healthy = expectedStrikeValue(attacker, target, FIST_PROFILE);
    expect(healthy).toBeGreaterThan(0);
    const fragileAttacker = soldierById(state, 'p1-s2');
    // Fist recoil is a minor bludgeoning injury; one short of the threshold makes it lethal.
    addInjuries(fragileAttacker, kindFor('minor'), DEATH_THRESHOLDS.minor - 1);
    expect(expectedStrikeValue(fragileAttacker, target, FIST_PROFILE)).toBeLessThan(healthy);
  });

  it('applies backstab only when the target cannot see the attacker', () => {
    const state = baseState();
    const target = soldierById(state, 'p2-s1');
    target.tile = 11;
    target.armor = wear(UNARMORED, 'fullPlate');
    const attacker = soldierById(state, 'p1-s1');
    attacker.tile = 12;
    const dagger = profilesForMode(makeWeapon('d', 'dagger'), 'melee').find(
      (profile) => profile.backstabProperty,
    )!;
    target.facing = NORTH; // attacker is behind
    const unseen = expectedStrikeValue(attacker, target, dagger);
    target.facing = SOUTH; // attacker is in front
    const seen = expectedStrikeValue(attacker, target, dagger);
    expect(unseen).toBeGreaterThan(seen);
  });
});

/* ------------------------------------------------------------------ */
/* Attacking options                                                   */
/* ------------------------------------------------------------------ */

describe('AI attack option scoring', () => {
  it('sums live targets and ignores dead or unknown ones', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    attacker.held = [makeWeapon('sw', 'longsword')];
    const alive = soldierById(state, 'p2-s1');
    const dead = soldierById(state, 'p2-s2');
    dead.alive = false;
    const sword = meleeProfile(attacker.held[0] as ReturnType<typeof makeWeapon>);
    const score = scoreAttackOption(state, attacker, {
      profile: sword,
      targets: [dead.id, 'missing', alive.id],
      blockerVariants: [[]],
    });
    expect(score).toBeGreaterThan(0);
    expect(
      scoreAttackOption(state, attacker, {
        profile: sword,
        targets: [dead.id, 'missing'],
        blockerVariants: [[]],
      }),
    ).toBe(0);
  });

  it('accounts for blockers, ally penalties, dead blockers, and dead intended targets', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    attacker.held = [makeWeapon('sw', 'longsword')];
    const ally = soldierById(state, 'p1-s2');
    const enemy = soldierById(state, 'p2-s1');
    const dead = soldierById(state, 'p2-s2');
    dead.alive = false;
    const intended = soldierById(state, 'p2-s3');
    const sword = meleeProfile(makeWeapon('sw', 'longsword'));

    const clean = scoreAttackOption(state, attacker, {
      profile: sword,
      targets: [intended.id],
      blockerVariants: [[]],
    });
    const withBlockers = scoreAttackOption(state, attacker, {
      profile: sword,
      targets: [intended.id],
      blockerVariants: [[ally.id, enemy.id, dead.id, 'missing']],
    });
    expect(clean).toBeGreaterThan(0);
    expect(withBlockers).not.toBe(clean);

    const deadTarget = scoreAttackOption(state, attacker, {
      profile: sword,
      targets: [dead.id],
      blockerVariants: [[ally.id]],
    });
    expect(deadTarget).toBeLessThan(0);
  });

  it('charges thrown weapon cost and weapon damage risk', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    const target = soldierById(state, 'p2-s1');
    const axe = makeWeapon('ax', 'axe');
    attacker.held = [axe];
    const thrown = meleeProfile(axe, 'thrown');
    const withWeapon = scoreAttackOption(state, attacker, {
      profile: thrown,
      targets: [target.id],
      blockerVariants: [[]],
    });
    attacker.held = [];
    const withoutWeapon = scoreAttackOption(state, attacker, {
      profile: thrown,
      targets: [target.id],
      blockerVariants: [[]],
    });
    expect(withWeapon).toBeLessThan(withoutWeapon);

    const bow = makeWeapon('bow', 'longbow');
    const bash = meleeProfile(bow, 'improvised');
    attacker.held = [{ ...bow, hp: 5 }];
    const sturdy = scoreAttackOption(state, attacker, {
      profile: bash,
      targets: [target.id],
      blockerVariants: [[]],
    });
    attacker.held = [{ ...bow, hp: 1 }];
    const fragile = scoreAttackOption(state, attacker, {
      profile: bash,
      targets: [target.id],
      blockerVariants: [[]],
    });
    expect(fragile).toBeLessThan(sturdy);
    attacker.held = [];
    expect(
      scoreAttackOption(state, attacker, {
        profile: bash,
        targets: [target.id],
        blockerVariants: [[]],
      }),
    ).toBeGreaterThan(fragile);
  });
});

/* ------------------------------------------------------------------ */
/* Incoming attack                                                     */
/* ------------------------------------------------------------------ */

describe('AI incoming attack evaluation', () => {
  function rollTask(
    attackerId: string,
    defenderId: string,
    profile: AttackProfile,
    stage: Task extends infer _ ? 'start' | 'blocking' | 'defense' | 'roll' | 'injury' | 'done' : never = 'defense',
    flurry = false,
  ): Task {
    return {
      kind: 'attackRoll',
      attackerId,
      intendedTargetId: defenderId,
      profile,
      blockers: [],
      isFlurryAttack: flurry,
      stage,
      actualTargetId: defenderId,
      defense: 'none',
      thrownItem: null,
      landingTile: null,
    };
  }

  it('finds a pending defense task anywhere on the stack', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    const defender = soldierById(state, 'p2-s1');
    const sword = meleeProfile(makeWeapon('sw', 'longsword'));
    expect(incomingAttack(state)).toBeNull();

    state.stack = [rollTask(attacker.id, defender.id, sword, 'defense', true)];
    const found = incomingAttack(state);
    expect(found).not.toBeNull();
    expect(found!.attackerId).toBe(attacker.id);
    expect(found!.defenderId).toBe(defender.id);
    expect(found!.flurry).toBe(true);

    state.stack = [rollTask(attacker.id, defender.id, sword, 'defense'), rollTask(attacker.id, defender.id, sword, 'roll')];
    expect(incomingAttack(state)?.defenderId).toBe(defender.id);

    state.stack = [rollTask(attacker.id, defender.id, sword, 'roll')];
    expect(incomingAttack(state)).toBeNull();
  });

  it('estimates incoming harm including kills, misses, backstabs and missing attackers', () => {
    const state = baseState();
    const attacker = soldierById(state, 'p1-s1');
    const defender = soldierById(state, 'p2-s1');
    defender.tile = 11;
    attacker.tile = 12;
    defender.facing = SOUTH; // sees the attacker
    attacker.held = [makeWeapon('sw', 'longsword')];
    const sword = meleeProfile(attacker.held[0] as ReturnType<typeof makeWeapon>);
    const incoming: IncomingAttack = {
      attackerId: attacker.id,
      defenderId: defender.id,
      profile: sword,
      flurry: false,
    };
    const healthy = expectedIncomingHarm(state, defender, incoming);
    expect(healthy).toBeGreaterThan(0);
    expect(expectedIncomingHarm(state, defender, { ...incoming, attackerId: 'missing' })).toBe(0);

    const fragile = soldierById(state, 'p2-s2');
    addInjuries(fragile, kindFor('minor'), DEATH_THRESHOLDS.minor - 1);
    expect(expectedIncomingHarm(state, fragile, incoming)).toBeGreaterThan(healthy);

    const armored = soldierById(state, 'p2-s3');
    armored.armor = wear(UNARMORED, 'fullPlate');
    expect(expectedIncomingHarm(state, armored, incoming)).toBeGreaterThan(0);

    const dagger = profilesForMode(makeWeapon('d', 'dagger'), 'melee').find(
      (profile) => profile.backstabProperty,
    )!;
    defender.facing = NORTH; // attacker behind, backstab applies
    const backstab = expectedIncomingHarm(state, defender, { ...incoming, profile: dagger });
    defender.facing = SOUTH;
    const noBackstab = expectedIncomingHarm(state, defender, { ...incoming, profile: dagger });
    expect(backstab).toBeGreaterThanOrEqual(noBackstab);

    addInjuries(attacker, 'fleshWound', 1);
    expect(expectedIncomingHarm(state, defender, incoming)).toBeLessThan(healthy);
  });
});
