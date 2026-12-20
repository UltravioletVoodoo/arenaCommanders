import { describe, expect, it } from 'vitest';
import {
  HEX_HEIGHT,
  HEX_RADIUS,
  SLAB_PAD_X,
  SLAB_PAD_Y,
  buildBoardGeometry,
  hexCorners,
  hexPoints,
} from '../src/board/geometry';
import {
  START_TILES,
  TILES,
  coordOf,
  mirrorTile,
  neighbours,
  type PlayerId,
} from '@arena/engine';

const ORIENTATIONS = ['p1-bottom', 'p2-bottom'] as const;

describe('board geometry', () => {
  it('places all 24 tiles at distinct centres', () => {
    const geometry = buildBoardGeometry();
    expect(geometry.tiles).toHaveLength(24);
    expect(geometry.byTile.size).toBe(24);
    expect(new Set(TILES).size).toBe(24);

    const centres = new Set(
      geometry.tiles.map((t) => `${t.center.x.toFixed(2)},${t.center.y.toFixed(2)}`),
    );
    expect(centres.size).toBe(24);
  });

  it('keeps flat-top hexes: horizontal top/bottom edges and pointy east/west vertices', () => {
    const corners = hexCorners(HEX_RADIUS);
    expect(corners).toHaveLength(6);
    // East vertex at (R, 0); top-right corner shares its y with top-left.
    expect(corners[0]).toEqual({ x: HEX_RADIUS, y: 0 });
    expect(corners[1]!.y).toBeCloseTo(corners[2]!.y, 9);
    expect(corners[4]!.y).toBeCloseTo(corners[5]!.y, 9);
    for (const corner of corners) {
      expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(HEX_RADIUS, 9);
    }
    // Hex height is sqrt(3) R.
    expect(corners[1]!.y - corners[5]!.y).toBeCloseTo(HEX_HEIGHT, 9);
    // points string has six "x,y" pairs.
    expect(hexPoints(10).split(' ')).toHaveLength(6);
  });

  for (const orientation of ORIENTATIONS) {
    describe(orientation, () => {
      const geometry = buildBoardGeometry(orientation);

      it('puts adjacent tiles exactly one hex height apart, in every engine direction', () => {
        for (const tile of geometry.tiles) {
          for (const nb of neighbours(tile.tile)) {
            const other = geometry.byTile.get(nb)!;
            const dist = Math.hypot(
              other.center.x - tile.center.x,
              other.center.y - tile.center.y,
            );
            expect(dist).toBeCloseTo(HEX_HEIGHT, 6);
          }
        }
      });

      it('places non-neighbours at least one hex height apart, so basins never overlap', () => {
        const { tiles } = geometry;
        for (let i = 0; i < tiles.length; i += 1) {
          for (let j = i + 1; j < tiles.length; j += 1) {
            const a = tiles[i]!;
            const b = tiles[j]!;
            const dist = Math.hypot(b.center.x - a.center.x, b.center.y - a.center.y);
            expect(dist).toBeGreaterThanOrEqual(HEX_HEIGHT - 1e-6);
          }
        }
      });

      it('keeps every basin inside the slab margins', () => {
        const { slab } = geometry;
        for (const tile of geometry.tiles) {
          for (const corner of tile.corners) {
            expect(corner.x).toBeGreaterThanOrEqual(slab.x + SLAB_PAD_X - HEX_RADIUS - 1e-6);
            expect(corner.x).toBeLessThanOrEqual(
              slab.x + slab.width - SLAB_PAD_X + HEX_RADIUS + 1e-6,
            );
            expect(corner.y).toBeGreaterThanOrEqual(slab.y + SLAB_PAD_Y - HEX_HEIGHT / 2 - 1e-6);
            expect(corner.y).toBeLessThanOrEqual(
              slab.y + slab.height - SLAB_PAD_Y + HEX_HEIGHT / 2 + 1e-6,
            );
          }
        }
      });

      it('clusters tiles into contiguous columns 4/5/6/5/4 from A to E', () => {
        const byColumn = [0, 1, 2, 3, 4].map(
          (col) => geometry.tiles.filter((t) => t.column === col).length,
        );
        expect(byColumn).toEqual([4, 5, 6, 5, 4]);
      });

      it('rotates tile n onto tile 25 - n under 180 degrees about the board centre', () => {
        const { center } = geometry;
        for (const tile of geometry.tiles) {
          const opposite = geometry.byTile.get(mirrorTile(tile.tile))!;
          expect(tile.center.x + opposite.center.x).toBeCloseTo(2 * center.x, 6);
          expect(tile.center.y + opposite.center.y).toBeCloseTo(2 * center.y, 6);
        }
      });

      it('marks exactly the two engine deployment zones, four tiles each', () => {
        const zones: Record<PlayerId, number[]> = { 0: [], 1: [] };
        for (const tile of geometry.tiles) {
          if (tile.zone !== null) zones[tile.zone].push(tile.tile);
        }
        expect(zones[0].sort((a, b) => a - b)).toEqual([...START_TILES[0]!].sort((a, b) => a - b));
        expect(zones[1].sort((a, b) => a - b)).toEqual([...START_TILES[1]!].sort((a, b) => a - b));
        expect(zones[0]).toHaveLength(4);
        expect(zones[1]).toHaveLength(4);
      });

      it('exposes doubled coordinates that match the engine', () => {
        for (const tile of geometry.tiles) {
          const coord = coordOf(tile.tile);
          expect(tile.column).toBe(coord.col);
          expect(tile.level).toBe(coord.level);
        }
      });
    });
  }

  it('orients Player 1 at the bottom for p1-bottom, with the 180 degree view', () => {
    const geometry = buildBoardGeometry('p1-bottom');
    const { slab } = geometry;
    const bottomY = slab.y + slab.height;
    const topY = slab.y;

    // P1 home edge is the bottom: deployment tiles sit nearest the bottom.
    expect(geometry.homeEdge[0]).toBe('bottom');
    expect(geometry.homeEdge[1]).toBe('top');
    for (const tile of geometry.tiles) {
      const zone = tile.zone;
      if (zone === 0) {
        expect(tile.center.y).toBeGreaterThan(topY + (bottomY - topY) / 2);
      } else if (zone === 1) {
        expect(tile.center.y).toBeLessThan(topY + (bottomY - topY) / 2);
      }
    }

    // Matches the physical board: with P1 at the bottom, tile 1 sits bottom-left
    // and tile 21 bottom-right; tile 10 is the bottom-most centre tile.
    const at = (tile: number) => geometry.byTile.get(tile)!.center;
    expect(at(1).x).toBeLessThan(at(11).x);
    expect(at(1).x).toBeLessThan(at(21).x);
    // Row levels on screen: 10 is the lowest tile, then 5/16, then 1/11/21.
    expect(at(10).y).toBeGreaterThan(at(5).y);
    expect(at(5).y).toBeGreaterThan(at(1).y);
    expect(at(1).y).toBeCloseTo(at(11).y, 6);
    expect(at(11).y).toBeCloseTo(at(21).y, 6);
    expect(at(10).y).toBeGreaterThan(at(15).y);
    expect(at(10).x).toBeCloseTo(geometry.center.x, 6);
    expect(at(10).y).toBeGreaterThan(at(1).y);
  });

  it('orients Player 2 at the bottom for p2-bottom, mirroring p1-bottom', () => {
    const p1 = buildBoardGeometry('p1-bottom');
    const p2 = buildBoardGeometry('p2-bottom');
    expect(p2.homeEdge[0]).toBe('top');
    expect(p2.homeEdge[1]).toBe('bottom');

    for (const tile of p2.tiles) {
      const a = tile.center;
      const b = p1.byTile.get(tile.tile)!.center;
      expect(a.x + b.x).toBeCloseTo(p1.width, 6);
      expect(a.y + b.y).toBeCloseTo(p1.height, 6);
    }
    const at = (tile: number) => p2.byTile.get(tile)!.center;
    // Engine layout: column A (21..24) on the left, column E (1..4) on the right, 10 at top.
    expect(at(21).x).toBeLessThan(at(1).x);
    expect(at(10).y).toBeLessThan(at(15).y);
  });
});
