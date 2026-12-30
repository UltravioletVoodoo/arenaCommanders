/**
 * Board geometry for Arena Commanders.
 *
 * The arena is 24 flat-top hexes arranged in five vertical columns. Every hex
 * prints its number twice, rotated 180 degrees, so both generals can read it
 * from their side of the table:
 *
 *     col:    A    B    C    D    E
 *             21   16   10    5    1
 *             22   17   11    6    2
 *             23   18   12    7    3
 *             24   19   13    8    4
 *                  20   14    9
 *                       15
 *
 * Column C sits half a hex higher than B and D; B and D sit half a hex higher
 * than A and E. Internally a tile is addressed by "doubled" coordinates
 * (col, level), where level counts half-hexes downwards and always has the
 * same parity as col. That keeps every neighbour offset an integer:
 *
 *     N  ( 0, -2)    NE (+1, -1)    SE (+1, +1)
 *     S  ( 0, +2)    SW (-1, +1)    NW (-1, -1)
 *
 * Two consequences worth knowing:
 *
 * - The board is symmetric under 180 degree rotation, which maps tile n to
 *   tile 25 - n. The two deployment zones are mirror images of each other.
 * - Vision is a 120-degree cone centred on the facing direction, with edge rays
 *   through the two flanking tiles. That makes sight an integer test rather
 *   than an angle comparison, so it is exact and free of floating point drift.
 */

export const TILE_COUNT = 24;

/** Tile numbers are 1..24. */
export type TileId = number;

export interface Coord {
  readonly col: number;
  readonly level: number;
}

/** Neighbour directions, clockwise starting at north. */
export type Direction = 0 | 1 | 2 | 3 | 4 | 5;

export const NORTH: Direction = 0;
export const NORTH_EAST: Direction = 1;
export const SOUTH_EAST: Direction = 2;
export const SOUTH: Direction = 3;
export const SOUTH_WEST: Direction = 4;
export const NORTH_WEST: Direction = 5;

/** Clockwise from north, in doubled coordinates. */
const DIRECTION_OFFSETS: readonly Coord[] = [
  { col: 0, level: -2 },
  { col: 1, level: -1 },
  { col: 1, level: 1 },
  { col: 0, level: 2 },
  { col: -1, level: 1 },
  { col: -1, level: -1 },
];

const DIRECTION_LIST: readonly Direction[] = [0, 1, 2, 3, 4, 5];

/** Column layout, top tile first, numbered downwards. */
const COLUMNS: readonly {
  col: number;
  firstTile: number;
  count: number;
  firstLevel: number;
}[] = [
  { col: 0, firstTile: 21, count: 4, firstLevel: 2 },
  { col: 1, firstTile: 16, count: 5, firstLevel: 1 },
  { col: 2, firstTile: 10, count: 6, firstLevel: 0 },
  { col: 3, firstTile: 5, count: 5, firstLevel: 1 },
  { col: 4, firstTile: 1, count: 4, firstLevel: 2 },
];

/** Deployment tiles: index 0 is Player 1, index 1 is Player 2. */
export const START_TILES: readonly (readonly TileId[])[] = [
  [5, 10, 11, 16],
  [9, 14, 15, 20],
];

const coordByTile = new Map<TileId, Coord>();
const tileByCoord = new Map<string, TileId>();
const neighbourByTile = new Map<TileId, TileId[]>();

for (const { col, firstTile, count, firstLevel } of COLUMNS) {
  for (let i = 0; i < count; i += 1) {
    const tile = firstTile + i;
    const coord = { col, level: firstLevel + i * 2 };
    coordByTile.set(tile, coord);
    tileByCoord.set(coordKey(coord), tile);
  }
}

export const TILES: readonly TileId[] = Array.from(
  { length: TILE_COUNT },
  (_, i) => i + 1,
);

function coordKey({ col, level }: Coord): string {
  return `${col},${level}`;
}

function coordOrNull(col: number, level: number): Coord | null {
  return tileByCoord.has(`${col},${level}`) ? { col, level } : null;
}

export function coordOf(tile: TileId): Coord {
  const coord = coordByTile.get(tile);
  if (!coord) {
    throw new RangeError(`Unknown tile ${tile}`);
  }
  return coord;
}

export function tileAt(col: number, level: number): TileId | undefined {
  return tileByCoord.get(`${col},${level}`);
}

export function isTile(value: number): value is TileId {
  return Number.isInteger(value) && coordByTile.has(value);
}

export function offset(tile: TileId, direction: Direction): TileId | undefined {
  const { col, level } = coordOf(tile);
  const delta = DIRECTION_OFFSETS[direction]!;
  return tileAt(col + delta.col, level + delta.level);
}

/** All on-board neighbours, clockwise from north. */
export function neighbours(tile: TileId): readonly TileId[] {
  const cached = neighbourByTile.get(tile);
  if (cached) {
    return cached;
  }
  const result: TileId[] = [];
  for (const direction of DIRECTION_LIST) {
    const next = offset(tile, direction);
    if (next !== undefined) {
      result.push(next);
    }
  }
  neighbourByTile.set(tile, result);
  return result;
}

export function areAdjacent(a: TileId, b: TileId): boolean {
  return neighbours(a).includes(b);
}

/** Facing from `from` to an adjacent tile `to`, or null when not a single step. */
export function stepDirection(from: TileId, to: TileId): Direction | null {
  const a = coordOf(from);
  const b = coordOf(to);
  const dcol = b.col - a.col;
  const dlevel = b.level - a.level;
  for (const direction of DIRECTION_LIST) {
    const delta = DIRECTION_OFFSETS[direction]!;
    if (delta.col === dcol && delta.level === dlevel) {
      return direction;
    }
  }
  return null;
}

/** 180 degree rotation: the two deployment zones map onto each other. */
export function mirrorTile(tile: TileId): TileId {
  return TILE_COUNT + 1 - tile;
}

interface Cube {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function cubeOf(tile: TileId): Cube {
  const { col, level } = coordOf(tile);
  const z = (level - col) / 2;
  return { x: col, y: -col - z, z };
}

function tileOfCube({ x, z }: Cube): TileId | undefined {
  // level = 2r + q, and z is r.
  return tileAt(x, 2 * z + x);
}

/** Hex distance in tiles. */
export function distance(a: TileId, b: TileId): number {
  const p = cubeOf(a);
  const q = cubeOf(b);
  return (
    (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z)) / 2
  );
}

/**
 * Sector weight of a tile offset for a given facing, up to a positive constant.
 *
 * Derived from flat-top pixel geometry: x = 1.5 * col, y = sqrt(3) * level / 2.
 * The dot product against a facing vector, scaled by 4, is
 * 9 * dcol * fcol + 3 * dlevel * flevel.
 */
function sectorWeight(dcol: number, dlevel: number, facing: Direction): number {
  const f = DIRECTION_OFFSETS[facing]!;
  return 9 * dcol * f.col + 3 * dlevel * f.level;
}

/**
 * The sectors a target falls into, seen from another tile. Usually one sector;
 * a target lying exactly on a boundary returns both adjacent sectors, which is
 * the "equally direct path" case the ranged rules resolve at random (D75).
 */
export function sectorsBetween(from: TileId, to: TileId): Direction[] {
  const a = coordOf(from);
  const b = coordOf(to);
  const dcol = b.col - a.col;
  const dlevel = b.level - a.level;
  if (dcol === 0 && dlevel === 0) {
    return [];
  }

  let best = Number.NEGATIVE_INFINITY;
  let result: Direction[] = [];
  for (const direction of DIRECTION_LIST) {
    const weight = sectorWeight(dcol, dlevel, direction);
    if (weight > best) {
      best = weight;
      result = [direction];
    } else if (weight === best) {
      result.push(direction);
    }
  }
  return result;
}

function wrapDirection(value: number): Direction {
  return (((value % 6) + 6) % 6) as Direction;
}

export interface Blindness {
  /** Blinded on the soldier's left: loses the leftmost sector of vision. */
  readonly left?: boolean;
  /** Blinded on the soldier's right: loses the rightmost sector of vision. */
  readonly right?: boolean;
}

export const NO_BLINDNESS: Blindness = {};

/**
 * The sectors a soldier can see. Uninjured soldiers see the three sectors in
 * front of them; the Blinded injury removes one of the outer two, at random.
 */
export function visionSectors(
  facing: Direction,
  blindness: Blindness = NO_BLINDNESS,
): Set<Direction> {
  const visible = new Set<Direction>([
    wrapDirection(facing - 1),
    facing,
    wrapDirection(facing + 1),
  ]);
  if (blindness.left) {
    visible.delete(wrapDirection(facing - 1));
  }
  if (blindness.right) {
    visible.delete(wrapDirection(facing + 1));
  }
  return visible;
}

/**
 * Whether `to` lies inside the 120-degree cone centred on `facing`, including
 * its edge rays. In screen-proportional coordinates a tile offset is
 * `u = (sqrt(3) * dcol, dlevel)`, so every facing vector has length 2. The
 * angle to the facing vector is at most 60 degrees iff
 * `dot >= 0` and `dot^2 >= |u|^2`, which is exact integer arithmetic.
 */
function withinVisionCone(from: TileId, facing: Direction, to: TileId): boolean {
  const a = coordOf(from);
  const b = coordOf(to);
  const dcol = b.col - a.col;
  const dlevel = b.level - a.level;
  const f = DIRECTION_OFFSETS[facing]!;
  const dot = 3 * dcol * f.col + dlevel * f.level;
  const lengthSquared = 3 * dcol * dcol + dlevel * dlevel;
  return dot >= 0 && dot * dot >= lengthSquared;
}

/**
 * Whether `from` can see `target`. The target must lie inside the 120-degree
 * cone centred on the facing direction, bounded by the rays through the two
 * flanking tiles, and every sector it belongs to must be visible (so Blinded
 * can clip one side, and a target on an internal sector boundary needs both
 * adjoining sectors).
 */
export function canSee(
  from: TileId,
  facing: Direction,
  target: TileId,
  blindness: Blindness = NO_BLINDNESS,
): boolean {
  if (from === target) {
    return true;
  }
  if (!withinVisionCone(from, facing, target)) {
    return false;
  }
  const visible = visionSectors(facing, blindness);
  const sectors = sectorsBetween(from, target);
  return sectors.length > 0 && sectors.every((sector) => visible.has(sector));
}

/** Every tile a soldier can see, excluding the tile they stand on. */
export function visibleTiles(
  from: TileId,
  facing: Direction,
  blindness: Blindness = NO_BLINDNESS,
): TileId[] {
  return TILES.filter((tile) => tile !== from && canSee(from, facing, tile, blindness));
}

function roundCube(x: number, y: number, z: number): Cube {
  let rx = Math.round(x);
  let ry = Math.round(y);
  let rz = Math.round(z);

  const dx = Math.abs(rx - x);
  const dy = Math.abs(ry - y);
  const dz = Math.abs(rz - z);

  // Re-derive the coordinate with the largest rounding error so the cube
  // constraint x + y + z = 0 holds. Ties resolve deterministically; callers
  // that need every tie variant use lineVariants().
  if (dx >= dy && dx >= dz) {
    rx = -ry - rz;
  } else if (dy >= dz) {
    ry = -rx - rz;
  } else {
    rz = -rx - ry;
  }
  return { x: rx, y: ry, z: rz };
}

/**
 * The tiles a straight line from `from` to `to` passes through, excluding
 * `from` and including `to`. Used for ranged attacks: soldiers standing on
 * these tiles can be hit instead of the intended target.
 */
export function line(from: TileId, to: TileId): TileId[] {
  return lineWithOffset(from, to, 0, 0);
}

function lineWithOffset(
  from: TileId,
  to: TileId,
  offsetX: number,
  offsetZ: number,
): TileId[] {
  const steps = distance(from, to);
  if (steps === 0) {
    return [];
  }

  const a = cubeOf(from);
  const b = cubeOf(to);
  const result: TileId[] = [];

  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t + offsetX * t;
    const z = a.z + (b.z - a.z) * t + offsetZ * t;
    const tile = tileOfCube(roundCube(x, -x - z, z));
    if (tile !== undefined && result[result.length - 1] !== tile) {
      result.push(tile);
    }
  }
  return result;
}

const TIE_BREAK_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1e-6, 0],
  [-1e-6, 0],
  [0, 1e-6],
  [0, -1e-6],
  [1e-6, 1e-6],
  [-1e-6, -1e-6],
  [1e-6, -1e-6],
  [-1e-6, 1e-6],
];

/**
 * Every equally-direct line between two tiles. Almost always one; when the
 * straight line runs exactly along a hex edge, there are two, and the ranged
 * rules choose one at random (D75).
 */
export function lineVariants(from: TileId, to: TileId): TileId[][] {
  const seen = new Map<string, TileId[]>();
  for (const [offsetX, offsetZ] of TIE_BREAK_OFFSETS) {
    const variant = lineWithOffset(from, to, offsetX, offsetZ);
    seen.set(variant.join(','), variant);
  }
  return [...seen.values()];
}

/** Soldiers standing strictly between two tiles on a straight line. */
export function tilesBetween(from: TileId, to: TileId): TileId[] {
  return line(from, to).slice(0, -1);
}

export { coordOrNull as tryCoord };
