import { isTile, type Direction, type TileId } from './board';
import {
  FIST_PROFILE,
  FIST_WEAPON_ID,
  canParryWith,
  isUnarmed,
  itemName,
  profilesForMode,
  type Item,
} from './inventory';
import { orderCapacity } from './soldier';
import type { InjuryCard, Stance } from './types';

export type Order =
  | {
      readonly kind: 'move';
      readonly tile: TileId;
      readonly path?: readonly TileId[];
      readonly facing?: Direction;
    }
  | { readonly kind: 'attack' }
  | { readonly kind: 'grapple' }
  | { readonly kind: 'breakFree' }
  | { readonly kind: 'switch'; readonly stow?: string; readonly draw?: string }
  | { readonly kind: 'loot' }
  | { readonly kind: 'give' };

export type OrderKind = Order['kind'];

export const ORDER_KINDS: readonly OrderKind[] = [
  'move',
  'attack',
  'grapple',
  'breakFree',
  'switch',
  'loot',
  'give',
];

export const ORDER_LABELS: Record<OrderKind, string> = {
  move: 'Move',
  attack: 'Attack',
  grapple: 'Grapple',
  breakFree: 'Break Free',
  switch: 'Switch Equipment',
  loot: 'Loot',
  give: 'Give',
};

export interface PlanCarrier {
  readonly held: readonly { uid: string }[];
  readonly stowed: readonly { uid: string }[];
  readonly injuries?: readonly InjuryCard[];
}

export interface StanceCarrier {
  readonly held: readonly Item[];
  readonly stowed: readonly Item[];
}

/**
 * Validate a reaction stance against what the soldier carries at planning
 * time. Preference entries must name a carried item that can do the job; a
 * missing or unusable entry is rejected rather than silently ignored.
 */
export function validateStance(stance: Stance, carrier: StanceCarrier): string | null {
  if (stance.mode !== 'aggressive' && stance.mode !== 'defensive') {
    return `Unknown stance mode ${String(stance.mode)}`;
  }
  const carried = [...carrier.held, ...carrier.stowed];
  for (const pref of stance.reactions) {
    if (pref.weaponUid === FIST_WEAPON_ID) {
      if (!isUnarmed(carrier.held)) return 'Unarmed reaction requires no held melee weapon';
      if (pref.mode !== FIST_PROFILE.mode || pref.damageType !== FIST_PROFILE.damageType) {
        return `Fist cannot make a ${pref.mode} ${pref.damageType} attack`;
      }
      continue;
    }
    const item = carried.find((i) => i.uid === pref.weaponUid);
    if (!item) return `Reaction weapon ${pref.weaponUid} is not carried`;
    const profile = profilesForMode(item, pref.mode).find(
      (p) => p.mode === pref.mode && p.damageType === pref.damageType,
    );
    if (!profile) {
      return `Reaction weapon ${pref.weaponUid} cannot make a ${pref.mode} ${pref.damageType} attack`;
    }
  }
  for (const pref of stance.defenses) {
    if (pref.kind === 'dodge') continue;
    const item = carried.find((i) => i.uid === pref.itemUid);
    if (!item) return `Defense item ${pref.itemUid} is not carried`;
    if (!canParryWith(item)) return `${itemName(item)} cannot parry`;
  }
  return null;
}

/** Validate one written order. Returns an error string, or null when legal. */
export function validateOrder(order: Order, carrier: PlanCarrier): string | null {
  switch (order.kind) {
    case 'move': {
      if (!isTile(order.tile)) {
        return `Move destination ${order.tile} is not a tile`;
      }
      if (order.path !== undefined) {
        for (const step of order.path) {
          if (!isTile(step)) {
            return `Move path step ${step} is not a tile`;
          }
        }
      }
      if (
        order.facing !== undefined &&
        (!Number.isInteger(order.facing) || order.facing < 0 || order.facing > 5)
      ) {
        return `Move facing ${String(order.facing)} is invalid`;
      }
      return null;
    }
    case 'attack':
    case 'grapple':
    case 'breakFree':
    case 'loot':
    case 'give':
      return null;
    case 'switch': {
      if (order.stow === undefined && order.draw === undefined) {
        return 'Switch Equipment must stow or draw at least one item';
      }
      if (order.stow !== undefined && !carrier.held.some((i) => i.uid === order.stow)) {
        return 'Switch Equipment can only stow an item currently held';
      }
      if (order.draw !== undefined && !carrier.stowed.some((i) => i.uid === order.draw)) {
        return 'Switch Equipment can only draw an item currently stowed';
      }
      if (order.stow !== undefined && order.stow === order.draw) {
        return 'Cannot stow and draw the same item';
      }
      return null;
    }
  }
}

/** Deep-copy a stance so stored plans never share mutable preference arrays. */
export function cloneStance(stance: Stance): Stance {
  return {
    mode: stance.mode,
    reactions: stance.reactions.map((pref) => ({ ...pref })),
    defenses: stance.defenses.map((pref) => ({ ...pref })),
  };
}

/**
 * Drop stance preferences that no longer name a carried, usable item. Used at
 * the start of a new planning phase so a sticky stance survives lost gear.
 */
export function sanitizeStance(stance: Stance, carrier: StanceCarrier): Stance {
  const carried = [...carrier.held, ...carrier.stowed];
  return {
    mode: stance.mode,
    reactions: stance.reactions.filter((pref) => {
      if (pref.weaponUid === FIST_WEAPON_ID) {
        return (
          isUnarmed(carrier.held) &&
          pref.mode === FIST_PROFILE.mode &&
          pref.damageType === FIST_PROFILE.damageType
        );
      }
      const item = carried.find((i) => i.uid === pref.weaponUid);
      return (
        item !== undefined &&
        profilesForMode(item, pref.mode).some(
          (p) => p.mode === pref.mode && p.damageType === pref.damageType,
        )
      );
    }),
    defenses: stance.defenses.filter((pref) => {
      if (pref.kind === 'dodge') return true;
      const item = carried.find((i) => i.uid === pref.itemUid);
      return item !== undefined && canParryWith(item);
    }),
  };
}

export function validateOrders(orders: readonly Order[], carrier: PlanCarrier): string | null {
  const capacity = orderCapacity({ injuries: carrier.injuries ?? [] });
  if (capacity === 1) {
    // Punctured Organ only leaves one action. Two written orders are still
    // accepted (an activation already planned before the injury), never zero.
    if (orders.length < 1 || orders.length > 2) {
      return 'A soldier with a Punctured Organ may be given 1 or 2 orders';
    }
  } else if (orders.length !== 2) {
    return 'Every soldier must be given exactly 2 orders';
  }
  for (let i = 0; i < orders.length; i += 1) {
    const error = validateOrder(orders[i]!, carrier);
    if (error) {
      return `Order ${i + 1}: ${error}`;
    }
  }
  return null;
}

export interface SoldierOrders {
  readonly soldierId: string;
  readonly orders: readonly Order[];
}

/**
 * D63: within one player's plan, no two soldiers may name the same tile as
 * their final Move destination. Earlier legs of a two-Move route are
 * waypoints and may pass through or end on another soldier's destination.
 */
export function validateDistinctMoveDestinations(
  entries: readonly SoldierOrders[],
): string | null {
  const ownerByTile = new Map<TileId, string>();
  for (const { soldierId, orders } of entries) {
    let destination: TileId | null = null;
    for (let index = orders.length - 1; index >= 0; index -= 1) {
      const order = orders[index]!;
      if (order.kind === 'move') {
        destination = order.tile;
        break;
      }
    }
    if (destination === null) continue;
    const owner = ownerByTile.get(destination);
    if (owner !== undefined && owner !== soldierId) {
      return `Move destination ${destination} is already planned by another soldier`;
    }
    if (owner === undefined) ownerByTile.set(destination, soldierId);
  }
  return null;
}

export function orderSummary(order: Order): string {
  switch (order.kind) {
    case 'move':
      return `Move to tile ${order.tile}`;
    case 'switch': {
      const parts: string[] = [];
      if (order.stow) parts.push(`stow ${order.stow}`);
      if (order.draw) parts.push(`draw ${order.draw}`);
      return parts.length ? `Switch Equipment (${parts.join(', ')})` : 'Switch Equipment';
    }
    default:
      return ORDER_LABELS[order.kind];
  }
}
