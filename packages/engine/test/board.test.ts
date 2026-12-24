import { describe, expect, it } from 'vitest';
import {
  NORTH,
  NORTH_EAST,
  NORTH_WEST,
  SOUTH,
  SOUTH_EAST,
  SOUTH_WEST,
  START_TILES,
  TILES,
  TILE_COUNT,
  areAdjacent,
  canSee,
  coordOf,
  distance,
  line,
  lineVariants,
  mirrorTile,
  neighbours,
  sectorsBetween,
  tilesBetween,
  visibleTiles,
  visionSectors,
  type Direction,
} from '../src/board';

const DIRECTION_LIST: readonly Direction[] = [0, 1, 2, 3, 4, 5];

function sorted(tiles: readonly number[]): number[] {
  return [...tiles].sort((a, b) => a - b);
}

describe('tile table', () => {
  it('has 24 tiles, each with a unique coordinate', () => {
    expect(TILES).toHaveLength(TILE_COUNT);
    const keys = new Set(TILES.map((tile) => {
      const { col, level } = coordOf(tile);
      return `${col},${level}`;
    }));
    expect(keys.size).toBe(TILE_COUNT);
  });

  it('keeps level parity aligned with column, so offsets stay integral', () => {
    for (const tile of TILES) {
      const { col, level } = coordOf(tile);
      expect(Math.abs((level - col) % 2)).toBe(0);
    }
  });

  it('places the columns exactly as printed on the board', () => {
    expect(coordOf(10)).toEqual({ col: 2, level: 0 });
    expect(coordOf(11)).toEqual({ col: 2, level: 2 });
    expect(coordOf(15)).toEqual({ col: 2, level: 10 });
    expect(coordOf(5)).toEqual({ col: 3, level: 1 });
    expect(coordOf(16)).toEqual({ col: 1, level: 1 });
    expect(coordOf(1)).toEqual({ col: 4, level: 2 });
    expect(coordOf(21)).toEqual({ col: 0, level: 2 });
  });
});

describe('symmetry', () => {
  it('maps tile n to tile 25 - n under 180 degree rotation', () => {
    for (const tile of TILES) {
      expect(mirrorTile(tile)).toBe(25 - tile);
      expect(mirrorTile(mirrorTile(tile))).toBe(tile);
    }
  });

  it('rotates coordinates with the tile numbers', () => {
    for (const tile of TILES) {
      const from = coordOf(tile);
      const to = coordOf(mirrorTile(tile));
      expect(to.col).toBe(4 - from.col);
      expect(to.level).toBe(10 - from.level);
    }
  });

  it('makes the two deployment zones mirror images', () => {
    const playerOne = sorted(START_TILES[0]!);
    const mirrored = sorted(START_TILES[0]!.map(mirrorTile));
    expect(mirrored).toEqual(sorted(START_TILES[1]!));
    expect(playerOne).toEqual([5, 10, 11, 16]);
    expect(sorted(START_TILES[1]!)).toEqual([9, 14, 15, 20]);
  });
});

describe('adjacency', () => {
  it('is symmetric and never includes the tile itself', () => {
    for (const tile of TILES) {
      for (const neighbour of neighbours(tile)) {
        expect(neighbour).not.toBe(tile);
        expect(areAdjacent(neighbour, tile)).toBe(true);
      }
    }
  });

  it('gives the expected neighbourhoods', () => {
    expect(sorted(neighbours(11))).toEqual([5, 6, 10, 12, 16, 17]);
    expect(sorted(neighbours(10))).toEqual([5, 11, 16]);
    expect(sorted(neighbours(1))).toEqual([2, 5, 6]);
    expect(sorted(neighbours(7))).toEqual([2, 3, 6, 8, 12, 13]);
  });

  it('gives interior tiles six neighbours and corners three', () => {
    for (const tile of TILES) {
      const degree = neighbours(tile).length;
      expect(degree).toBeGreaterThanOrEqual(3);
      expect(degree).toBeLessThanOrEqual(6);
    }
    expect(neighbours(11)).toHaveLength(6);
    expect(neighbours(1)).toHaveLength(3);
    expect(neighbours(15)).toHaveLength(3);
    expect(neighbours(21)).toHaveLength(3);
    expect(neighbours(4)).toHaveLength(3);
  });

  it('keeps the deployment formations together', () => {
    // Player 1's T-shape: 11 in the middle, 10 / 5 / 16 around it.
    expect(areAdjacent(11, 10)).toBe(true);
    expect(areAdjacent(11, 5)).toBe(true);
    expect(areAdjacent(11, 16)).toBe(true);
    expect(areAdjacent(5, 16)).toBe(false);

    // Player 2's mirror: 14 in the middle, 15 / 9 / 20 around it.
    expect(areAdjacent(14, 15)).toBe(true);
    expect(areAdjacent(14, 9)).toBe(true);
    expect(areAdjacent(14, 20)).toBe(true);
    expect(areAdjacent(9, 20)).toBe(false);
  });
});

describe('distance', () => {
  it('is zero only for the same tile', () => {
    for (const tile of TILES) {
      expect(distance(tile, tile)).toBe(0);
    }
  });

  it('is one for adjacent tiles', () => {
    for (const tile of TILES) {
      for (const neighbour of neighbours(tile)) {
        expect(distance(tile, neighbour)).toBe(1);
      }
    }
  });

  it('matches hand-checked values', () => {
    expect(distance(10, 11)).toBe(1);
    expect(distance(10, 6)).toBe(2);
    expect(distance(5, 16)).toBe(2);
    expect(distance(11, 14)).toBe(3);
    expect(distance(1, 24)).toBe(5);
  });

  it('is symmetric', () => {
    for (const a of TILES) {
      for (const b of TILES) {
        expect(distance(a, b)).toBe(distance(b, a));
      }
    }
  });
});

describe('sectors', () => {
  it('classifies the tiles around 11', () => {
    expect(sectorsBetween(11, 10)).toEqual([NORTH]);
    expect(sectorsBetween(11, 5)).toEqual([NORTH_EAST]);
    expect(sectorsBetween(11, 6)).toEqual([SOUTH_EAST]);
    expect(sectorsBetween(11, 12)).toEqual([SOUTH]);
    expect(sectorsBetween(11, 17)).toEqual([SOUTH_WEST]);
    expect(sectorsBetween(11, 16)).toEqual([NORTH_WEST]);
  });

  it('reports both sectors for a tile exactly on a boundary', () => {
    expect(sorted(sectorsBetween(10, 6))).toEqual(sorted([SOUTH_EAST, SOUTH]));
  });

  it('is opposite when reversed', () => {
    for (const a of TILES) {
      for (const b of TILES) {
        if (a === b) continue;
        const forward = sectorsBetween(a, b);
        const backward = sectorsBetween(b, a);
        expect(sorted(backward)).toEqual(
          sorted(forward.map((d) => ((d + 3) % 6) as Direction)),
        );
      }
    }
  });
});

describe('vision', () => {
  it('sees the three front sectors and nothing behind', () => {
    expect(canSee(11, NORTH, 10)).toBe(true);
    expect(canSee(11, NORTH, 16)).toBe(true);
    expect(canSee(11, NORTH, 5)).toBe(true);

    expect(canSee(11, NORTH, 12)).toBe(false);
    expect(canSee(11, NORTH, 6)).toBe(false);
    expect(canSee(11, NORTH, 17)).toBe(false);
  });

  it('sees the whole half plane out to the board edge', () => {
    // Directly south of 11, all the way down the middle column.
    expect(canSee(11, SOUTH, 12)).toBe(true);
    expect(canSee(11, SOUTH, 13)).toBe(true);
    expect(canSee(11, SOUTH, 14)).toBe(true);
    expect(canSee(11, SOUTH, 15)).toBe(true);
  });

  it('sees a 120-degree cone bounded by the rays through the flanking tiles', () => {
    // From 11 facing 6 (south-east), the flanking tiles are 5 and 12. The
    // right edge runs through 12 and continues down the C column; 19 lies
    // just beyond that edge.
    expect(sorted(sectorsBetween(11, 5))).toEqual([NORTH_EAST]);
    expect(sorted(sectorsBetween(11, 12))).toEqual([SOUTH]);
    expect(canSee(11, SOUTH_EAST, 5)).toBe(true);
    expect(canSee(11, SOUTH_EAST, 12)).toBe(true);
    expect(canSee(11, SOUTH_EAST, 13)).toBe(true);
    expect(canSee(11, SOUTH_EAST, 14)).toBe(true);
    expect(canSee(11, SOUTH_EAST, 19)).toBe(false);
    expect(canSee(11, SOUTH_EAST, 18)).toBe(false);

    // Mirror under the board's 180-degree symmetry: 14 facing 19 (north-west)
    // is the mirror of 11 facing 6, and 6 is the mirror of 19.
    expect(mirrorTile(11)).toBe(14);
    expect(mirrorTile(19)).toBe(6);
    expect(canSee(14, NORTH_WEST, 19)).toBe(true);
    expect(canSee(14, NORTH_WEST, 6)).toBe(false);
  });

  it('treats boundary tiles as visible only when both adjoining sectors are visible', () => {
    // 6 sits exactly on the SE/S boundary as seen from 10.
    expect(canSee(10, SOUTH, 6)).toBe(true);
    expect(canSee(10, SOUTH_EAST, 6)).toBe(true);
    // Facing NE, sector S is outside the cone, so the shared boundary is unseen.
    expect(canSee(10, NORTH_EAST, 6)).toBe(false);
    expect(canSee(10, NORTH_WEST, 6)).toBe(false);
    expect(canSee(10, NORTH, 6)).toBe(false);

    // From 13 facing north, 6 is on the internal N/NE boundary and both
    // sectors are visible. Tiles 3 and 23 sit on the outer cone edges, where
    // only one adjoining sector is visible, so they are outside vision.
    expect(sorted(sectorsBetween(13, 6))).toEqual(sorted([NORTH, NORTH_EAST]));
    expect(canSee(13, NORTH, 6)).toBe(true);
    expect(sorted(sectorsBetween(13, 3))).toEqual(sorted([NORTH_EAST, SOUTH_EAST]));
    expect(canSee(13, NORTH, 3)).toBe(false);
    expect(sorted(sectorsBetween(13, 23))).toEqual(sorted([SOUTH_WEST, NORTH_WEST]));
    expect(canSee(13, NORTH, 23)).toBe(false);
  });

  it('loses one outer sector per Blinded injury', () => {
    expect(visionSectors(NORTH)).toEqual(new Set([NORTH_WEST, NORTH, NORTH_EAST]));
    expect(visionSectors(NORTH, { right: true })).toEqual(new Set([NORTH_WEST, NORTH]));
    expect(visionSectors(NORTH, { left: true })).toEqual(new Set([NORTH, NORTH_EAST]));
    expect(visionSectors(NORTH, { left: true, right: true })).toEqual(new Set([NORTH]));

    expect(canSee(11, NORTH, 5, { right: true })).toBe(false);
    expect(canSee(11, NORTH, 16, { right: true })).toBe(true);
    expect(canSee(11, NORTH, 16, { left: true })).toBe(false);
    expect(canSee(11, NORTH, 10, { left: true, right: true })).toBe(true);
    expect(canSee(11, NORTH, 5, { left: true, right: true })).toBe(false);
  });

  it('never sees the tile behind a soldier', () => {
    for (const tile of TILES) {
      for (const facing of DIRECTION_LIST) {
        const behind = (facing + 3) % 6;
        const backwards = neighbours(tile).filter(
          (n) => sectorsBetween(tile, n).includes(behind as Direction),
        );
        for (const target of backwards) {
          expect(canSee(tile, facing, target)).toBe(false);
        }
      }
    }
  });

  it('is rotationally symmetric', () => {
    for (const tile of TILES) {
      for (const facing of DIRECTION_LIST) {
        const rotatedFacing = ((facing + 3) % 6) as Direction;
        for (const target of TILES) {
          expect(canSee(tile, facing, target)).toBe(
            canSee(mirrorTile(tile), rotatedFacing, mirrorTile(target)),
          );
        }
      }
    }
  });

  it('returns every tile it can see', () => {
    const seen = visibleTiles(11, NORTH);
    expect(seen).not.toContain(11);
    for (const tile of seen) {
      expect(canSee(11, NORTH, tile)).toBe(true);
    }
    for (const tile of TILES) {
      if (tile !== 11) {
        expect(seen.includes(tile)).toBe(canSee(11, NORTH, tile));
      }
    }
  });
});

describe('lines of sight', () => {
  it('ends at the target and never leaves the board', () => {
    for (const from of TILES) {
      for (const to of TILES) {
        if (from === to) {
          expect(line(from, to)).toEqual([]);
          continue;
        }
        const path = line(from, to);
        expect(path.at(-1)).toBe(to);
        for (const tile of path) {
          expect(TILES).toContain(tile);
        }
        expect(areAdjacent(from, path[0]!)).toBe(true);
        for (let i = 1; i < path.length; i += 1) {
          expect(areAdjacent(path[i - 1]!, path[i]!)).toBe(true);
        }
      }
    }
  });

  it('is a shortest path', () => {
    for (const from of TILES) {
      for (const to of TILES) {
        if (from === to) continue;
        expect(line(from, to).length).toBe(distance(from, to));
      }
    }
  });

  it('offers both lines when the path runs along a hex edge', () => {
    // 10 to 6 runs exactly along the edge shared by 5 and 11.
    const variants = lineVariants(10, 6);
    expect(variants).toHaveLength(2);
    expect(variants.map(sorted)).toEqual(
      expect.arrayContaining([sorted([5, 6]), sorted([11, 6])]),
    );
  });

  it('offers a single line when there is no tie', () => {
    expect(lineVariants(10, 5)).toHaveLength(1);
    expect(lineVariants(11, 15)).toHaveLength(1);
  });

  it('reports the tiles between two tiles', () => {
    const between = tilesBetween(10, 6);
    expect(between).toHaveLength(1);
    expect([5, 11]).toContain(between[0]);
  });
});
