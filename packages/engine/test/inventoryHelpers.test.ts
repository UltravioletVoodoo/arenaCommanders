import { describe, expect, it } from 'vitest';
import {
  NORTH,
  canMeleeWith,
  canParryWith,
  fitsInHands,
  handsUsed,
  isBolas,
  isShield,
  isTool,
  isWeapon,
  itemCost,
  itemHands,
  itemName,
  itemWeight,
  makeTool,
  makeWeapon,
  meleeLengthOf,
  meleeReachOf,
  primaryTypes,
  sees,
  weaponHasProperty,
  weaponSpecOf,
} from '../src/index';
import { WEAPONS } from '../src/data/weapons';

describe('inventory item helpers', () => {
  it('classifies weapons, tools, shields and bolas', () => {
    const sword = makeWeapon('s', 'longsword');
    const shield = makeTool('sh', 'shield');
    const bolas = makeTool('b', 'bolas');
    expect(isWeapon(sword)).toBe(true);
    expect(isWeapon(shield)).toBe(false);
    expect(isTool(sword)).toBe(false);
    expect(isTool(shield)).toBe(true);
    expect(isShield(shield)).toBe(true);
    expect(isShield(sword)).toBe(false);
    expect(isShield(bolas)).toBe(false);
    expect(isBolas(bolas)).toBe(true);
    expect(isBolas(shield)).toBe(false);
  });

  it('reports names, weights, costs, hands, specs and properties', () => {
    const sword = makeWeapon('s', 'longsword');
    const shield = makeTool('sh', 'shield');
    expect(itemName(sword)).toMatch(/longsword/i);
    expect(itemName(shield)).toMatch(/shield/i);
    expect(itemWeight(sword)).toBeGreaterThan(0);
    expect(itemWeight(shield)).toBeGreaterThan(0);
    expect(itemCost(sword)).toBeGreaterThan(0);
    expect(itemCost(shield)).toBeGreaterThan(0);
    expect(itemHands(sword)).toBeGreaterThan(0);
    expect(itemHands(shield)).toBeGreaterThan(0);
    expect(weaponSpecOf(sword)).toBe(WEAPONS.longsword);
    expect(weaponSpecOf(shield)).toBeNull();
    expect(weaponHasProperty(sword, 'deadly')).toBe(false);
    expect(weaponHasProperty(makeWeapon('k', 'katana'), 'deadly')).toBe(true);
    expect(weaponHasProperty(shield, 'deadly')).toBe(false);
    expect(canParryWith(sword)).toBe(true);
    expect(canParryWith(shield)).toBe(true);
    expect(canParryWith(bolas())).toBe(false);
  });

  it('computes melee capability, reach, length and hands', () => {
    const spear = makeWeapon('sp', 'spear');
    const sword = makeWeapon('s', 'longsword');
    const sling = makeWeapon('sl', 'sling');
    const shield = makeTool('sh', 'shield');
    expect(canMeleeWith(spear)).toBe(true);
    expect(canMeleeWith(sling)).toBe(false);
    expect(canMeleeWith(shield)).toBe(false);
    expect(meleeReachOf(spear)).toBe(2);
    expect(meleeReachOf(sword)).toBe(1);
    expect(meleeReachOf(sling)).toBeNull();
    expect(meleeReachOf(shield)).toBeNull();
    expect(meleeLengthOf(spear)).toBeGreaterThan(0);
    expect(meleeLengthOf(shield)).toBe(0);
    expect(handsUsed([sword, shield])).toBe(2);
  });

  it('checks hand capacity for one- and two-handed items', () => {
    const sword = makeWeapon('s', 'longsword');
    const warhammer = makeWeapon('w', 'warhammer');
    expect(fitsInHands([], sword, 0)).toBe(false);
    expect(fitsInHands([], warhammer, 1)).toBe(false);
    expect(fitsInHands([], warhammer, 2)).toBe(true);
    expect(fitsInHands([sword], warhammer, 2)).toBe(false);
    expect(fitsInHands([], sword, 1)).toBe(true);
  });

  it('splits array and scalar primary damage types and checks vision', () => {
    const longsword = WEAPONS.longsword;
    expect(primaryTypes(longsword).length).toBeGreaterThan(0);
    const axe = WEAPONS.axe;
    expect(primaryTypes(axe)).toEqual(['bludgeoning']);
    const observer = { tile: 11, facing: NORTH, blindness: {} };
    expect(sees(observer, 12)).toBeTypeOf('boolean');
  });
});

function bolas() {
  return makeTool('b', 'bolas');
}
