import type { DamageType } from '../combat/damage';

/**
 * Weapon properties from the rulebook. Several are handled by the attack
 * resolver (deadly, brutal, backstab); the rest drive targeting, reactions,
 * and equipment handling.
 */
export type WeaponProperty =
  /** Auto-selects piercing vs slashing from the target's outermost armour vulnerability. */
  | 'versatile'
  /** May be thrown up to 3 tiles; the weapon drops at the target tile. */
  | 'throwable'
  /** Armour or a parry that prevents all damage still leaves a minor injury. */
  | 'brutal'
  /** Against an unarmoured target, injuries upgrade one step. */
  | 'deadly'
  /** Can attack only targets exactly 2 tiles away. */
  | 'reaching'
  /** Slashing attacks strike twice, each injury downgraded one step. */
  | 'flurry'
  /** Piercing attacks from outside the target's vision ignore armour. */
  | 'backstab'
  /** May make a melee attack without ammunition; damages the weapon as a parry would. */
  | 'improvised'
  /** Can only be used while matching ammunition is available. */
  | 'requiresAmmunition'
  /** Cannot be used to parry. */
  | 'cannotParry';

export type WeaponId =
  | 'longsword'
  | 'axe'
  | 'warhammer'
  | 'katana'
  | 'spear'
  | 'dagger'
  | 'longbow'
  | 'sling';

export type AmmunitionId = 'arrow' | 'bullet';

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly name: string;
  readonly cost: number;
  readonly weight: number;
  /** Durability. Lost when parrying or used as an improvised weapon; null = indestructible. */
  readonly hp: number | null;
  /** Primary damage. Two entries mean the attacker picks slashing or piercing per attack. */
  readonly primary: DamageType | readonly DamageType[];
  /** May be used instead of primary to check whether armour is damaged. */
  readonly secondary: DamageType | null;
  readonly hands: 1 | 2;
  /** Weapon length, compared for Pre-Emptive Strike. */
  readonly length: number;
  /** Melee reach in tiles. The spear's Reaching property makes this exactly 2. */
  readonly reach: number;
  /** Maximum ranged distance in tiles, if the weapon can shoot. */
  readonly ranged?: number;
  /** Ammunition consumed by a ranged attack. */
  readonly ammo?: AmmunitionId;
  readonly properties: readonly WeaponProperty[];
}

/** Throwable weapons may be thrown up to this many tiles. */
export const THROW_RANGE = 3;

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  longsword: {
    id: 'longsword',
    name: 'Longsword',
    cost: 10,
    weight: 20,
    hp: 4,
    primary: 'slashing',
    secondary: 'bludgeoning',
    hands: 1,
    length: 1,
    reach: 1,
    properties: ['versatile'],
  },
  axe: {
    id: 'axe',
    name: 'Axe',
    cost: 2,
    weight: 10,
    hp: 2,
    primary: 'bludgeoning',
    secondary: 'slashing',
    hands: 1,
    length: 1,
    reach: 1,
    properties: ['throwable'],
  },
  warhammer: {
    id: 'warhammer',
    name: 'Warhammer',
    cost: 3,
    weight: 30,
    hp: 2,
    primary: 'bludgeoning',
    secondary: null,
    hands: 2,
    length: 1,
    reach: 1,
    properties: ['brutal'],
  },
  katana: {
    id: 'katana',
    name: 'Katana',
    cost: 3,
    weight: 10,
    hp: 1,
    primary: 'slashing',
    secondary: null,
    hands: 2,
    length: 1,
    reach: 1,
    properties: ['deadly'],
  },
  spear: {
    id: 'spear',
    name: 'Spear',
    cost: 1,
    weight: 10,
    hp: 2,
    primary: 'piercing',
    secondary: null,
    hands: 2,
    length: 2,
    reach: 2,
    properties: ['throwable', 'reaching'],
  },
  dagger: {
    id: 'dagger',
    name: 'Dagger',
    cost: 1,
    weight: 5,
    hp: 1,
    primary: ['slashing', 'piercing'],
    secondary: null,
    hands: 1,
    length: 0,
    reach: 1,
    properties: ['throwable', 'flurry', 'backstab'],
  },
  longbow: {
    id: 'longbow',
    name: 'Longbow',
    cost: 5,
    weight: 10,
    hp: 2,
    primary: 'piercing',
    secondary: null,
    hands: 2,
    length: 1,
    reach: 1,
    ranged: 5,
    ammo: 'arrow',
    properties: ['requiresAmmunition', 'improvised'],
  },
  sling: {
    id: 'sling',
    name: 'Sling',
    cost: 1,
    weight: 5,
    hp: null,
    primary: 'bludgeoning',
    secondary: null,
    hands: 1,
    length: 0,
    reach: 1,
    ranged: 3,
    ammo: 'bullet',
    properties: ['requiresAmmunition', 'cannotParry'],
  },
};

export const WEAPON_IDS: readonly WeaponId[] = [
  'longsword',
  'axe',
  'warhammer',
  'katana',
  'spear',
  'dagger',
  'longbow',
  'sling',
];

export function hasProperty(spec: WeaponSpec, property: WeaponProperty): boolean {
  return spec.properties.includes(property);
}

/**
 * Pre-Emptive Strike compares weapon lengths. A soldier holding two one-handed
 * weapons uses the longer of the two; an unarmed soldier counts as 0.
 */
export function effectiveLength(held: readonly WeaponSpec[]): number {
  let length = 0;
  for (const weapon of held) {
    length = Math.max(length, weapon.length);
  }
  return length;
}
