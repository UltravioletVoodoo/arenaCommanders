import { itemName, type ArmSide, type ArmorId, type Direction, type Item, type PlayerId, type TileId } from '@arena/engine';
import type { BoardOrientation } from '../board/geometry';
import type { SoldierStatusSnapshot } from '../soldiers/status';

/** Presentation data for one soldier on the board. */
export interface TokenSoldier {
  readonly id: string;
  readonly owner: PlayerId;
  /** Roster slot index; used only as a fallback number when the name is blank. */
  readonly index: number;
  /** The soldier's display name, shown on the token and in labels. */
  readonly name?: string;
  readonly tile: TileId;
  readonly facing: Direction;
  readonly held: readonly Item[];
  /** Worn armour, lightest first; broken layers have already left the stack. */
  readonly armor: readonly ArmorId[];
  /** The side of a severed arm, when the soldier has lost one. */
  readonly lostArm?: ArmSide | null;
  /** At-a-glance condition snapshot for the token badges. */
  readonly status?: SoldierStatusSnapshot;
}

const LETTERS = 'ABCDEFGH';

export function soldierLetter(index: number): string {
  return LETTERS[index] ?? '?';
}

/** Player-facing soldier name, falling back to a numbered soldier when blank. */
export function soldierDisplayName(token: Pick<TokenSoldier, 'index' | 'name'>): string {
  const name = token.name?.trim();
  return name && name.length > 0 ? name : `Soldier ${token.index + 1}`;
}

export function soldierLabel(
  token: Pick<TokenSoldier, 'owner' | 'index' | 'name'>,
): string {
  return `Player ${token.owner + 1} ${soldierDisplayName(token)}`;
}

/**
 * Screen rotation in degrees clockwise from "up" for a token facing. The
 * engine grid is unrotated in `p2-bottom`; `p1-bottom` rotates the board 180°.
 */
export function facingAngleDeg(facing: Direction, orientation: BoardOrientation): number {
  return (facing * 60 + (orientation === 'p1-bottom' ? 180 : 0)) % 360;
}

export function heldItemNames(token: Pick<TokenSoldier, 'held'>): string[] {
  return token.held.map((item) => itemName(item));
}
