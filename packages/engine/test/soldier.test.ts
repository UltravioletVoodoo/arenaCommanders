import { describe, expect, it } from 'vitest';
import {
  canDodge,
  countInjury,
  dodgeSucceeds,
  effectiveMeleeLength,
  encumbranceLevel,
  encumbranceSpeed,
  freeHands,
  handCapacity,
  hasConcussion,
  hasPuncturedOrgan,
  injurySeverityCounts,
  isAttackMiss,
  isBleeding,
  isDeadlyInjuryTotal,
  isInMeleeReach,
  livingAt,
  livingSoldiers,
  meleeGrappleCount,
  missThreshold,
  movementSpeed,
  removeFromAnywhere,
  removeFromHeld,
  removeFromStowed,
  soldierById,
  weaponCanReach,
} from '../src/soldier';
import { makeTool, makeWeapon } from '../src/inventory';
import type { GameState, InjuryKind, SoldierState } from '../src/index';
import { newGame } from './helpers';

function addInjuries(soldier: SoldierState, ...kinds: InjuryKind[]): void {
  for (const kind of kinds) {
    soldier.injuries.push({ uid: `inj-test-${soldier.injuries.length + 1}`, kind });
  }
}

function game(): GameState {
  return newGame();
}

describe('soldier lookup and living filters', () => {
  it('finds soldiers by id and throws for unknown ids', () => {
    const state = game();
    expect(soldierById(state, 'p1-s1').name).toBe('P1 Soldier 1');
    expect(soldierById(state, 'p2-s4').owner).toBe(1);
    expect(() => soldierById(state, 'nope')).toThrow(/Unknown soldier/);
  });

  it('filters living soldiers by owner and tile', () => {
    const state = game();
    expect(livingSoldiers(state)).toHaveLength(8);
    expect(livingSoldiers(state, 0)).toHaveLength(4);
    expect(livingSoldiers(state, 1)).toHaveLength(4);
    expect(livingAt(state, 5)?.id).toBe('p1-s1');
    expect(livingAt(state, 9)?.id).toBe('p2-s1');

    const dead = soldierById(state, 'p1-s1');
    dead.alive = false;
    expect(livingSoldiers(state, 0)).toHaveLength(3);
    expect(livingAt(state, 5)).toBeUndefined();
  });
});

describe('injury totals and death thresholds', () => {
  it('counts cards and severities', () => {
    const soldier = soldierById(game(), 'p1-s1');
    addInjuries(soldier, 'bleeding', 'impaled', 'fleshWound', 'dazed');
    expect(countInjury(soldier, 'bleeding')).toBe(1);
    expect(countInjury(soldier, 'impaled')).toBe(1);
    expect(injurySeverityCounts(soldier)).toEqual({ minor: 3, major: 1, critical: 0 });
  });

  it('triggers death at 4 minor, 3 major, or 2 critical, not before', () => {
    const soldier = soldierById(game(), 'p1-s1');
    addInjuries(soldier, 'bleeding', 'impaled', 'dazed');
    expect(isDeadlyInjuryTotal(soldier)).toBe(false);
    addInjuries(soldier, 'bleeding');
    expect(isDeadlyInjuryTotal(soldier)).toBe(true);

    const major = soldierById(game(), 'p1-s2');
    addInjuries(major, 'fleshWound', 'blinded');
    expect(isDeadlyInjuryTotal(major)).toBe(false);
    addInjuries(major, 'brokenLeg');
    expect(isDeadlyInjuryTotal(major)).toBe(true);

    const crit = soldierById(game(), 'p1-s3');
    addInjuries(crit, 'severedArm');
    expect(isDeadlyInjuryTotal(crit)).toBe(false);
    addInjuries(crit, 'concussed');
    expect(isDeadlyInjuryTotal(crit)).toBe(true);
  });

  it('keeps mixed severities under their own thresholds', () => {
    const soldier = soldierById(game(), 'p1-s1');
    addInjuries(soldier, 'fleshWound', 'blinded', 'bleeding'); // 2 major, 1 minor
    expect(isDeadlyInjuryTotal(soldier)).toBe(false);
    addInjuries(soldier, 'bleeding', 'impaled'); // 3 minor, 2 major
    expect(isDeadlyInjuryTotal(soldier)).toBe(false);
  });
});

describe('derived conditions', () => {
  it('detects bleeding, concussion, and punctured organ', () => {
    const soldier = soldierById(game(), 'p1-s1');
    expect(isBleeding(soldier)).toBe(false);
    expect(hasConcussion(soldier)).toBe(false);
    expect(hasPuncturedOrgan(soldier)).toBe(false);

    soldier.bleedingFromRound = 1;
    addInjuries(soldier, 'concussed', 'puncturedOrgan');
    expect(isBleeding(soldier)).toBe(true);
    expect(hasConcussion(soldier)).toBe(true);
    expect(hasPuncturedOrgan(soldier)).toBe(true);
  });

  it('raises the miss threshold by 7 per Flesh Wound while keeping 1 and 20 special', () => {
    const soldier = soldierById(game(), 'p1-s1');
    expect(missThreshold(soldier)).toBe(1);
    expect(isAttackMiss(soldier, 1)).toBe(true);
    expect(isAttackMiss(soldier, 2)).toBe(false);
    expect(isAttackMiss(soldier, 20)).toBe(false);

    addInjuries(soldier, 'fleshWound');
    expect(missThreshold(soldier)).toBe(8);
    expect(isAttackMiss(soldier, 8)).toBe(true);
    expect(isAttackMiss(soldier, 9)).toBe(false);
    expect(isAttackMiss(soldier, 1)).toBe(true);

    addInjuries(soldier, 'fleshWound');
    expect(missThreshold(soldier)).toBe(15);
    expect(isAttackMiss(soldier, 15)).toBe(true);
    expect(isAttackMiss(soldier, 16)).toBe(false);
    expect(isAttackMiss(soldier, 19)).toBe(false);
    expect(isAttackMiss(soldier, 20)).toBe(false);

    addInjuries(soldier, 'fleshWound');
    expect(missThreshold(soldier)).toBe(22);
    expect(isAttackMiss(soldier, 19)).toBe(true);
    expect(isAttackMiss(soldier, 20)).toBe(false);
  });
});

describe('encumbrance, speed, and Broken Leg', () => {
  it('maps encumbrance levels to base speeds 4/3/2/1/0', () => {
    expect(encumbranceSpeed(-1)).toBe(4);
    expect(encumbranceSpeed(0)).toBe(4);
    expect(encumbranceSpeed(1)).toBe(3);
    expect(encumbranceSpeed(2)).toBe(2);
    expect(encumbranceSpeed(3)).toBe(1);
    expect(encumbranceSpeed(4)).toBe(0);
    expect(encumbranceSpeed(9)).toBe(0);
  });

  it('adds Impaled to weight encumbrance without a cap', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    soldier.armor = [{ id: 'gambeson', damage: 9 }, { id: 'chainmail', damage: 0 }];
    // 20 + 50 = 70 lb => base 2. Damage on armour does not reduce weight.
    expect(encumbranceLevel(soldier)).toBe(2);
    addInjuries(soldier, 'impaled');
    expect(encumbranceLevel(soldier)).toBe(3);
    expect(movementSpeed(soldier)).toBe(1);
    addInjuries(soldier, 'impaled', 'impaled', 'impaled');
    expect(encumbranceLevel(soldier)).toBe(6);
    expect(movementSpeed(soldier)).toBe(0);
  });

  it('uses 0/1/2/3 weight bands including ammunition and held items', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    expect(encumbranceLevel(soldier)).toBe(0);
    expect(movementSpeed(soldier)).toBe(4);

    soldier.stowed.push(makeWeapon('t1', 'longsword')); // 20 lb
    expect(encumbranceLevel(soldier)).toBe(1);
    expect(movementSpeed(soldier)).toBe(3);

    soldier.ammo.bullet = 8; // +40 = 60 lb
    expect(encumbranceLevel(soldier)).toBe(2);
    expect(movementSpeed(soldier)).toBe(2);

    soldier.ammo.arrow = 60; // +60 = 120 lb
    expect(encumbranceLevel(soldier)).toBe(3);
    expect(movementSpeed(soldier)).toBe(1);
  });

  it('halves speed for one Broken Leg (floor) and zeroes it for two or more', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    addInjuries(soldier, 'brokenLeg');
    expect(movementSpeed(soldier)).toBe(2); // floor(4 / 2)

    soldier.stowed.push(makeWeapon('t1', 'longsword')); // enc 1 => base 3
    expect(movementSpeed(soldier)).toBe(1); // floor(3 / 2)

    addInjuries(soldier, 'impaled'); // enc 2 => base 2
    expect(movementSpeed(soldier)).toBe(1);

    soldier.ammo.bullet = 8; // enc 3 => base 1
    expect(movementSpeed(soldier)).toBe(0); // floor(1 / 2)

    const other = soldierById(state, 'p1-s2');
    addInjuries(other, 'brokenLeg', 'brokenLeg');
    expect(movementSpeed(other)).toBe(0);
  });

  it('never resets speed below zero', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    soldier.stowed.push(makeWeapon('t1', 'longsword'));
    soldier.ammo.bullet = 8;
    soldier.ammo.arrow = 60;
    addInjuries(soldier, 'brokenLeg', 'brokenLeg');
    expect(movementSpeed(soldier)).toBe(0);
  });
});

describe('Dodge', () => {
  it('succeeds strictly above the encumbrance level', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    expect(dodgeSucceeds(soldier, 1)).toBe(true);
    soldier.stowed.push(makeWeapon('t1', 'longsword')); // enc 1
    expect(dodgeSucceeds(soldier, 1)).toBe(false);
    expect(dodgeSucceeds(soldier, 2)).toBe(true);
    soldier.ammo.bullet = 8; // enc 2
    expect(dodgeSucceeds(soldier, 2)).toBe(false);
    expect(dodgeSucceeds(soldier, 3)).toBe(true);
    soldier.ammo.arrow = 60; // enc 3
    expect(dodgeSucceeds(soldier, 3)).toBe(false);
    expect(dodgeSucceeds(soldier, 4)).toBe(true);
    addInjuries(soldier, 'impaled'); // enc 4
    expect(dodgeSucceeds(soldier, 4)).toBe(false);
  });

  it('is impossible while grappled', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    expect(canDodge(soldier)).toBe(true);
    soldier.grapple = { kind: 'bolas', bolas: makeTool('b', 'bolas') };
    expect(canDodge(soldier)).toBe(false);
  });
});

describe('hands with arms lost and melee grapples (D51)', () => {
  it('reduces hand capacity by arms lost', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    expect(handCapacity(state, soldier)).toBe(2);
    soldier.armsLost = 1;
    expect(handCapacity(state, soldier)).toBe(1);
    soldier.held.push(makeWeapon('d', 'dagger'));
    expect(freeHands(state, soldier)).toBe(0);
    soldier.armsLost = 2;
    expect(handCapacity(state, soldier)).toBe(0);
    expect(freeHands(state, soldier)).toBe(0);
  });

  it('reserves one hand per living victim held by a melee grapple', () => {
    const state = game();
    const grappler = soldierById(state, 'p1-s1');
    const victim1 = soldierById(state, 'p2-s1');
    const victim2 = soldierById(state, 'p2-s2');

    victim1.grapple = { kind: 'melee', grapplerId: grappler.id };
    expect(meleeGrappleCount(state, grappler.id)).toBe(1);
    expect(handCapacity(state, grappler)).toBe(1);
    expect(freeHands(state, grappler)).toBe(1);

    grappler.held.push(makeTool('sh', 'shield'));
    expect(freeHands(state, grappler)).toBe(0);

    victim2.grapple = { kind: 'melee', grapplerId: grappler.id };
    expect(handCapacity(state, grappler)).toBe(0);
    expect(freeHands(state, grappler)).toBe(0);
  });

  it('does not count dead victims or bolas grapples against hand capacity', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    const victim = soldierById(state, 'p1-s2');
    victim.grapple = { kind: 'melee', grapplerId: soldier.id };
    expect(handCapacity(state, soldier)).toBe(1);
    victim.alive = false;
    expect(meleeGrappleCount(state, soldier.id)).toBe(0);
    expect(handCapacity(state, soldier)).toBe(2);

    const enemy = soldierById(state, 'p2-s1');
    enemy.grapple = { kind: 'bolas', bolas: makeTool('b', 'bolas') };
    expect(meleeGrappleCount(state, soldier.id)).toBe(0);
    expect(handCapacity(state, soldier)).toBe(2);
  });
});

describe('melee length and reach for Pre-Emptive / Opportunity', () => {
  it('uses the longest held melee weapon; unarmed and sling count as 0', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    expect(effectiveMeleeLength(soldier)).toBe(0);
    soldier.held.push(makeWeapon('sl', 'sling'));
    expect(effectiveMeleeLength(soldier)).toBe(0);
    soldier.held.push(makeWeapon('d', 'dagger'));
    expect(effectiveMeleeLength(soldier)).toBe(0);
    soldier.held = [makeWeapon('a', 'axe'), makeWeapon('sp', 'spear')];
    expect(effectiveMeleeLength(soldier)).toBe(2);
    soldier.held = [makeWeapon('lb', 'longbow')];
    expect(effectiveMeleeLength(soldier)).toBe(1);
  });

  it('spear reaches exactly distance 2 and cannot attack adjacent enemies', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    const spear = makeWeapon('sp', 'spear');
    const dagger = makeWeapon('d', 'dagger');
    soldier.held.push(spear);

    // Tile 12 is adjacent to 11 and 13, and distance 2 from 8.
    expect(isInMeleeReach(soldier, 12, 11)).toBe(false);
    expect(isInMeleeReach(soldier, 12, 13)).toBe(false);
    expect(isInMeleeReach(soldier, 12, 8)).toBe(true);
    expect(isInMeleeReach(soldier, 12, 12)).toBe(false);
    expect(weaponCanReach(soldier, spear, 12, 8)).toBe(true);
    expect(weaponCanReach(soldier, spear, 12, 11)).toBe(false);

    soldier.held.push(dagger);
    expect(isInMeleeReach(soldier, 12, 11)).toBe(true);
    expect(weaponCanReach(soldier, dagger, 12, 11)).toBe(true);
    expect(weaponCanReach(soldier, dagger, 12, 8)).toBe(false);
  });
});

describe('item removal helpers', () => {
  it('removes items from held or stowed and reports missing items', () => {
    const state = game();
    const soldier = soldierById(state, 'p1-s1');
    const sword = makeWeapon('h1', 'longsword');
    const axe = makeWeapon('t1', 'axe');
    soldier.held.push(sword);
    soldier.stowed.push(axe);

    expect(removeFromStowed(soldier, 'h1')).toBeNull();
    expect(removeFromHeld(soldier, 't1')).toBeNull();
    expect(removeFromAnywhere(soldier, 'h1')).toBe(sword);
    expect(soldier.held).toHaveLength(0);
    expect(soldier.stowed).toHaveLength(1);
    expect(removeFromAnywhere(soldier, 't1')).toBe(axe);
    expect(soldier.stowed).toHaveLength(0);
    expect(removeFromHeld(soldier, 'missing')).toBeNull();
    expect(removeFromStowed(soldier, 'missing')).toBeNull();
    expect(removeFromAnywhere(soldier, 'missing')).toBeNull();
  });
});
