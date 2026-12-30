import { distance } from './board';
import { AMMO } from './data/tools';
import type { AmmunitionId } from './data/weapons';
import { fitsInHands, itemName, type Item } from './inventory';
import { preferHeldShield } from './orders';
import { roll } from './rng';
import { freeHands, soldierLogLabel } from './soldier';
import type { AttackRollTask, GameEvent, GameState, SoldierState, Task } from './types';

/* ------------------------------------------------------------------ */
/* RNG, events, and stack helpers                                      */
/* ------------------------------------------------------------------ */

/** Draw one die from the game's seeded RNG and advance its cursor. */
export function rollValue(state: GameState, sides: number): number {
  const rolled = roll({ seed: state.seed, cursor: state.cursor }, sides);
  state.cursor = rolled.state.cursor;
  return rolled.value;
}

/**
 * Pick one equally-direct blocker line for a distance attack. A single line
 * needs no roll; a tie consumes one seeded RNG draw so both peers and replays
 * choose the same line. Empty variants (melee/reaction) mean no blockers.
 */
export function pickBlockerVariant(
  state: GameState,
  variants: readonly (readonly string[])[],
): string[] {
  if (variants.length === 0) return [];
  if (variants.length === 1) return [...variants[0]!];
  const index = rollValue(state, variants.length) - 1;
  return [...variants[index]!];
}

/** Observes each event as it is emitted, with the live state at that moment. */
export type EventObserver = (event: GameEvent, state: GameState) => void;

let activeObserver: EventObserver | null = null;

/**
 * Run `fn` while notifying `observer` of every engine event in order. The
 * observer is a read-only side channel: rules, RNG and event content are
 * unchanged, and nesting restores the previous observer. Observers must not
 * mutate the state they are handed.
 */
export function withEventObserver<T>(observer: EventObserver | null, fn: () => T): T {
  const previous = activeObserver;
  activeObserver = observer;
  try {
    return fn();
  } finally {
    activeObserver = previous;
  }
}

export function emit(state: GameState, event: GameEvent): void {
  state.events.push(event);
  activeObserver?.(event, state);
}

export function topTask(state: GameState): Task {
  const top = state.stack[state.stack.length - 1];
  if (!top) {
    throw new Error('No active task');
  }
  return top;
}

export function replaceTop(state: GameState, task: Task): void {
  state.stack.pop();
  state.stack.push(task);
}

export function pushTask(state: GameState, task: Task): void {
  state.stack.push(task);
}

/* ------------------------------------------------------------------ */
/* Grapples                                                            */
/* ------------------------------------------------------------------ */

/** Drop melee grapples whose grappler is dead or no longer adjacent. */
export function cleanupGrapples(state: GameState): void {
  for (const victim of state.soldiers) {
    if (!victim.alive || !victim.grapple) continue;
    if (victim.grapple.kind !== 'melee') continue;
    const grapplerId = victim.grapple.grapplerId;
    const grappler = state.soldiers.find((s) => s.id === grapplerId);
    if (!grappler || !grappler.alive || distance(grappler.tile, victim.tile) !== 1) {
      victim.grapple = null;
      emit(state, {
        type: 'grappleEnded',
        targetId: victim.id,
        soldierId: grapplerId,
        text: `${soldierLogLabel(victim)} is no longer grappled`,
      });
    }
  }
}

/**
 * Kill a soldier: mark dead, drop everything they carried as loose equipment
 * on their tile, drop any bolas entangling them, and end every melee grapple
 * they sourced or were held by. Worn armour is unusable scrap and is not
 * dropped as loot.
 */
export function killSoldier(state: GameState, soldier: SoldierState, cause = 'injury'): void {
  if (!soldier.alive) return;
  soldier.alive = false;
  soldier.bleedingFromRound = null;
  soldier.reactionAvailable = false;
  const tile = soldier.tile;
  emit(state, {
    type: 'death',
    soldierId: soldier.id,
    tile,
    cause,
    notable: true,
    text: `${soldierLogLabel(soldier)} dies`,
  });

  const carried = [...soldier.held, ...soldier.stowed];
  soldier.held = [];
  soldier.stowed = [];
  for (const item of carried) {
    state.groundItems.push({ tile, item });
    emit(state, {
      type: 'itemDropped',
      soldierId: soldier.id,
      item: item.uid,
      tile,
      text: `${soldierLogLabel(soldier)} drops ${itemName(item)}`,
    });
  }
  const ammoTypes: readonly AmmunitionId[] = ['arrow', 'bullet'];
  for (const ammo of ammoTypes) {
    const count = soldier.ammo[ammo];
    if (count <= 0) continue;
    soldier.ammo[ammo] = 0;
    const existing = state.groundAmmo.findIndex(
      (pile) => pile.tile === tile && pile.ammo === ammo,
    );
    if (existing >= 0) {
      const pile = state.groundAmmo[existing]!;
      state.groundAmmo[existing] = { ...pile, count: pile.count + count };
    } else {
      state.groundAmmo.push({ tile, ammo, count });
    }
    emit(state, {
      type: 'itemDropped',
      soldierId: soldier.id,
      tile,
      text: `${soldierLogLabel(soldier)} drops ${count} ${AMMO[ammo].name}`,
    });
  }

  const grapple = soldier.grapple;
  if (grapple && grapple.kind === 'bolas') {
    state.groundItems.push({ tile: soldier.tile, item: grapple.bolas });
    emit(state, {
      type: 'itemDropped',
      tile: soldier.tile,
      item: grapple.bolas.uid,
      text: `${itemName(grapple.bolas)} falls from ${soldierLogLabel(soldier)}`,
    });
  }
  soldier.grapple = null;

  for (const other of state.soldiers) {
    if (
      other.alive &&
      other.grapple &&
      other.grapple.kind === 'melee' &&
      other.grapple.grapplerId === soldier.id
    ) {
      other.grapple = null;
      emit(state, {
        type: 'grappleEnded',
        targetId: other.id,
        soldierId: soldier.id,
        text: `${soldierLogLabel(other)} is released as ${soldierLogLabel(soldier)} falls`,
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Items                                                               */
/* ------------------------------------------------------------------ */

/** Put an item in a soldier's hand if it fits and they want to draw it, else stow it. */
export function placeReceivedItem(
  state: GameState,
  receiver: SoldierState,
  item: Item,
  want: 'stow' | 'draw',
): 'stow' | 'draw' {
  if (want === 'draw' && fitsInHands(receiver.held, item, freeHands(state, receiver))) {
    receiver.held.push(item);
    preferHeldShield(receiver, item);
    return 'draw';
  }
  receiver.stowed.push(item);
  return 'stow';
}

/** A thrown weapon in flight (or just landed short) becomes a ground item. */
export function finishThrown(state: GameState, task: AttackRollTask): void {
  if (!task.thrownItem) return;
  const tile = task.landingTile;
  if (tile !== null) {
    state.groundItems.push({ tile, item: task.thrownItem });
    emit(state, {
      type: 'weaponLanded',
      tile,
      item: task.thrownItem.uid,
      text: `${itemName(task.thrownItem)} lands on tile ${tile}`,
    });
  }
}
