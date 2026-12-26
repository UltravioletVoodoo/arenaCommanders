import { distance, type TileId } from './board';
import { carriedWeight, encumbranceFromWeight, handsUsed, meleeLengthOf, meleeReachOf, type Item } from './inventory';
import { DEATH_THRESHOLDS, INJURY_DEFS, type InjurySeverity } from './injuries';
import type { GameState, InjuryCard, InjuryKind, SoldierState } from './types';

/**
 * How a soldier is named in event log entries: the owning general followed by
 * the soldier's own name, since both generals may share default names.
 */
export function soldierLogLabel(soldier: Pick<SoldierState, 'owner' | 'name'>): string {
  return `Player ${soldier.owner + 1} ${soldier.name}`;
}

export function soldierById(state: GameState, id: string): SoldierState {
  const soldier = state.soldiers.find((s) => s.id === id);
  if (!soldier) {
    throw new Error(`Unknown soldier ${id}`);
  }
  return soldier;
}

export function livingSoldiers(state: GameState, owner?: 0 | 1): SoldierState[] {
  return state.soldiers.filter((s) => s.alive && (owner === undefined || s.owner === owner));
}

export function livingAt(state: GameState, tile: TileId): SoldierState | undefined {
  return state.soldiers.find((s) => s.alive && s.tile === tile);
}

type InjuryCarrier = { readonly injuries: readonly InjuryCard[] };

export function countInjury(soldier: InjuryCarrier, kind: InjuryKind): number {
  let count = 0;
  for (const card of soldier.injuries) {
    if (card.kind === kind) count += 1;
  }
  return count;
}

export function injurySeverityCounts(soldier: SoldierState): Record<InjurySeverity, number> {
  const counts: Record<InjurySeverity, number> = { minor: 0, major: 0, critical: 0 };
  for (const card of soldier.injuries) {
    counts[INJURY_DEFS[card.kind].severity] += 1;
  }
  return counts;
}

export function isDeadlyInjuryTotal(soldier: SoldierState): boolean {
  const counts = injurySeverityCounts(soldier);
  return (
    counts.minor >= DEATH_THRESHOLDS.minor ||
    counts.major >= DEATH_THRESHOLDS.major ||
    counts.critical >= DEATH_THRESHOLDS.critical
  );
}

/** Number of living victims currently held by this soldier's melee grapples. */
export function meleeGrappleCount(state: GameState, grapplerId: string): number {
  let count = 0;
  for (const s of state.soldiers) {
    if (s.alive && s.grapple && s.grapple.kind === 'melee' && s.grapple.grapplerId === grapplerId) {
      count += 1;
    }
  }
  return count;
}

/** Static hand capacity after arms lost and melee grapples occupying hands. */
export function handCapacity(state: GameState, soldier: SoldierState): number {
  return Math.max(0, 2 - soldier.armsLost - meleeGrappleCount(state, soldier.id));
}

export function freeHands(state: GameState, soldier: SoldierState): number {
  return Math.max(0, handCapacity(state, soldier) - handsUsed(soldier.held));
}

export function hasConcussion(soldier: SoldierState): boolean {
  return countInjury(soldier, 'concussed') > 0;
}

export function hasPuncturedOrgan(soldier: InjuryCarrier): boolean {
  return countInjury(soldier, 'puncturedOrgan') > 0;
}

/**
 * Orders a soldier may execute per turn. Punctured Organ never heals, so a
 * soldier carrying one plans a single order and there is nothing to choose.
 */
export function orderCapacity(soldier: InjuryCarrier): 1 | 2 {
  return hasPuncturedOrgan(soldier) ? 1 : 2;
}

export function isBleeding(soldier: SoldierState): boolean {
  return soldier.bleedingFromRound !== null;
}

/** Rolls 1..threshold miss, except a natural 20 always hits. */
export function missThreshold(soldier: SoldierState): number {
  return 1 + 7 * countInjury(soldier, 'fleshWound');
}

export function isAttackMiss(soldier: SoldierState, roll: number): boolean {
  if (roll === 1) return true;
  if (roll === 20) return false;
  return roll <= missThreshold(soldier);
}

export function impaledCount(soldier: SoldierState): number {
  return countInjury(soldier, 'impaled');
}

export function brokenLegCount(soldier: SoldierState): number {
  return countInjury(soldier, 'brokenLeg');
}

/** Weight-based encumbrance before Impaled. */
export function baseEncumbrance(soldier: SoldierState): number {
  return encumbranceFromWeight(carriedWeight(soldier));
}

/** Uncapped encumbrance level: weight level + Impaled count. */
export function encumbranceLevel(soldier: SoldierState): number {
  return baseEncumbrance(soldier) + impaledCount(soldier);
}

export function encumbranceSpeed(level: number): number {
  if (level <= 0) return 4;
  if (level === 1) return 3;
  if (level === 2) return 2;
  if (level === 3) return 1;
  return 0;
}

/** Encumbrance speed with Broken Leg applied (D28). */
export function movementSpeed(soldier: SoldierState): number {
  const base = encumbranceSpeed(encumbranceLevel(soldier));
  const legs = brokenLegCount(soldier);
  if (legs <= 0) return base;
  if (legs === 1) return Math.floor(base / 2);
  return 0;
}

/** A dodge d4 succeeds strictly above the encumbrance level. */
export function dodgeSucceeds(soldier: SoldierState, roll: number): boolean {
  return roll > encumbranceLevel(soldier);
}

export function canDodge(soldier: SoldierState): boolean {
  return soldier.grapple === null;
}

export function heldWeapons(soldier: SoldierState): Item[] {
  return soldier.held.filter((item) => item.kind === 'weapon');
}

export function heldMeleeWeapons(soldier: SoldierState): Item[] {
  return soldier.held.filter((item) => meleeReachOf(item) !== null);
}

export function hasMeleeWeapon(soldier: SoldierState): boolean {
  return heldMeleeWeapons(soldier).length > 0;
}

/** Longest held melee weapon length (Pre-Emptive comparison); 0 if none. */
export function effectiveMeleeLength(soldier: SoldierState): number {
  let best = 0;
  for (const item of soldier.held) {
    best = Math.max(best, meleeLengthOf(item));
  }
  return best;
}

/** Is `targetTile` in the reach of any melee weapon this soldier holds? */
export function isInMeleeReach(soldier: SoldierState, fromTile: TileId, targetTile: TileId): boolean {
  const dist = distance(fromTile, targetTile);
  for (const item of soldier.held) {
    const reach = meleeReachOf(item);
    if (reach !== null && dist === reach) {
      return true;
    }
  }
  return false;
}

/** Whether the soldier can make a melee attack against a target at `targetTile`. */
export function weaponCanReach(
  soldier: SoldierState,
  item: Item,
  fromTile: TileId,
  targetTile: TileId,
): boolean {
  const reach = meleeReachOf(item);
  if (reach === null) return false;
  return distance(fromTile, targetTile) === reach;
}

export function itemInHeld(soldier: SoldierState, uid: string): Item | undefined {
  return soldier.held.find((i) => i.uid === uid);
}

export function itemInStowed(soldier: SoldierState, uid: string): Item | undefined {
  return soldier.stowed.find((i) => i.uid === uid);
}

export function removeFromHeld(soldier: SoldierState, uid: string): Item | null {
  const idx = soldier.held.findIndex((i) => i.uid === uid);
  if (idx < 0) return null;
  return soldier.held.splice(idx, 1)[0] ?? null;
}

export function removeFromStowed(soldier: SoldierState, uid: string): Item | null {
  const idx = soldier.stowed.findIndex((i) => i.uid === uid);
  if (idx < 0) return null;
  return soldier.stowed.splice(idx, 1)[0] ?? null;
}

export function removeFromAnywhere(soldier: SoldierState, uid: string): Item | null {
  return removeFromHeld(soldier, uid) ?? removeFromStowed(soldier, uid);
}
