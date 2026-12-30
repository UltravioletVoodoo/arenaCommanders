import { describe, expect, it } from 'vitest';
import {
  ammoWeight,
  armorDamageTypeFor,
  canMeleeWith,
  canParryWith,
  carriedWeight,
  damageItem,
  encumbranceFromWeight,
  fitsInHands,
  handsUsed,
  itemHands,
  itemName,
  itemWeight,
  makeTool,
  makeWeapon,
  meleeLengthOf,
  meleeReachOf,
  profilesForMode,
  resolveProfileForArmor,
  type Item,
} from '../src/inventory';
import { UNARMORED, wear } from '../src/combat/armor';

const dagger = makeWeapon('d1', 'dagger');
const longsword = makeWeapon('l1', 'longsword');
const warhammer = makeWeapon('w1', 'warhammer');
const axe = makeWeapon('a1', 'axe');
const spear = makeWeapon('s1', 'spear');
const longbow = makeWeapon('b1', 'longbow');
const sling = makeWeapon('sl1', 'sling');
const shield = makeTool('sh1', 'shield');
const bolas = makeTool('bo1', 'bolas');

describe('items and durability', () => {
  it('creates weapons and tools with their printed durability', () => {
    expect(longsword).toEqual({ uid: 'l1', kind: 'weapon', id: 'longsword', hp: 4 });
    expect(sling.hp).toBeNull();
    expect(shield.hp).toBe(5);
    expect(bolas.hp).toBeNull();
    expect(itemName(dagger)).toBe('Dagger');
    expect(itemName(bolas)).toBe('Bolas');
  });

  it('damages destructible items and destroys them at 0 HP', () => {
    const first = damageItem(longsword, 1);
    expect(first).toMatchObject({ hpBefore: 4, hpAfter: 3, destroyed: false });
    expect(first.item).toEqual({ ...longsword, hp: 3 });

    const last = damageItem({ ...longsword, hp: 1 }, 1);
    expect(last).toMatchObject({ hpBefore: 1, hpAfter: 0, destroyed: true, item: null });

    const overkill = damageItem({ ...longsword, hp: 1 }, 4);
    expect(overkill).toMatchObject({ destroyed: true, item: null, hpAfter: 0 });
  });

  it('treats null-HP items as indestructible', () => {
    const result = damageItem(bolas, 4);
    expect(result.item).toBe(bolas);
    expect(result.destroyed).toBe(false);
    expect(result.hpBefore).toBeNull();
    expect(result.hpAfter).toBeNull();
  });
});

describe('hands and gear properties', () => {
  it('counts hands used by held items', () => {
    expect(itemHands(dagger)).toBe(1);
    expect(itemHands(warhammer)).toBe(2);
    expect(itemHands(shield)).toBe(1);
    expect(handsUsed([dagger, shield])).toBe(2);
    expect(handsUsed([warhammer])).toBe(2);
    expect(handsUsed([])).toBe(0);
  });

  it('checks whether an item fits in the free hands', () => {
    expect(fitsInHands([], dagger, 2)).toBe(true);
    expect(fitsInHands([], warhammer, 2)).toBe(true);
    // A 2H item needs both hands completely free.
    expect(fitsInHands([dagger], warhammer, 1)).toBe(false);
    expect(fitsInHands([], warhammer, 1)).toBe(false);
    expect(fitsInHands([dagger], longsword, 1)).toBe(true);
    expect(fitsInHands([dagger, shield], longsword, 0)).toBe(false);
    expect(fitsInHands([], longsword, 0)).toBe(false);
  });

  it('knows which items can parry and which can melee', () => {
    expect(canParryWith(longsword)).toBe(true);
    expect(canParryWith(longbow)).toBe(true);
    expect(canParryWith(dagger)).toBe(true);
    expect(canParryWith(sling)).toBe(false);
    expect(canParryWith(shield)).toBe(true);
    expect(canParryWith(bolas)).toBe(false);

    expect(canMeleeWith(longbow)).toBe(true);
    expect(canMeleeWith(sling)).toBe(false);
    expect(canMeleeWith(shield)).toBe(false);
    expect(canMeleeWith(bolas)).toBe(false);
  });

  it('uses the weapon length and reach rules, with spear exactly at 2', () => {
    expect(meleeLengthOf(dagger)).toBe(0);
    expect(meleeLengthOf(axe)).toBe(1);
    expect(meleeLengthOf(spear)).toBe(2);
    expect(meleeLengthOf(longbow)).toBe(1);
    expect(meleeLengthOf(sling)).toBe(0);
    expect(meleeLengthOf(shield)).toBe(0);

    expect(meleeReachOf(dagger)).toBe(1);
    expect(meleeReachOf(spear)).toBe(2);
    expect(meleeReachOf(longbow)).toBe(1);
    expect(meleeReachOf(sling)).toBeNull();
    expect(meleeReachOf(bolas)).toBeNull();
  });
});

describe('weight and encumbrance thresholds', () => {
  it('sums held items, stowed items, armour, and ammunition', () => {
    const carrier = {
      held: [longsword],
      stowed: [shield, dagger],
      armor: wear(UNARMORED, 'gambeson'),
      ammo: { arrow: 10, bullet: 2 },
    };
    // 20 + (20 + 5) + 20 + (10 + 10)
    expect(carriedWeight(carrier)).toBe(85);
    expect(ammoWeight({ arrow: 20, bullet: 10 })).toBe(70);
    expect(itemWeight(warhammer)).toBe(30);
  });

  it('maps weight to encumbrance levels 0/1/2/3 at 0/20/60/120 lb', () => {
    expect(encumbranceFromWeight(0)).toBe(0);
    expect(encumbranceFromWeight(19)).toBe(0);
    expect(encumbranceFromWeight(20)).toBe(1);
    expect(encumbranceFromWeight(59)).toBe(1);
    expect(encumbranceFromWeight(60)).toBe(2);
    expect(encumbranceFromWeight(119)).toBe(2);
    expect(encumbranceFromWeight(120)).toBe(3);
    expect(encumbranceFromWeight(500)).toBe(3);
  });
});

describe('attack profiles by mode', () => {
  it('gives the longbow a single bludgeoning improvised bash and no normal melee profile', () => {
    const profiles = profilesForMode(longbow, 'melee');
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      weaponUid: 'b1',
      weaponId: 'longbow',
      mode: 'improvised',
      damageType: 'bludgeoning',
      secondary: null,
      damagesWeapon: true,
      flurry: false,
      backstabProperty: false,
      deadly: false,
      brutal: false,
    });
    // Explicit improvised mode returns the same bash; other weapons cannot improvise.
    expect(profilesForMode(longbow, 'improvised')).toEqual(profiles);
    expect(profilesForMode(longsword, 'improvised')).toEqual([]);
  });

  it('gives the sling no melee mode at all', () => {
    expect(profilesForMode(sling, 'melee')).toEqual([]);
    expect(profilesForMode(sling, 'thrown')).toEqual([]);
    const ranged = profilesForMode(sling, 'ranged');
    expect(ranged).toHaveLength(1);
    expect(ranged[0]).toMatchObject({ mode: 'ranged', damageType: 'bludgeoning' });
  });

  it('gives the longsword one adaptive mode resolved against the target armour', () => {
    const profiles = profilesForMode(longsword, 'melee');
    expect(profiles).toHaveLength(1);
    const profile = profiles[0]!;
    expect(profile).toMatchObject({
      mode: 'melee',
      damageType: 'slashing',
      secondary: 'bludgeoning',
      versatile: true,
      flurry: false,
      backstabProperty: false,
      label: 'Longsword',
    });

    const gambeson = wear(UNARMORED, 'gambeson');
    const chainmail = wear(UNARMORED, 'chainmail');
    const plate = wear(UNARMORED, 'fullPlate');
    expect(resolveProfileForArmor(profile, UNARMORED)).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
      label: 'Longsword',
    });
    expect(resolveProfileForArmor(profile, gambeson)).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
    });
    expect(resolveProfileForArmor(profile, chainmail)).toMatchObject({
      damageType: 'piercing',
      secondary: null,
      label: 'Longsword',
    });
    expect(resolveProfileForArmor(profile, plate)).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
    });
  });

  it('offers dagger slashing Flurry or piercing Backstab in melee', () => {
    const profiles = profilesForMode(dagger, 'melee');
    expect(profiles).toHaveLength(2);
    expect(profiles[0]).toMatchObject({
      mode: 'melee',
      damageType: 'slashing',
      flurry: true,
      backstabProperty: false,
    });
    expect(profiles[1]).toMatchObject({
      mode: 'melee',
      damageType: 'piercing',
      flurry: false,
      backstabProperty: true,
    });
  });

  it('makes a thrown dagger always piercing with no Flurry or Backstab, while a thrown axe keeps its secondary', () => {
    const thrownDagger = profilesForMode(dagger, 'thrown');
    expect(thrownDagger).toHaveLength(1);
    expect(thrownDagger[0]).toMatchObject({
      mode: 'thrown',
      damageType: 'piercing',
      secondary: null,
      flurry: false,
      backstabProperty: false,
    });

    const thrownAxe = profilesForMode(axe, 'thrown');
    expect(thrownAxe).toHaveLength(1);
    expect(thrownAxe[0]).toMatchObject({
      mode: 'thrown',
      damageType: 'bludgeoning',
      secondary: 'slashing',
    });

    expect(profilesForMode(spear, 'thrown')[0]).toMatchObject({
      mode: 'thrown',
      damageType: 'piercing',
    });
    expect(profilesForMode(longbow, 'thrown')).toEqual([]);
    expect(profilesForMode(longsword, 'thrown')).toEqual([]);
  });

  it('applies deadly, brutal, and ranged properties to the right weapons', () => {
    expect(profilesForMode(warhammer, 'melee')[0]).toMatchObject({ brutal: true, deadly: false });
    expect(profilesForMode(axe, 'melee')[0]).toMatchObject({ brutal: false });
    expect(profilesForMode(spear, 'melee')[0]).toMatchObject({ damageType: 'piercing', secondary: null });
    expect(profilesForMode(longbow, 'ranged')[0]).toMatchObject({
      mode: 'ranged',
      damageType: 'piercing',
    });
    expect(profilesForMode(shield, 'melee')).toEqual([]);
    expect(profilesForMode(bolas, 'thrown')).toEqual([]);
  });

  it('picks the armour-damage check type that matches the outer vulnerability', () => {
    const adaptive = profilesForMode(longsword, 'melee')[0]!;
    const gambeson = wear(UNARMORED, 'gambeson');
    const chainmail = wear(UNARMORED, 'chainmail');
    const plate = wear(UNARMORED, 'fullPlate');
    const daggerPiercing = profilesForMode(dagger, 'melee').find(
      (profile) => profile.damageType === 'piercing',
    )!;

    // The longsword auto-resolves each target; slashing has a bludgeoning
    // secondary, so bludgeoning-vulnerable plate is still damaged.
    expect(armorDamageTypeFor(adaptive, UNARMORED)).toBe('slashing');
    expect(armorDamageTypeFor(adaptive, gambeson)).toBe('slashing');
    expect(armorDamageTypeFor(adaptive, chainmail)).toBe('piercing');
    expect(armorDamageTypeFor(adaptive, plate)).toBe('bludgeoning');

    // A normal piercing profile has no secondary, so it cannot switch.
    expect(armorDamageTypeFor(daggerPiercing, plate)).toBe('piercing');
    expect(armorDamageTypeFor(daggerPiercing, chainmail)).toBe('piercing');
  });
});

describe('typed item lists', () => {
  it('accepts a mixed list of weapons and tools', () => {
    const items: Item[] = [longsword, shield, bolas];
    expect(items).toHaveLength(3);
  });
});
