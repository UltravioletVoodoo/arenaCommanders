import { beforeEach, describe, expect, it } from 'vitest';
import { neighbours } from '@arena/engine';
import { createBoardView, type AttackReachOverlay } from '../src/board/board';
import { attackReachOutline } from '../src/board/overlay';

function mountBoard() {
  const mount = document.createElement('div');
  document.body.append(mount);
  return { mount, board: createBoardView(mount) };
}

function overlay(
  id: string,
  emphasis: AttackReachOverlay['emphasis'],
  orders: readonly (0 | 1)[],
  orderKind: AttackReachOverlay['orderKind'] = 'attack',
): AttackReachOverlay {
  return {
    id,
    orderKind,
    soldierId: 's1',
    orders,
    tile: 12,
    facing: 3,
    layers: [
      { category: 'melee', maxReach: 1, bands: [{ reach: 1, tiles: [11] }] },
      { category: 'ranged', maxReach: 5, bands: [{ reach: 5, tiles: [6, 7] }] },
    ],
    targetTiles: [7],
    emphasis,
  };
}

describe('planned attack reach overlay', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('draws zones under tokens and stamps, rings and routes above tokens', () => {
    const { board } = mountBoard();
    board.setAttackReachOverlays([
      overlay('strong', 'strong', [0, 1]),
      overlay('faint', 'faint', [0]),
    ]);

    const zoneLayer = board.element.querySelector('.plan-zone-layer')!;
    const tokenLayer = board.element.querySelector('.token-layer')!;
    const overlayLayer = board.element.querySelector('.move-overlay-layer')!;
    expect(zoneLayer.compareDocumentPosition(tokenLayer) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(tokenLayer.compareDocumentPosition(overlayLayer) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);

    // Overview zones come first so the focused envelope paints over them.
    const zones = [...zoneLayer.querySelectorAll<SVGGElement>('.attack-reach')];
    expect(zones.map((zone) => zone.getAttribute('data-attack-reach'))).toEqual(['faint', 'strong']);
    const strong = zoneLayer.querySelector<SVGGElement>('[data-attack-reach="strong"]')!;
    const faint = zoneLayer.querySelector<SVGGElement>('[data-attack-reach="faint"]')!;
    expect(strong.classList.contains('attack-reach--strong')).toBe(true);
    expect(strong.querySelectorAll('.attack-reach-range')).toHaveLength(2);
    // Strong zones paint ranged first and melee on top.
    expect(
      [...strong.querySelectorAll('.attack-reach-range')].map((range) =>
        range.classList.contains('attack-reach-range--ranged') ? 'ranged' : 'melee',
      ),
    ).toEqual(['ranged', 'melee']);
    const meleePattern = board.element.querySelector('pattern[id$="-attack-hatch"]')?.id;
    const rangedPattern = board.element.querySelector('pattern[id$="-attack-ranged-pattern"]')?.id;
    expect(
      strong.querySelectorAll(
        `.attack-reach-range--melee .attack-reach-fill[fill="url(#${meleePattern})"]`,
      ),
    ).toHaveLength(1);
    expect(
      strong.querySelectorAll(
        `.attack-reach-range--ranged .attack-reach-fill[fill="url(#${rangedPattern})"]`,
      ),
    ).toHaveLength(2);
    expect(strong.querySelectorAll('.attack-reach-outline-halo')).toHaveLength(2);
    const meleeOutline = strong.querySelector<SVGPathElement>(
      '.attack-reach-outline--melee',
    )!;
    const rangedOutline = strong.querySelector<SVGPathElement>(
      '.attack-reach-outline--ranged',
    )!;
    expect(meleeOutline.getAttribute('stroke')).toBe('#b23f5c');
    expect(meleeOutline.getAttribute('stroke-dasharray')).toBeNull();
    expect(rangedOutline.getAttribute('stroke')).toBe('#5b4b9e');
    expect(rangedOutline.getAttribute('stroke-dasharray')).toBe('9 6');

    expect(faint.classList.contains('attack-reach--faint')).toBe(true);
    expect(faint.querySelector('.attack-reach-outline-halo')).toBeNull();
    expect(faint.querySelectorAll('.attack-reach-fill')).toHaveLength(0);
    expect(faint.querySelectorAll('.attack-reach-outline')).toHaveLength(2);
    // Faint zones paint melee first so the dashed ranged contour stays visible.
    expect(
      [...faint.querySelectorAll('.attack-reach-range')].map((range) =>
        range.classList.contains('attack-reach-range--ranged') ? 'ranged' : 'melee',
      ),
    ).toEqual(['melee', 'ranged']);
    expect(
      faint.querySelector('.attack-reach-outline--ranged')?.getAttribute('stroke-dasharray'),
    ).toBe('9 6');
    expect(board.element.querySelector(`#${rangedPattern}`)).not.toBeNull();

    // Marks and possible-target rings sit above tokens, not in the zone layer.
    expect(zoneLayer.querySelector('.plan-attack-mark')).toBeNull();
    const marks = [...overlayLayer.querySelectorAll<SVGGElement>('.plan-attack-mark')];
    expect(marks).toHaveLength(2);
    const strongMark = overlayLayer.querySelector<SVGGElement>('.plan-attack-mark--strong')!;
    expect(strongMark.querySelector('.plan-attack-mark-orders')?.textContent).toBe('1·2');
    expect(strongMark.querySelector('.plan-attack-mark-label')?.textContent).toBe('ATK');
    expect(strongMark.querySelector('.plan-attack-mark-plaque')).not.toBeNull();
    expect(overlayLayer.querySelectorAll('.plan-attack-target')).toHaveLength(1);
    expect(overlayLayer.querySelector('.plan-attack-target')?.getAttribute('data-tile')).toBe('7');

    // The wedge, mark and rings are rebuilt in place when the viewpoint rotates.
    board.setOrientation('p2-bottom');
    expect(board.element.querySelectorAll('.attack-reach')).toHaveLength(2);
    expect(board.element.querySelectorAll('.plan-attack-mark')).toHaveLength(2);
    expect(board.element.querySelectorAll('.plan-attack-target')).toHaveLength(1);

    board.setAttackReachOverlays([]);
    expect(board.element.querySelectorAll('.attack-reach')).toHaveLength(0);
    expect(board.element.querySelectorAll('.plan-attack-mark')).toHaveLength(0);
    expect(board.element.querySelectorAll('.plan-attack-target')).toHaveLength(0);
  });

  it('labels a planned Grapple envelope GRP and keeps its order kind', () => {
    const { board } = mountBoard();
    board.setAttackReachOverlays([
      overlay('grapple-strong', 'strong', [0], 'grapple'),
    ]);
    const zone = board.element.querySelector<SVGGElement>('.attack-reach')!;
    expect(zone.getAttribute('data-order-kind')).toBe('grapple');
    expect(zone.classList.contains('attack-reach--grapple')).toBe(true);
    const mark = board.element.querySelector<SVGGElement>('.plan-attack-mark')!;
    expect(mark.getAttribute('data-order-kind')).toBe('grapple');
    expect(mark.querySelector('.plan-attack-mark-label')?.textContent).toBe('GRP');
  });

  it('shows no possible-target rings for an overview-only zone', () => {
    const { board } = mountBoard();
    board.setAttackReachOverlays([overlay('faint', 'faint', [0])]);
    expect(board.element.querySelectorAll('.plan-attack-mark')).toHaveLength(1);
    expect(board.element.querySelectorAll('.plan-attack-target')).toHaveLength(0);
  });

  it('traces the outer boundary of adjacent tiles as one loop', () => {
    const { board } = mountBoard();
    const adjacent = neighbours(12)[0]!;
    const outline = attackReachOutline(board.geometry, [12, adjacent]);
    // Two hexes share one edge: 12 - 2 boundary edges, ordered into one loop.
    expect((outline.match(/M/g) ?? []).length).toBe(1);
    expect((outline.match(/L/g) ?? []).length).toBe(9);
    expect(outline.endsWith('Z')).toBe(true);
    expect(attackReachOutline(board.geometry, [])).toBe('');
  });
});
