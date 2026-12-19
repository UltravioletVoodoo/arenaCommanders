import type { DamageType } from '../combat/damage';

export type ArmorId = 'gambeson' | 'chainmail' | 'fullPlate';

export interface ArmorSpec {
  readonly id: ArmorId;
  readonly name: string;
  readonly cost: number;
  readonly weight: number;
  /**
   * Damage events before the armour falls apart. Equal to its slashing
   * protection in every published case, but stored explicitly because the
   * failure rule is "after N hits", not "when protection reaches zero".
   */
  readonly grade: number;
  readonly protection: Partial<Record<DamageType, number>>;
  readonly vulnerability: DamageType;
}

export const ARMOR: Record<ArmorId, ArmorSpec> = {
  gambeson: {
    id: 'gambeson',
    name: 'Gambeson',
    cost: 5,
    weight: 20,
    grade: 1,
    protection: { slashing: 1, bludgeoning: 2 },
    vulnerability: 'slashing',
  },
  chainmail: {
    id: 'chainmail',
    name: 'Chainmail',
    cost: 10,
    weight: 50,
    grade: 2,
    protection: { slashing: 2, piercing: 2 },
    vulnerability: 'piercing',
  },
  fullPlate: {
    id: 'fullPlate',
    name: 'Full Plate',
    cost: 20,
    weight: 100,
    grade: 3,
    protection: { slashing: 3, piercing: 2, bludgeoning: 2 },
    vulnerability: 'bludgeoning',
  },
};

/** Worn lightest to heaviest; the last layer is the outermost. */
export const ARMOR_ORDER: readonly ArmorId[] = ['gambeson', 'chainmail', 'fullPlate'];
