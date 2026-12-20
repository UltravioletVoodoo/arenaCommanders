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
import { DEFAULT_SELECTED_TILE, createDemoRoster } from '../src/tokens/demoRoster';
import { tokenDefsMarkup } from '../src/tokens/defs';
import { EQUIPMENT_GLYPHS, equipmentGlyphId } from '../src/tokens/glyphs';
import {
  TOKEN_VARIANTS,
  TOKEN_VARIANT_LABELS,
  facingAngleDeg,
  heldItemNames,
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

  it('names soldiers A..D (and beyond) consistently', () => {
    expect([0, 1, 2, 3, 4].map(soldierLetter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(soldierLetter(-1)).toBe('?');
    expect(soldierLetter(99)).toBe('?');
    expect(soldierLabel({ owner: 0, index: 0 })).toBe('Player 1 soldier A');
    expect(soldierLabel({ owner: 1, index: 2 })).toBe('Player 2 soldier C');
  });

  it('exposes all three token variants with display labels', () => {
    expect([...TOKEN_VARIANTS]).toEqual(['medallion', 'crest', 'miniature']);
    for (const variant of TOKEN_VARIANTS) {
      expect(TOKEN_VARIANT_LABELS[variant].length).toBeGreaterThan(0);
    }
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

  it('selects P1 soldier A on tile 11 by default', () => {
    const selected = createDemoRoster().find((token) => token.tile === DEFAULT_SELECTED_TILE);
    expect(DEFAULT_SELECTED_TILE).toBe(11);
    expect(selected?.owner).toBe(0);
    expect(selected ? soldierLetter(selected.index) : null).toBe('A');
  });
});

describe('equipment glyphs and shared defs', () => {
  it('draw a non-empty glyph for every holdable item', () => {
    const keys = Object.keys(EQUIPMENT_GLYPHS).sort();
    expect(keys).toEqual([...WEAPON_IDS, ...TOOL_IDS].sort());
    for (const markup of Object.values(EQUIPMENT_GLYPHS)) {
      expect(markup.trim().length).toBeGreaterThan(0);
      expect(markup).toContain('<');
    }
  });

  it('defines the shared gradients, filters and clip used by tokens', () => {
    const markup = tokenDefsMarkup();
    for (const id of [
      'tk-metal-p1',
      'tk-metal-p2',
      'tk-field-p1',
      'tk-field-p2',
      'tk-pointer-p1',
      'tk-pointer-p2',
      'tk-ivory',
      'tk-steel',
      'tk-chip-bg',
      'tk-shadow',
      'tk-chip-shadow',
      'tk-crest-clip',
    ]) {
      expect(markup).toContain(`id="${id}"`);
    }
  });
});
