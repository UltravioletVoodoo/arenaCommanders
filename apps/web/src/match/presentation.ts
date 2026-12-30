import {
  ORDER_LABELS,
  itemName,
  soldierLogLabel,
  type Direction,
  type GameEvent,
  type GameState,
  type Item,
  type Order,
  type SoldierState,
} from '@arena/engine';
import { soldierDisplayName } from '../tokens/model';

export interface ItemHolder {
  readonly held: readonly Item[];
  readonly stowed: readonly Item[];
}

/** Strip tile numbers from player-facing text (D1). */
export function hideTileNumbers(text: string): string {
  const numbers = String.raw`\d+(?:\s*(?:,|and|or|-|–|to)\s*\d+)*`;
  return text
    .replace(new RegExp(String.raw`\s+to\s+tiles?\s+${numbers}`, 'gi'), ' to a tile')
    .replace(new RegExp(String.raw`\btiles?\s+${numbers}`, 'gi'), 'a tile');
}

export function itemNameForUid(holder: ItemHolder | undefined, uid: string): string | null {
  if (!holder) return null;
  const item = [...holder.held, ...holder.stowed].find((entry) => entry.uid === uid);
  return item ? itemName(item) : null;
}

/** Player-facing order label: no tile numbers and item names instead of uids. */
export function describeOrder(order: Order, holder?: ItemHolder): string {
  switch (order.kind) {
    case 'move':
      return ORDER_LABELS.move;
    case 'switch': {
      const parts: string[] = [];
      if (order.stow !== undefined) {
        parts.push(`stow ${itemNameForUid(holder, order.stow) ?? 'item'}`);
      }
      if (order.draw !== undefined) {
        parts.push(`draw ${itemNameForUid(holder, order.draw) ?? 'item'}`);
      }
      return parts.length > 0
        ? `${ORDER_LABELS.switch} (${parts.join(', ')})`
        : ORDER_LABELS.switch;
    }
    default:
      return ORDER_LABELS[order.kind];
  }
}

function humanizeEventType(type: string): string {
  const spaced = type.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const ITEM_UID_PATTERN = /\bp\d+-s\d+-[a-z]\d+\b/g;

/** Find an item's display name anywhere it still exists in the live state. */
function itemNameAnywhere(state: GameState, uid: string): string | null {
  for (const soldier of state.soldiers) {
    const found = itemNameForUid(soldier, uid);
    if (found !== null) return found;
  }
  const ground = state.groundItems.find((entry) => entry.item.uid === uid);
  return ground ? itemName(ground.item) : null;
}

/** Replace raw engine item uids with readable item names. */
function replaceItemUids(text: string, state: GameState): string {
  return text.replace(ITEM_UID_PATTERN, (uid) => itemNameAnywhere(state, uid) ?? 'item');
}

/** Player-facing event text, hiding tile numbers (D1) and showing revealed seeds (D8). */
export function eventText(event: GameEvent, state?: GameState): string {
  let text: string;

  if (event.type === 'ordersRevealed' && state && event.soldierId !== undefined) {
    const soldier = state.soldiers.find((entry) => entry.id === event.soldierId);
    if (soldier?.orders) {
      const [first, second] = soldier.orders;
      text = `${soldierLogLabel(soldier)}: ${describeOrder(first, soldier)}, then ${describeOrder(second, soldier)}`;
    } else {
      text = event.text ?? '';
    }
  } else {
    text = event.text ?? humanizeEventType(event.type);
  }

  let clean = hideTileNumbers(text);
  if (state && event.type === 'ordersRevealed') {
    clean = replaceItemUids(clean, state);
  }
  if (event.type === 'seedRevealed' && typeof event.value === 'number') {
    clean += ` (seed ${event.value})`;
  }
  return clean;
}

export const DIRECTION_LABELS: Readonly<Record<Direction, string>> = {
  0: 'North',
  1: 'North-east',
  2: 'South-east',
  3: 'South',
  4: 'South-west',
  5: 'North-west',
};

export function directionLabel(direction: Direction): string {
  return DIRECTION_LABELS[direction];
}

export function soldierShortLabel(
  soldier: Pick<SoldierState, 'owner' | 'index' | 'name'>,
): string {
  return `Player ${soldier.owner + 1} ${soldierDisplayName(soldier)}`;
}

export function soldierPromptLabel(state: GameState, soldierId: string): string {
  const soldier = state.soldiers.find((entry) => entry.id === soldierId);
  if (!soldier) return soldierId;
  const held = soldier.held.map((item) => itemName(item));
  return `${soldierShortLabel(soldier)} · ${held.length > 0 ? held.join(' + ') : 'unarmed'}`;
}
