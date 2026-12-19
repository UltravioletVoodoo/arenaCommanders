import { describe, expect, it } from 'vitest';
import {
  THROW_RANGE,
  WEAPONS,
  WEAPON_IDS,
  effectiveLength,
  hasProperty,
  type WeaponId,
} from '../src/data/weapons';

describe('weapon table', () => {
  it('matches the rulebook costs, weights, and durability', () => {
    const expected: Record<WeaponId, [number, number, number | null]> = {
      longsword: [10, 20, 4],
      axe: [2, 10, 2],
      warhammer: [3, 30, 2],
      katana: [3, 10, 1],
      spear: [1, 10, 2],
      dagger: [1, 5, 1],
      longbow: [5, 10, 2],
      sling: [1, 5, null],
    };
    for (const id of WEAPON_IDS) {
      const spec = WEAPONS[id];
      expect([spec.cost, spec.weight, spec.hp]).toEqual(expected[id]);
    }
  });

  it('carries the right properties', () => {
    expect(hasProperty(WEAPONS.longsword, 'versatile')).toBe(true);
    expect(hasProperty(WEAPONS.axe, 'throwable')).toBe(true);
    expect(hasProperty(WEAPONS.warhammer, 'brutal')).toBe(true);
    expect(hasProperty(WEAPONS.katana, 'deadly')).toBe(true);
    expect(hasProperty(WEAPONS.spear, 'reaching')).toBe(true);
    expect(hasProperty(WEAPONS.spear, 'throwable')).toBe(true);
    expect(hasProperty(WEAPONS.dagger, 'flurry')).toBe(true);
    expect(hasProperty(WEAPONS.dagger, 'backstab')).toBe(true);
    expect(hasProperty(WEAPONS.dagger, 'throwable')).toBe(true);
    expect(hasProperty(WEAPONS.longbow, 'improvised')).toBe(true);
    expect(hasProperty(WEAPONS.longbow, 'requiresAmmunition')).toBe(true);
    expect(hasProperty(WEAPONS.sling, 'cannotParry')).toBe(true);
  });

  it('reaches exactly 2 with a spear and 1 with everything else', () => {
    for (const id of WEAPON_IDS) {
      expect(WEAPONS[id].reach).toBe(id === 'spear' ? 2 : 1);
    }
  });

  it('orders weapon lengths for Pre-Emptive Strike', () => {
    expect(WEAPONS.dagger.length).toBe(0);
    expect(WEAPONS.axe.length).toBe(1);
    expect(WEAPONS.longsword.length).toBe(1);
    expect(WEAPONS.warhammer.length).toBe(1);
    expect(WEAPONS.katana.length).toBe(1);
    expect(WEAPONS.spear.length).toBe(2);

    expect(effectiveLength([])).toBe(0);
    expect(effectiveLength([WEAPONS.dagger])).toBe(0);
    expect(effectiveLength([WEAPONS.dagger, WEAPONS.axe])).toBe(1);
    expect(effectiveLength([WEAPONS.longsword, WEAPONS.dagger])).toBe(1);
    expect(effectiveLength([WEAPONS.spear])).toBe(2);
  });

  it('gives ranged weapons their distance and ammunition', () => {
    expect(WEAPONS.longbow.ranged).toBe(5);
    expect(WEAPONS.longbow.ammo).toBe('arrow');
    expect(WEAPONS.sling.ranged).toBe(3);
    expect(WEAPONS.sling.ammo).toBe('bullet');
    expect(WEAPONS.dagger.ranged).toBeUndefined();
    expect(THROW_RANGE).toBe(3);
  });

  it('lets the dagger choose its primary damage type', () => {
    expect(WEAPONS.dagger.primary).toEqual(['slashing', 'piercing']);
    expect(WEAPONS.longsword.primary).toBe('slashing');
    expect(WEAPONS.longsword.secondary).toBe('bludgeoning');
  });

  it('uses two hands for the heavy melee weapons and the bow', () => {
    expect(WEAPONS.warhammer.hands).toBe(2);
    expect(WEAPONS.katana.hands).toBe(2);
    expect(WEAPONS.spear.hands).toBe(2);
    expect(WEAPONS.longbow.hands).toBe(2);
    expect(WEAPONS.longsword.hands).toBe(1);
    expect(WEAPONS.axe.hands).toBe(1);
    expect(WEAPONS.dagger.hands).toBe(1);
    expect(WEAPONS.sling.hands).toBe(1);
  });
});
