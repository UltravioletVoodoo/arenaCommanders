import { describe, expect, it } from 'vitest';
import {
  START_TILES,
  TOOL_IDS,
  WEAPON_IDS,
  isTile,
  makeTool,
  makeWeapon,
  type Direction,
} from '@arena/engine';
import { createDemoRoster, DEFAULT_SELECTED_TILE } from '../src/tokens/demoRoster';
import { SOLDIER_ART, preloadSoldierArt } from '../src/tokens/art';
import { EQUIPMENT_GLYPHS, equipmentGlyphId } from '../src/tokens/glyphs';
import {
  facingAngleDeg,
  heldItemNames,
  soldierDisplayName,
  soldierLabel,
  soldierLetter,
} from '../src/tokens/model';

const DIRECTIONS: readonly Direction[] = [0, 1, 2, 3, 4, 5];

describe('soldier token model', () => {
  it('rotates facings with the board viewpoint', () => {
    expect(DIRECTIONS.map((facing) => facingAngleDeg(facing, 'p2-bottom'))).toEqual([
      0, 60, 120, 180, 240, 300,
    ]);
    expect(DIRECTIONS.map((facing) => facingAngleDeg(facing, 'p1-bottom'))).toEqual([
      180, 240, 300, 0, 60, 120,
    ]);
  });

  it('turns every token by 180 degrees when the board rotates', () => {
    for (const facing of DIRECTIONS) {
      expect(facingAngleDeg(facing, 'p1-bottom')).toBe(
        (facingAngleDeg(facing, 'p2-bottom') + 180) % 360,
      );
    }
  });

  it('labels soldiers by name with numbered fallback, keeping letters only for emblems', () => {
    expect([0, 1, 2, 3, 4].map(soldierLetter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(soldierLetter(-1)).toBe('?');
    expect(soldierLetter(99)).toBe('?');
    expect(soldierDisplayName({ index: 0, name: 'Beowulf' })).toBe('Beowulf');
    expect(soldierDisplayName({ index: 2, name: '   ' })).toBe('Soldier 3');
    expect(soldierLabel({ owner: 0, index: 0, name: 'Beowulf' })).toBe('Player 1 Beowulf');
    expect(soldierLabel({ owner: 1, index: 2 })).toBe('Player 2 Soldier 3');
  });

  it('maps held items to names and glyph ids', () => {
    const items = [makeWeapon('test-sword', 'longsword'), makeTool('test-shield', 'shield')];
    expect(heldItemNames({ held: items })).toEqual(['Longsword', 'Shield']);
    expect(items.map(equipmentGlyphId)).toEqual(['longsword', 'shield']);
  });
});

describe('demo review roster', () => {
  it('places four soldiers per side on their deployment tiles', () => {
    const roster = createDemoRoster();
    expect(roster).toHaveLength(8);

    for (const owner of [0, 1] as const) {
      const side = roster.filter((token) => token.owner === owner);
      expect(side.map((token) => token.tile).sort((a, b) => a - b)).toEqual(
        [...START_TILES[owner]!].sort((a, b) => a - b),
      );
      expect(side.map((token) => token.index)).toEqual([0, 1, 2, 3]);
      expect(side.map((token) => soldierLetter(token.index))).toEqual(['A', 'B', 'C', 'D']);
    }
  });

  it('uses unique ids, tiles and item uids with valid soldiers', () => {
    const roster = createDemoRoster();
    expect(new Set(roster.map((token) => token.id)).size).toBe(roster.length);
    expect(new Set(roster.map((token) => token.tile)).size).toBe(roster.length);

    const itemUids: string[] = [];
    for (const token of roster) {
      expect(isTile(token.tile)).toBe(true);
      expect(DIRECTIONS).toContain(token.facing);
      expect(Array.isArray(token.armor)).toBe(true);
      expect(token.held.length).toBeGreaterThanOrEqual(1);
      expect(token.held.length).toBeLessThanOrEqual(2);
      for (const item of token.held) itemUids.push(item.uid);
    }
    expect(new Set(itemUids).size).toBe(itemUids.length);
  });

  it('covers every weapon and tool and includes two-item kits', () => {
    const roster = createDemoRoster();
    const glyphs = new Set(roster.flatMap((token) => token.held.map(equipmentGlyphId)));
    const expected = [...WEAPON_IDS, ...TOOL_IDS].sort();
    expect([...glyphs].sort()).toEqual(expected);
    expect(roster.some((token) => token.held.length === 2)).toBe(true);
    expect(roster.some((token) => token.held.length === 1)).toBe(true);
  });

  it('carries the remaining worn armour into the presentation token', () => {
    const roster = createDemoRoster();
    expect(roster.find((token) => token.id === 'p1-s2')?.armor).toEqual([
      'gambeson',
      'fullPlate',
    ]);
    expect(roster.find((token) => token.id === 'p2-s2')?.armor).toEqual(['fullPlate']);
  });

  it('selects the first P1 soldier on tile 11 by default', () => {
    const selected = createDemoRoster().find((token) => token.tile === DEFAULT_SELECTED_TILE);
    expect(DEFAULT_SELECTED_TILE).toBe(11);
    expect(selected?.owner).toBe(0);
    expect(selected?.index).toBe(0);
  });
});

describe('equipment glyphs', () => {
  it('registers every art piece and preloads them idempotently', () => {
    expect(Object.keys(SOLDIER_ART)).toHaveLength(37);
    expect(() => {
      preloadSoldierArt();
      preloadSoldierArt();
    }).not.toThrow();
  });

  it('draw a non-empty glyph for every holdable item', () => {
    const keys = Object.keys(EQUIPMENT_GLYPHS).sort();
    expect(keys).toEqual([...WEAPON_IDS, ...TOOL_IDS].sort());
    for (const markup of Object.values(EQUIPMENT_GLYPHS)) {
      expect(markup.trim().length).toBeGreaterThan(0);
      expect(markup).toContain('<');
    }
  });
});
