import type { AmmunitionId } from './weapons';

export type ToolId = 'shield' | 'bolas';

export interface ToolSpec {
  readonly id: ToolId;
  readonly name: string;
  readonly cost: number;
  readonly weight: number;
  /** Durability; null means indestructible. */
  readonly hp: number | null;
  readonly hands: 1;
  /** May be used for the Parry reaction. */
  readonly canParry: boolean;
  /** Maximum throw distance for a grapple, if this tool is a ranged grapple. */
  readonly rangedGrapple?: number;
}

export const TOOLS: Record<ToolId, ToolSpec> = {
  shield: {
    id: 'shield',
    name: 'Shield',
    cost: 2,
    weight: 20,
    hp: 5,
    hands: 1,
    canParry: true,
  },
  bolas: {
    id: 'bolas',
    name: 'Bolas',
    cost: 2,
    weight: 10,
    hp: null,
    hands: 1,
    canParry: false,
    rangedGrapple: 3,
  },
};

export const TOOL_IDS: readonly ToolId[] = ['shield', 'bolas'];

export interface AmmoSpec {
  readonly id: AmmunitionId;
  readonly name: string;
  readonly weight: number;
}

export const AMMO: Record<AmmunitionId, AmmoSpec> = {
  arrow: { id: 'arrow', name: 'Arrows', weight: 1 },
  bullet: { id: 'bullet', name: 'Bullets', weight: 5 },
};

/**
 * Shop stock per general. The box contains twice these numbers; each general
 * gets an identical, secret shop.
 */
export const SHOP_STOCK = {
  eachWeapon: 4,
  shield: 4,
  eachArmor: 2,
  bolas: 4,
  arrows: 20,
  bullets: 10,
  arrowsPerBundle: 10,
  arrowBundleCost: 1,
} as const;
