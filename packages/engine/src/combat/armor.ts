import { ARMOR, type ArmorId, type ArmorSpec } from '../data/armor';
import type { DamageType } from './damage';

/**
 * A worn armour layer. `damage` counts how many times the armour has been
 * damaged; each point removes 1 from every protection value and the layer
 * falls away once `damage` reaches its grade.
 */
export interface ArmorLayer {
  readonly id: ArmorId;
  readonly damage: number;
}

/** Worn layers, lightest first. The last element is the outermost. */
export type ArmorStack = readonly ArmorLayer[];

export const UNARMORED: ArmorStack = [];

export function layerProtection(layer: ArmorLayer, type: DamageType): number {
  const spec: ArmorSpec = ARMOR[layer.id];
  return Math.max(0, (spec.protection[type] ?? 0) - layer.damage);
}

/** Combined protection of every worn layer against one damage type. */
export function protection(stack: ArmorStack, type: DamageType): number {
  let total = 0;
  for (const layer of stack) {
    total += layerProtection(layer, type);
  }
  return total;
}

export function outermost(stack: ArmorStack): ArmorLayer | null {
  return stack.length > 0 ? stack[stack.length - 1]! : null;
}

/**
 * The damage type the outermost layer is vulnerable to. Damaging the armour
 * with that type changes which layer is outermost, and therefore which type
 * is vulnerable next.
 */
export function vulnerability(stack: ArmorStack): DamageType | null {
  const outer = outermost(stack);
  return outer ? ARMOR[outer.id].vulnerability : null;
}

/** Armour may not be duplicated; different types stack freely. */
export function canWear(stack: ArmorStack, id: ArmorId): boolean {
  return !stack.some((layer) => layer.id === id);
}

/** Put on a fresh, undamaged layer, keeping the stack ordered lightest first. */
export function wear(stack: ArmorStack, id: ArmorId): ArmorStack {
  if (!canWear(stack, id)) {
    throw new Error(`Already wearing ${id}`);
  }
  const next = [...stack, { id, damage: 0 }];
  next.sort((a, b) => ARMOR[a.id].weight - ARMOR[b.id].weight);
  return next;
}

export interface ArmorDamageResult {
  readonly stack: ArmorStack;
  /** The layer that fell away on this hit, if any. */
  readonly failed: ArmorId | null;
}

export function damageOutermost(stack: ArmorStack): ArmorDamageResult {
  const outer = outermost(stack);
  if (!outer) {
    return { stack, failed: null };
  }

  const damage = outer.damage + 1;
  if (damage >= ARMOR[outer.id].grade) {
    return { stack: stack.slice(0, -1), failed: outer.id };
  }
  return {
    stack: [...stack.slice(0, -1), { id: outer.id, damage }],
    failed: null,
  };
}

/** Only worn layers count; failed armour has already been removed. */
export function armorWeight(stack: ArmorStack): number {
  let total = 0;
  for (const layer of stack) {
    total += ARMOR[layer.id].weight;
  }
  return total;
}
