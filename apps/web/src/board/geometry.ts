import {
  START_TILES,
  TILES,
  coordOf,
  type PlayerId,
  type TileId,
} from '@arena/engine';

/**
 * Pure board layout for the 2D arena.
 *
 * Geometry is derived from the engine's doubled coordinates (`coordOf`), so
 * the picture can never drift from the rules: flat-top hexes on five vertical
 * columns (4/5/6/5/4), column C half a hex higher than B and D, which are half
 * a hex higher than A and E. All measurements are in SVG units; the viewBox
 * scales them.
 *
 * The engine's coordinate grid has tile 10 at the top and Player 1 at the top
 * edge. The view orients the board for a human sitting at the bottom: with
 * `p1-bottom` the whole engine grid is rotated 180 degrees, which is exactly
 * the board's own symmetry (tile n maps to tile 25 - n).
 */

/** Circumradius of a hex (centre to vertex). */
export const HEX_RADIUS = 100;
/** Vertical distance between a flat-top hex's top and bottom edges. */
export const HEX_HEIGHT = Math.sqrt(3) * HEX_RADIUS;
/** Horizontal distance between adjacent column centres. */
export const COLUMN_STEP = 1.5 * HEX_RADIUS;
/** Vertical distance between adjacent doubled-coordinate levels. */
export const LEVEL_STEP = HEX_HEIGHT / 2;
/** Gap between neighbouring basins, leaving a raised ridge of slab. */
export const CELL_GAP = 3.4;
/** Slab margins around the hex cluster. */
export const SLAB_PAD_X = 94;
export const SLAB_PAD_Y = 106;
export const SLAB_RADIUS = 58;
/** Room outside the slab for its drop shadow. */
export const VIEW_BLEED = 56;
/** Distance from the slab edge to the engraved frame groove. */
export const SLAB_FRAME_INSET = 25;

export type BoardOrientation = 'p1-bottom' | 'p2-bottom';
export type HomeEdge = 'top' | 'bottom';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TileGeometry {
  readonly tile: TileId;
  readonly center: Point;
  /** Basin hexagon corners in board coordinates, clockwise from the east vertex. */
  readonly corners: readonly Point[];
  /** Basin hexagon as relative polygon points, for a group translated to `center`. */
  readonly points: string;
  /** Engine column index: 0 = A … 4 = E. */
  readonly column: number;
  /** Engine doubled-coordinate level (0..10, same parity as `column`). */
  readonly level: number;
  /** Player whose deployment zone contains this tile, if any. */
  readonly zone: PlayerId | null;
}

export interface BoardGeometry {
  readonly orientation: BoardOrientation;
  readonly width: number;
  readonly height: number;
  readonly slab: Rect;
  /** The engraved frame groove rectangle, inset from the slab. */
  readonly frame: Rect;
  /** Centre of the whole viewBox. */
  readonly center: Point;
  readonly tiles: readonly TileGeometry[];
  readonly byTile: ReadonlyMap<TileId, TileGeometry>;
  /** Edge of the board that is each player's home side (deployment, upright numerals). */
  readonly homeEdge: Readonly<Record<PlayerId, HomeEdge>>;
}

const ZONE_BY_TILE = new Map<TileId, PlayerId>();
for (const player of [0, 1] as const) {
  for (const tile of START_TILES[player]!) {
    if (!ZONE_BY_TILE.has(tile)) ZONE_BY_TILE.set(tile, player);
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Flat-top hexagon vertices, clockwise from the east vertex (screen y down).
 * Angles 0, 60, 120, 180, 240, 300 degrees give a horizontal top and bottom.
 */
export function hexCorners(radius: number): Point[] {
  const corners: Point[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i;
    corners.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
  }
  return corners;
}

/** Flat-top hexagon as an SVG `points` attribute, centred on the origin. */
export function hexPoints(radius: number): string {
  return roundCorners(hexCorners(radius))
    .map((p) => `${p.x},${p.y}`)
    .join(' ');
}

function roundCorners(corners: readonly Point[]): Point[] {
  return corners.map((p) => ({ x: round(p.x), y: round(p.y) }));
}

export function buildBoardGeometry(
  orientation: BoardOrientation = 'p1-bottom',
): BoardGeometry {
  const rotate = orientation === 'p1-bottom';

  // Engine doubled coordinates laid out as a flat-top pixel grid:
  // x = 1.5 R * col, y = (sqrt(3)/2) R * level. A 180 degree view rotation
  // simply negates both axes.
  const raw = TILES.map((tile) => {
    const { col, level } = coordOf(tile);
    const x = col * COLUMN_STEP;
    const y = level * LEVEL_STEP;
    return { tile, col, level, x: rotate ? -x : x, y: rotate ? -y : y };
  });

  const minX = Math.min(...raw.map((r) => r.x)) - HEX_RADIUS;
  const maxX = Math.max(...raw.map((r) => r.x)) + HEX_RADIUS;
  const minY = Math.min(...raw.map((r) => r.y)) - HEX_HEIGHT / 2;
  const maxY = Math.max(...raw.map((r) => r.y)) + HEX_HEIGHT / 2;

  const slabWidth = maxX - minX + 2 * SLAB_PAD_X;
  const slabHeight = maxY - minY + 2 * SLAB_PAD_Y;
  const width = slabWidth + 2 * VIEW_BLEED;
  const height = slabHeight + 2 * VIEW_BLEED;

  const slab: Rect = {
    x: VIEW_BLEED,
    y: VIEW_BLEED,
    width: slabWidth,
    height: slabHeight,
  };
  const frame: Rect = {
    x: slab.x + SLAB_FRAME_INSET,
    y: slab.y + SLAB_FRAME_INSET,
    width: slab.width - 2 * SLAB_FRAME_INSET,
    height: slab.height - 2 * SLAB_FRAME_INSET,
  };

  const shiftX = slab.x + SLAB_PAD_X - minX;
  const shiftY = slab.y + SLAB_PAD_Y - minY;

  const cellRadius = HEX_RADIUS - CELL_GAP;
  const localCorners = roundCorners(hexCorners(cellRadius));
  const points = localCorners.map((p) => `${p.x},${p.y}`).join(' ');

  const tiles: TileGeometry[] = raw.map((r) => {
    const center = { x: r.x + shiftX, y: r.y + shiftY };
    return {
      tile: r.tile,
      center,
      corners: localCorners.map((c) => ({ x: c.x + center.x, y: c.y + center.y })),
      points,
      column: r.col,
      level: r.level,
      zone: ZONE_BY_TILE.get(r.tile) ?? null,
    };
  });

  return {
    orientation,
    width,
    height,
    slab,
    frame,
    center: { x: width / 2, y: height / 2 },
    tiles,
    byTile: new Map(tiles.map((t) => [t.tile, t])),
    homeEdge:
      orientation === 'p1-bottom'
        ? { 0: 'bottom', 1: 'top' }
        : { 0: 'top', 1: 'bottom' },
  };
}
