import { beforeEach, describe, expect, it } from 'vitest';
import { createBoardView } from '../src/board/board';
import { buildBoardGeometry } from '../src/board/geometry';
import { renderAttackIndicator } from '../src/board/overlay';

function mountBoard(options: Parameters<typeof createBoardView>[1] = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  return { mount, board: createBoardView(mount, options) };
}

describe('board pending attack indicator', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('draws a solid crimson melee arrow from attacker to victim with a MELEE tag', () => {
    const { board } = mountBoard();
    board.setAttackIndicator({ attackerTile: 11, defenderTile: 13, kind: 'melee' });

    const indicator = board.element.querySelector<SVGGElement>('.attack-indicator');
    expect(indicator).not.toBeNull();
    expect(indicator!.classList.contains('attack-indicator--melee')).toBe(true);
    expect(indicator!.getAttribute('data-kind')).toBe('melee');
    expect(indicator!.getAttribute('data-attacker-tile')).toBe('11');
    expect(indicator!.getAttribute('data-defender-tile')).toBe('13');

    const line = indicator!.querySelector<SVGPathElement>('.attack-indicator-line');
    expect(line?.getAttribute('stroke')).toBe('#b23f5c');
    expect(line?.getAttribute('stroke-dasharray')).toBeNull();
    expect(line?.getAttribute('d')).toContain('L');
    expect(line?.getAttribute('d')).not.toContain('Q');

    expect(indicator!.querySelector('.attack-indicator-arrow')).not.toBeNull();
    expect(indicator!.querySelector('.attack-indicator-origin')).not.toBeNull();
    expect(indicator!.querySelector('.attack-indicator-target-ring')).not.toBeNull();
    expect(indicator!.querySelectorAll('.attack-indicator-target-tick')).toHaveLength(0);
    expect(indicator!.querySelector('.attack-indicator-label-text')?.textContent).toBe('MELEE');
  });

  it('draws a dashed violet curved ranged arrow with crosshair ticks and a RANGED tag', () => {
    const { board } = mountBoard();
    board.setAttackIndicator({ attackerTile: 11, defenderTile: 13, kind: 'ranged' });

    const indicator = board.element.querySelector<SVGGElement>('.attack-indicator');
    expect(indicator).not.toBeNull();
    expect(indicator!.classList.contains('attack-indicator--ranged')).toBe(true);
    expect(indicator!.getAttribute('data-kind')).toBe('ranged');

    const line = indicator!.querySelector<SVGPathElement>('.attack-indicator-line');
    expect(line?.getAttribute('stroke')).toBe('#5b4b9e');
    expect(line?.getAttribute('stroke-dasharray')).toBe('13 8');
    expect(line?.getAttribute('d')).toContain('Q');
    expect(indicator!.querySelectorAll('.attack-indicator-target-tick')).toHaveLength(4);
    expect(indicator!.querySelector('.attack-indicator-label-text')?.textContent).toBe('RANGED');
  });

  it('replaces and clears the indicator and keeps it across viewpoint changes', () => {
    const { board } = mountBoard();
    board.setAttackIndicator({ attackerTile: 11, defenderTile: 13, kind: 'melee' });
    const meleePath = board.element
      .querySelector('.attack-indicator-line')
      ?.getAttribute('d');

    board.setAttackIndicator({ attackerTile: 11, defenderTile: 13, kind: 'ranged' });
    expect(board.element.querySelectorAll('.attack-indicator')).toHaveLength(1);
    expect(board.element.querySelector('.attack-indicator--ranged')).not.toBeNull();
    expect(board.element.querySelector('.attack-indicator--melee')).toBeNull();

    const rangedPath = board.element
      .querySelector('.attack-indicator-line')
      ?.getAttribute('d');
    board.setOrientation('p2-bottom');
    expect(board.element.querySelectorAll('.attack-indicator')).toHaveLength(1);
    expect(
      board.element.querySelector('.attack-indicator-line')?.getAttribute('d'),
    ).not.toBe(rangedPath);
    expect(meleePath).not.toBe(rangedPath);

    board.setAttackIndicator(null);
    expect(board.element.querySelector('.attack-indicator')).toBeNull();
  });

  it('renders nothing for missing or identical tiles', () => {
    const geometry = buildBoardGeometry();
    expect(
      renderAttackIndicator(geometry, { attackerTile: 99 as never, defenderTile: 11, kind: 'melee' })
        .childElementCount,
    ).toBe(0);
    expect(
      renderAttackIndicator(geometry, { attackerTile: 11, defenderTile: 11, kind: 'ranged' })
        .childElementCount,
    ).toBe(0);
  });
});
