import { ARMOR, type ArmorId } from './data/armor';
import { AMMO, TOOLS, type ToolId } from './data/tools';
import {
  WEAPONS,
  hasProperty,
  type AmmunitionId,
  type WeaponId,
  type WeaponProperty,
  type WeaponSpec,
} from './data/weapons';
import { damageOutermost, protection, vulnerability, type ArmorStack } from './combat/armor';
import type { DamageType } from './combat/damage';
import { canSee, type Direction, type TileId } from './board';

export interface WeaponItem {
  readonly uid: string;
  readonly kind: 'weapon';
  readonly id: WeaponId;
  /** null means indestructible (the Sling). */
  readonly hp: number | null;
}

export interface ToolItem {
  readonly uid: string;
  readonly kind: 'tool';
  readonly id: ToolId;
  readonly hp: number | null;
}

export type Item = WeaponItem | ToolItem;

/** An item's kind and id, sufficient to resolve hands and artwork. */
export type HandItem =
  | Pick<WeaponItem, 'kind' | 'id'>
  | Pick<ToolItem, 'kind' | 'id'>;

export function makeWeapon(uid: string, id: WeaponId): WeaponItem {
  return { uid, kind: 'weapon', id, hp: WEAPONS[id].hp };
}

export function makeTool(uid: string, id: ToolId): ToolItem {
  return { uid, kind: 'tool', id, hp: TOOLS[id].hp };
}

export function isWeapon(item: Item): item is WeaponItem {
  return item.kind === 'weapon';
}

export function isTool(item: Item): item is ToolItem {
  return item.kind === 'tool';
}

export function isShield(item: Item): boolean {
  return item.kind === 'tool' && item.id === 'shield';
}

export function isBolas(item: Item): boolean {
  return item.kind === 'tool' && item.id === 'bolas';
}

export function weaponSpecOf(item: Item): WeaponSpec | null {
  return item.kind === 'weapon' ? WEAPONS[item.id] : null;
}

export function itemName(item: Item): string {
  return item.kind === 'weapon' ? WEAPONS[item.id].name : TOOLS[item.id].name;
}

export function itemWeight(item: Item): number {
  return item.kind === 'weapon' ? WEAPONS[item.id].weight : TOOLS[item.id].weight;
}

export function itemCost(item: Item): number {
  return item.kind === 'weapon' ? WEAPONS[item.id].cost : TOOLS[item.id].cost;
}

export function itemHands(item: HandItem): number {
  return item.kind === 'weapon' ? WEAPONS[item.id].hands : TOOLS[item.id].hands;
}

export function weaponHasProperty(item: Item, property: WeaponProperty): boolean {
  return item.kind === 'weapon' && hasProperty(WEAPONS[item.id], property);
}

/** A held item can parry if it is a weapon without Cannot Parry, or a shield. */
export function canParryWith(item: Item): boolean {
  if (item.kind === 'weapon') {
    return !hasProperty(WEAPONS[item.id], 'cannotParry');
  }
  return TOOLS[item.id].canParry;
}

/**
 * A held item can make melee attacks if it is a weapon other than the Sling
 * (the Longbow attacks in melee through Improvised Weapon). Shields and bolas
 * cannot attack.
 */
export function canMeleeWith(item: Item): boolean {
  return item.kind === 'weapon' && item.id !== 'sling';
}

/** Melee reach in tiles for a held weapon. Spear reaches exactly 2. */
export function meleeReachOf(item: Item): number | null {
  if (!canMeleeWith(item)) {
    return null;
  }
  return WEAPONS[(item as WeaponItem).id].reach;
}

/** Pre-Emptive Strike length. Non-weapons and non-melee weapons count as 0. */
export function meleeLengthOf(item: Item): number {
  if (!canMeleeWith(item)) {
    return 0;
  }
  return WEAPONS[(item as WeaponItem).id].length;
}

export function handsUsed(items: readonly Item[]): number {
  let total = 0;
  for (const item of items) {
    total += itemHands(item);
  }
  return total;
}

/** Can `item` be added to `held` with `freeHands` free hands? */
export function fitsInHands(
  held: readonly Item[],
  item: Item,
  freeHands: number,
): boolean {
  if (freeHands <= 0) {
    return false;
  }
  const needed = itemHands(item);
  if (needed > freeHands) {
    return false;
  }
  // A two-handed item needs both hands free, i.e. nothing else held.
  if (needed === 2 && held.length > 0) {
    return false;
  }
  return true;
}

export function ammoWeight(ammo: Record<AmmunitionId, number>): number {
  return ammo.arrow * AMMO.arrow.weight + ammo.bullet * AMMO.bullet.weight;
}

export interface WeightCarrier {
  readonly held: readonly Item[];
  readonly stowed: readonly Item[];
  readonly armor: ArmorStack;
  readonly ammo: Record<AmmunitionId, number>;
}

export function carriedWeight(carrier: WeightCarrier): number {
  let total = 0;
  for (const item of carrier.held) total += itemWeight(item);
  for (const item of carrier.stowed) total += itemWeight(item);
  for (const layer of carrier.armor) total += ARMOR[layer.id].weight;
  total += ammoWeight(carrier.ammo);
  return total;
}

export function encumbranceFromWeight(weight: number): number {
  if (weight < 20) return 0;
  if (weight < 60) return 1;
  if (weight < 120) return 2;
  return 3;
}

export interface ItemDamageResult {
  readonly item: Item | null;
  readonly hpBefore: number | null;
  readonly hpAfter: number | null;
  readonly destroyed: boolean;
}

/** Apply durability damage. Null HP is indestructible. At 0 the item is destroyed. */
export function damageItem(item: Item, amount: number): ItemDamageResult {
  if (item.hp === null) {
    return { item, hpBefore: null, hpAfter: null, destroyed: false };
  }
  const hpAfter = item.hp - amount;
  if (hpAfter <= 0) {
    return { item: null, hpBefore: item.hp, hpAfter: 0, destroyed: true };
  }
  const updated: Item =
    item.kind === 'weapon'
      ? { ...item, hp: hpAfter }
      : { ...item, hp: hpAfter };
  return { item: updated, hpBefore: item.hp, hpAfter, destroyed: false };
}

export type AttackModeKind = 'melee' | 'improvised' | 'thrown' | 'ranged';

/** The natural unarmed attack is not a weapon, but shares the profile shape. */
export const FIST_WEAPON_ID = 'fist' as const;
export type AttackWeaponId = WeaponId | typeof FIST_WEAPON_ID;

/**
 * The concrete profile used for one attack. Damage type, armour-damage
 * secondary, and properties are resolved from the weapon and chosen mode.
 */
export interface AttackProfile {
  readonly weaponUid: string;
  readonly weaponId: AttackWeaponId;
  readonly mode: AttackModeKind;
  readonly damageType: DamageType;
  /** Secondary damage type usable for the armour-damage check, if any. */
  readonly secondary: DamageType | null;
  readonly deadly: boolean;
  readonly brutal: boolean;
  /** Backstab may apply if the target cannot see the attacker. */
  readonly backstabProperty: boolean;
  /** Each attack's final injury severity is downgraded one step. */
  readonly flurry: boolean;
  /** The attack costs the weapon 1 HP. */
  readonly damagesWeapon: boolean;
  /** Fist: a landed attack also deals the attacker a minor bludgeoning injury. */
  readonly unarmed: boolean;
  /**
   * Longsword Versatile: the concrete damage type is chosen automatically
   * against the target's outermost armour vulnerability (D43). Unresolved
   * profiles default to slashing with a bludgeoning secondary.
   */
  readonly versatile: boolean;
  readonly label: string;
}

/** The natural bludgeoning Fist attack available to an unarmed soldier. */
export const FIST_PROFILE: AttackProfile = {
  weaponUid: FIST_WEAPON_ID,
  weaponId: FIST_WEAPON_ID,
  mode: 'melee',
  damageType: 'bludgeoning',
  secondary: null,
  deadly: false,
  brutal: false,
  backstabProperty: false,
  flurry: false,
  damagesWeapon: false,
  unarmed: true,
  versatile: false,
  label: 'Fist',
};

/** A soldier is unarmed when no held item can make a melee attack. */
export function isUnarmed(held: readonly Item[]): boolean {
  return !held.some((item) => canMeleeWith(item));
}

/** Stable identity of a reaction preference (which item, mode and damage type). */
export function reactionPreferenceKey(pref: {
  readonly weaponUid: string;
  readonly mode: AttackModeKind;
  readonly damageType: DamageType | null;
}): string {
  return `${pref.weaponUid}|${pref.mode}|${pref.damageType ?? 'auto'}`;
}

/**
 * Whether a concrete or adaptive attack profile can satisfy a stored
 * preference. A Versatile profile ignores the stored damage type because its
 * mode is resolved against the actual target's armour; this also accepts
 * legacy longsword slashing/piercing preferences.
 */
export function profileSatisfiesPreference(
  profile: AttackProfile,
  pref: {
    readonly weaponUid: string;
    readonly mode: AttackModeKind;
    readonly damageType: DamageType | null;
  },
): boolean {
  if (profile.weaponUid !== pref.weaponUid || profile.mode !== pref.mode) {
    return false;
  }
  return profile.versatile || profile.damageType === pref.damageType;
}

/** Which stored damage types a profile can represent. */
export function profileAllowsDamageType(
  profile: AttackProfile,
  damageType: DamageType | null,
): boolean {
  if (profile.versatile) {
    // null is the automatic mode; slashing and piercing are legacy choices.
    return damageType === null || damageType === 'slashing' || damageType === 'piercing';
  }
  return profile.damageType === damageType;
}

export function primaryTypes(spec: WeaponSpec): readonly DamageType[] {
  return Array.isArray(spec.primary) ? spec.primary : [spec.primary as DamageType];
}

/**
 * Enumerate the attack profiles a held weapon can use in a given mode.
 * Target-dependent choices (visibility, range, backstab) are applied by the
 * attack-option builder, not here.
 */
export function profilesForMode(item: Item, mode: AttackModeKind): AttackProfile[] {
  if (item.kind !== 'weapon') {
    return [];
  }
  const spec = WEAPONS[item.id];
  const base = {
    weaponUid: item.uid,
    weaponId: item.id,
    mode,
    deadly: hasProperty(spec, 'deadly'),
    brutal: hasProperty(spec, 'brutal'),
    damagesWeapon: false,
    unarmed: false,
    versatile: false,
  } as const;

  if (mode === 'improvised') {
    if (!hasProperty(spec, 'improvised')) {
      return [];
    }
    return [
      {
        ...base,
        damageType: 'bludgeoning',
        secondary: null,
        backstabProperty: false,
        flurry: false,
        damagesWeapon: true,
        label: `${spec.name} (improvised bash)`,
      },
    ];
  }

  if (mode === 'ranged') {
    if (spec.ranged === undefined) {
      return [];
    }
    const types = primaryTypes(spec);
    const damageType = types[0]!;
    return [
      {
        ...base,
        damageType,
        secondary: spec.secondary,
        backstabProperty: false,
        flurry: false,
        label: `${spec.name} (ranged)`,
      },
    ];
  }

  if (mode === 'thrown') {
    if (!hasProperty(spec, 'throwable')) {
      return [];
    }
    // Thrown daggers always deal piercing and lose Flurry/Backstab.
    const damageType: DamageType = item.id === 'dagger' ? 'piercing' : primaryTypes(spec)[0]!;
    return [
      {
        ...base,
        damageType,
        // Secondary damage still works on a thrown axe.
        secondary: spec.secondary,
        backstabProperty: false,
        flurry: false,
        label: `${spec.name} (thrown)`,
      },
    ];
  }

  // Melee modes. A weapon with Improvised Weapon (the longbow) has no ordinary
  // melee profile: its only melee use is the bludgeoning bash. The sling
  // cannot attack in melee at all.
  if (!canMeleeWith(item)) {
    return [];
  }
  if (hasProperty(spec, 'improvised')) {
    return [
      {
        ...base,
        mode: 'improvised',
        damageType: 'bludgeoning',
        secondary: null,
        backstabProperty: false,
        flurry: false,
        damagesWeapon: true,
        label: `${spec.name} (improvised bash)`,
      },
    ];
  }
  const profiles: AttackProfile[] = [];
  if (item.id === 'longsword') {
    // One adaptive profile: resolveProfileForArmor() picks slashing or
    // piercing against each target's outermost armour layer.
    profiles.push({
      ...base,
      damageType: 'slashing',
      secondary: 'bludgeoning',
      backstabProperty: false,
      flurry: false,
      versatile: true,
      label: 'Longsword',
    });
    return profiles;
  }
  if (item.id === 'dagger') {
    profiles.push({
      ...base,
      damageType: 'slashing',
      secondary: null,
      backstabProperty: false,
      flurry: true,
      label: 'Dagger (slashing / Flurry)',
    });
    profiles.push({
      ...base,
      damageType: 'piercing',
      secondary: null,
      backstabProperty: true,
      flurry: false,
      label: 'Dagger (piercing)',
    });
    return profiles;
  }
  for (const damageType of primaryTypes(spec)) {
    profiles.push({
      ...base,
      damageType,
      secondary: spec.secondary,
      backstabProperty: hasProperty(spec, 'backstab'),
      flurry: false,
      label: spec.name,
    });
  }
  return profiles;
}

/**
 * Resolve a Versatile longsword profile against the target's current outermost
 * armour layer: piercing if that layer is vulnerable to piercing, otherwise
 * slashing (with its bludgeoning secondary), including when unarmoured.
 * Other profiles are returned unchanged.
 */
export function resolveProfileForArmor(
  profile: AttackProfile,
  armor: ArmorStack,
): AttackProfile {
  if (!profile.versatile) return profile;
  const piercing = vulnerability(armor) === 'piercing';
  return {
    ...profile,
    damageType: piercing ? 'piercing' : 'slashing',
    secondary: piercing ? null : 'bludgeoning',
  };
}

/**
 * The armour-damage check type the attacker would auto-pick: primary if the
 * outermost layer is vulnerable to it, otherwise secondary if that matches.
 * Versatile profiles are resolved against the target's armour first.
 */
export function armorDamageTypeFor(profile: AttackProfile, armor: ArmorStack): DamageType {
  const resolved = resolveProfileForArmor(profile, armor);
  const vuln = vulnerability(armor);
  if (vuln === resolved.damageType) {
    return resolved.damageType;
  }
  if (resolved.secondary && vuln === resolved.secondary) {
    return resolved.secondary;
  }
  return resolved.damageType;
}

/**
 * Whether a soldier can see an attacker / target using current facing and
 * blindness. Kept here as a small helper so callers don't repeat arguments.
 */
export function sees(
  observer: { tile: TileId; facing: Direction; blindness: { left?: boolean; right?: boolean } },
  tile: TileId,
): boolean {
  return canSee(observer.tile, observer.facing, tile, observer.blindness);
}

// Re-exported for convenience by engine modules.
export { damageOutermost, protection, vulnerability };
export type { ArmorId, ArmorStack };
