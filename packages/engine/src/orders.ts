import { isTile, type Direction, type TileId } from './board';
import {
  FIST_PROFILE,
  FIST_WEAPON_ID,
  canParryWith,
  handsUsed,
  isBolas,
  isShield,
  isUnarmed,
  itemName,
  profileAllowsDamageType,
  profilesForMode,
  reactionPreferenceKey,
  type Item,
} from './inventory';
import { orderCapacity } from './soldier';
import type {
  InjuryCard,
  ReactionAttackPreference,
  SoldierState,
  Stance,
} from './types';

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
  readonly held: readonly Item[];
  readonly stowed: readonly Item[];
  readonly injuries?: readonly InjuryCard[];
}

export interface OrderValidationContext {
  /** Which order slot this order occupies in the written plan. */
  readonly slot: 0 | 1;
  /** The plan's first order, when validating the second slot. */
  readonly firstOrder?: Order;
}

/** Whether held equipment occupies both of the soldier's hands. */
export function handsFull(carrier: Pick<PlanCarrier, 'held'>): boolean {
  return handsUsed(carrier.held) >= 2;
}

/**
 * Whether a first order can free a hand before the second order executes:
 * Attack may throw a held weapon, and Switch Equipment may stow one.
 */
function firstOrderFreesHand(order: Order | undefined): boolean {
  return (
    order !== undefined &&
    (order.kind === 'attack' || (order.kind === 'switch' && order.stow !== undefined))
  );
}

/**
 * Whether a Grapple order can be planned in `slot`. Throwing a held bolas
 * needs no free hand, so a bolas carrier can always plan Grapple. Otherwise a
 * soldier whose held equipment fills both hands needs an earlier Attack or
 * stow to free one for a melee grapple.
 */
export function canPlanGrapple(
  carrier: Pick<PlanCarrier, 'held'>,
  slot: 0 | 1,
  firstOrder?: Order,
): boolean {
  if (!handsFull(carrier)) return true;
  if (carrier.held.some(isBolas)) return true;
  return slot === 1 && firstOrderFreesHand(firstOrder);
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
      (p) => p.mode === pref.mode && profileAllowsDamageType(p, pref.damageType),
    );
    if (!profile) {
      return `Reaction weapon ${pref.weaponUid} cannot make a ${pref.mode} ${pref.damageType ?? 'automatic'} attack`;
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
export function validateOrder(
  order: Order,
  carrier: PlanCarrier,
  context: OrderValidationContext = { slot: 0 },
): string | null {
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
    case 'breakFree':
    case 'loot':
    case 'give':
      return null;
    case 'grapple':
      return canPlanGrapple(carrier, context.slot, context.firstOrder)
        ? null
        : 'Grapple requires a free hand; both hands are full unless the first order is Attack or stows an item';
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
 * When a shield enters a soldier's hands (drawn or picked up mid-battle), move
 * parrying with it to the top of the defensive priority so the stance switches
 * to the shield, keeping other preferences as fallbacks.
 */
export function preferHeldShield(soldier: SoldierState, item: Item): void {
  if (!isShield(item)) return;
  const defenses = soldier.stance.defenses;
  const first = defenses[0];
  if (first?.kind === 'parry' && first.itemUid === item.uid) return;
  soldier.stance = {
    ...soldier.stance,
    defenses: [
      { kind: 'parry', itemUid: item.uid },
      ...defenses.filter(
        (preference) =>
          preference.kind !== 'parry' || preference.itemUid !== item.uid,
      ),
    ],
  };
}

/**
 * Drop stance preferences that no longer name a carried, usable item. Used at
 * the start of a new planning phase so a sticky stance survives lost gear.
 */
export function sanitizeStance(stance: Stance, carrier: StanceCarrier): Stance {
  const carried = [...carrier.held, ...carrier.stowed];
  const reactions: ReactionAttackPreference[] = [];
  const seenReactions = new Set<string>();
  for (const pref of stance.reactions) {
    let resolved: ReactionAttackPreference | null = null;
    if (pref.weaponUid === FIST_WEAPON_ID) {
      if (
        isUnarmed(carrier.held) &&
        pref.mode === FIST_PROFILE.mode &&
        pref.damageType === FIST_PROFILE.damageType
      ) {
        resolved = {
          weaponUid: FIST_PROFILE.weaponUid,
          mode: FIST_PROFILE.mode,
          damageType: FIST_PROFILE.damageType,
        };
      }
    } else {
      const item = carried.find((i) => i.uid === pref.weaponUid);
      const profile =
        item === undefined
          ? undefined
          : profilesForMode(item, pref.mode).find(
              (candidate) =>
                candidate.mode === pref.mode &&
                profileAllowsDamageType(candidate, pref.damageType),
            );
      if (item && profile) {
        resolved = {
          weaponUid: item.uid,
          mode: profile.mode,
          damageType: profile.versatile ? null : profile.damageType,
        };
      }
    }
    if (!resolved) continue;
    const key = reactionPreferenceKey(resolved);
    if (seenReactions.has(key)) continue;
    seenReactions.add(key);
    reactions.push(resolved);
  }
  return {
    mode: stance.mode,
    reactions,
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
    const error = validateOrder(orders[i]!, carrier, {
      slot: i === 0 ? 0 : 1,
      ...(i > 0 && orders[0] !== undefined ? { firstOrder: orders[0] } : {}),
    });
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
