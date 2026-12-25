import { beforeEach, describe, expect, it } from 'vitest';
import { createBoardView } from '../src/board/board';
import type { TileMarker } from '../src/board/markers';
import type { TokenSoldier } from '../src/tokens/model';

function tile(svg: SVGSVGElement, id: number): SVGGElement {
  const node = svg.querySelector<SVGGElement>(`.tile[data-tile="${id}"]`);
  if (!node) throw new Error(`Missing tile ${id}`);
  return node;
}

function mountBoard(options: Parameters<typeof createBoardView>[1] = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  return { mount, board: createBoardView(mount, options) };
}

const token: TokenSoldier = {
  id: 'p1-s1',
  owner: 0,
  index: 0,
  tile: 11,
  facing: 0,
  held: [],
  armor: [],
};

const corpseAt11: TileMarker = {
  id: 'corpse-x',
  tile: 11,
  kind: 'corpse',
  label: 'Player 1 Soldier B (corpse)',
  owner: 0,
  letter: 'B',
};

describe('board corpse and item markers', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders markers alongside tokens and exposes them in aria labels', () => {
    const { board } = mountBoard({
      tokens: [token],
      markers: [corpseAt11],
    });
    const node = tile(board.element, 11);
    expect(node.classList.contains('has-token')).toBe(true);
    expect(node.classList.contains('has-markers')).toBe(true);
    const anchor = board.element.querySelector<SVGGElement>(
      '.token-layer .token-anchor[data-token-tile="11"]',
    );
    expect(anchor?.childElementCount).toBe(1);
    expect(node.querySelectorAll('.tile-markers .tile-marker')).toHaveLength(1);
    expect(node.getAttribute('aria-label')).toContain('Player 1 soldier A');
    expect(node.getAttribute('aria-label')).toContain('Player 1 Soldier B (corpse)');

    const empty = tile(board.element, 12);
    expect(empty.classList.contains('has-markers')).toBe(false);
    expect(empty.querySelector('.tile-markers')?.childElementCount).toBe(0);
    expect(empty.getAttribute('aria-label')).not.toContain('(corpse)');
  });

  it('arranges multiple markers on one tile and keeps them through token updates', () => {
    const items: TileMarker[] = [
      { id: 'a', tile: 12, kind: 'item', label: 'Axe on the ground' },
      { id: 'b', tile: 12, kind: 'item', label: 'Shield on the ground' },
    ];
    const { board } = mountBoard({ markers: items });
    const slots = tile(board.element, 12).querySelectorAll('.tile-marker');
    expect(slots).toHaveLength(2);
    expect(slots[0]?.getAttribute('transform')).toBe('translate(-13 58)');
    expect(slots[1]?.getAttribute('transform')).toBe('translate(13 58)');

    board.setTokens([{ ...token, tile: 12 }]);
    expect(tile(board.element, 12).classList.contains('has-token')).toBe(true);
    expect(tile(board.element, 12).querySelectorAll('.tile-marker')).toHaveLength(2);
    board.setTokens([]);
    expect(tile(board.element, 12).classList.contains('has-token')).toBe(false);
    expect(tile(board.element, 12).getAttribute('aria-label')).toContain('Axe on the ground');
  });

  it('refreshes markers in place and survives viewpoint changes', () => {
    const { board } = mountBoard({ markers: [corpseAt11] });
    board.setMarkers([
      { id: 'ground', tile: 13, kind: 'item', label: 'Shield on the ground' },
    ]);
    const oldTile = tile(board.element, 11);
    expect(oldTile.classList.contains('has-markers')).toBe(false);
    expect(oldTile.getAttribute('aria-label')).not.toContain('(corpse)');
    expect(oldTile.querySelector('.tile-markers')?.childElementCount).toBe(0);

    const newTile = tile(board.element, 13);
    expect(newTile.classList.contains('has-markers')).toBe(true);
    expect(newTile.querySelectorAll('.tile-marker')).toHaveLength(1);
    expect(newTile.getAttribute('aria-label')).toContain('Shield on the ground');

    board.setOrientation('p2-bottom');
    const rotated = tile(board.element, 13);
    expect(rotated.classList.contains('has-markers')).toBe(true);
    expect(rotated.querySelectorAll('.tile-marker')).toHaveLength(1);
    expect(rotated.getAttribute('aria-label')).toContain('Shield on the ground');

    board.setMarkers([]);
    expect(tile(board.element, 13).classList.contains('has-markers')).toBe(false);
    expect(tile(board.element, 13).querySelectorAll('.tile-marker')).toHaveLength(0);
  });
});
