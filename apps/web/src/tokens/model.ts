import { itemName, type Direction, type Item, type PlayerId, type TileId } from '@arena/engine';
import type { BoardOrientation } from '../board/geometry';
import type { SoldierStatusSnapshot } from '../soldiers/status';

export const TOKEN_VARIANTS = ['medallion', 'crest', 'miniature'] as const;
export type TokenVariant = (typeof TOKEN_VARIANTS)[number];

export const TOKEN_VARIANT_LABELS: Readonly<Record<TokenVariant, string>> = {
  medallion: 'Medallions',
  crest: 'Crests',
  miniature: 'Miniatures',
};

/** Presentation data for one soldier on the board. */
export interface TokenSoldier {
  readonly id: string;
  readonly owner: PlayerId;
  /** 0..3 renders as soldier A..D within the owner's roster. */
  readonly index: number;
  readonly tile: TileId;
  readonly facing: Direction;
  readonly held: readonly Item[];
  /** At-a-glance condition snapshot for the token badges. */
  readonly status?: SoldierStatusSnapshot;
}

const LETTERS = 'ABCDEFGH';

export function soldierLetter(index: number): string {
  return LETTERS[index] ?? '?';
}

export function soldierLabel(token: Pick<TokenSoldier, 'owner' | 'index'>): string {
  return `Player ${token.owner + 1} soldier ${soldierLetter(token.index)}`;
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
