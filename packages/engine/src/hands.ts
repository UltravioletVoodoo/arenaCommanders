import { itemHands, type HandItem } from './inventory';
import type { ArmSide } from './types';

/** Where held equipment sits before any grapples are added. */
export interface HeldArmLayout<T extends HandItem = HandItem> {
  readonly left: T | null;
  readonly right: T | null;
  /** A two-handed item occupies both sides, so `left` and `right` stay null. */
  readonly twoHanded: T | null;
}

/** Where held equipment and melee grapples sit, side by side. */
export interface ArmLayout<T extends HandItem = HandItem> extends HeldArmLayout<T> {
  readonly grapples: Readonly<Record<ArmSide, string | null>>;
}

/** Tools guard the off hand; everything else defaults to the main hand. */
function prefersLeft(item: HandItem): boolean {
  return item.kind === 'tool' && (item.id === 'shield' || item.id === 'bolas');
}

function otherSide(side: ArmSide): ArmSide {
  return side === 'left' ? 'right' : 'left';
}

/**
 * Assign held equipment to left and right arms.
 *
 * One-handed items take their preferred side first and the opposite side when
 * both prefer the same one. A two-handed item occupies both. Once an arm is
 * gone, every legal one-handed item sits in the surviving arm regardless of
 * its usual preference.
 */
export function heldArmLayout<T extends HandItem>(
  held: readonly T[],
  lostArm: ArmSide | null = null,
): HeldArmLayout<T> {
  if (lostArm) {
    const survivor = otherSide(lostArm);
    const item = held.find((candidate) => itemHands(candidate) === 1) ?? null;
    return {
      left: survivor === 'left' ? item : null,
      right: survivor === 'right' ? item : null,
      twoHanded: null,
    };
  }

  const twoHanded = held.find((item) => itemHands(item) === 2) ?? null;
  if (twoHanded) {
    return { left: null, right: null, twoHanded };
  }

  let left: T | null = null;
  let right: T | null = null;
  for (const item of held) {
    if (itemHands(item) !== 1) continue;
    const preferred: ArmSide = prefersLeft(item) ? 'left' : 'right';
    const other = otherSide(preferred);
    if (preferred === 'left' && !left) left = item;
    else if (preferred === 'right' && !right) right = item;
    else if (!left) left = item;
    else if (!right) right = item;
  }
  return { left, right, twoHanded: null };
}

/**
 * Complete arm layout including the arms maintaining melee grapples. Grapple
 * victims fill empty arms after held equipment, left first while both exist.
 */
export function armLayout<T extends HandItem>(
  held: readonly T[],
  lostArm: ArmSide | null,
  grappleVictims: readonly string[] = [],
): ArmLayout<T> {
  const items = heldArmLayout(held, lostArm);
  const occupied: Record<ArmSide, boolean> = {
    left: items.twoHanded !== null || items.left !== null,
    right: items.twoHanded !== null || items.right !== null,
  };
  const candidates: ArmSide[] = lostArm ? [otherSide(lostArm)] : ['left', 'right'];
  const grapples: Record<ArmSide, string | null> = { left: null, right: null };
  let next = 0;
  for (const victimId of grappleVictims) {
    while (next < candidates.length && occupied[candidates[next]!]) next += 1;
    if (next >= candidates.length) break;
    const side = candidates[next]!;
    grapples[side] = victimId;
    occupied[side] = true;
  }
  return { ...items, grapples };
}
