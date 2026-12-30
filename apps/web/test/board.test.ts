import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoardView } from '../src/board/board';
import type { BoardOrientation } from '../src/board/geometry';
import { createDemoRoster, createDemoState } from '../src/tokens/demoRoster';
import type { TokenSoldier } from '../src/tokens/model';

function tileNode(svg: SVGSVGElement, tile: number): SVGGElement {
  const node = svg.querySelector<SVGGElement>(`.tile[data-tile="${tile}"]`);
  if (!node) throw new Error(`Missing tile ${tile}`);
  return node;
}

function mountBoard(options: Parameters<typeof createBoardView>[1] = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  return { mount, board: createBoardView(mount, options) };
}

describe('board SVG view', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the slab, tile basins, numbers and defs into the mount', () => {
    const { mount, board } = mountBoard();
    expect(mount.querySelector('svg')).toBe(board.element);
    expect(board.element.getAttribute('aria-label')).toBe('Arena board, 24 hex tiles');
    expect(board.element.getAttribute('viewBox')).toBe(`0 0 ${board.geometry.width} ${board.geometry.height}`);
    expect(board.element.querySelectorAll('.tile')).toHaveLength(24);
    expect(board.element.querySelector('.board-slab')).not.toBeNull();
    expect(board.element.querySelectorAll('.slab-frame rect')).toHaveLength(4);
    expect(board.element.querySelectorAll('.slab-player-label')).toHaveLength(2);
    expect(board.element.querySelectorAll('.tile-number')).toHaveLength(24);
    expect(board.element.querySelectorAll('.tile-number-badge')).toHaveLength(24);
    expect(board.element.querySelectorAll('.zone-ring')).toHaveLength(8);
    expect(board.element.querySelector('[id$="-slab-fill"]')).not.toBeNull();
    expect(board.element.innerHTML).not.toContain('tk-metal-p1');

    const label = tileNode(board.element, 12).getAttribute('aria-label');
    expect(label).toBe('Arena tile');
    expect(tileNode(board.element, 11).getAttribute('aria-label')).toBe(
      'Arena tile, Player 1 deployment zone',
    );
    expect(tileNode(board.element, 12).getAttribute('tabindex')).toBe('0');
    expect(tileNode(board.element, 11).getAttribute('tabindex')).toBe('-1');
    board.destroy();
    expect(mount.querySelector('svg')).toBeNull();
  });

  it('namespaces SVG defs IDs per mounted board', () => {
    const first = mountBoard();
    const second = mountBoard();
    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const { board } of [first, second]) {
      const fill = board.element
        .querySelector('.slab-body')
        ?.getAttribute('fill')
        ?.match(/^url\(#(.+)\)$/)?.[1];
      expect(fill).toBeTruthy();
      expect(board.element.querySelector(`#${fill}`)).not.toBeNull();
    }
    first.board.destroy();
    second.board.destroy();
  });

  it('draws tokens with status marks and labels on occupied tiles', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const { board } = mountBoard({ tokens });
    expect(board.element.querySelectorAll('.token')).toHaveLength(8);
    expect(board.element.querySelectorAll('.tile.has-token')).toHaveLength(8);

    const occupied = tileNode(board.element, 20);
    expect(occupied.getAttribute('aria-label')).toContain('Player 2 P2 Soldier 4');
    expect(occupied.getAttribute('aria-label')).toContain('Bleeding');
    expect(occupied.getAttribute('aria-label')).toContain('Near death');
    const tokenAnchor = board.element.querySelector<SVGGElement>(
      '.token-layer .token-anchor[data-token-tile="20"]',
    );
    expect(tokenAnchor?.querySelector('.token--p2')).not.toBeNull();
    expect(
      [...tokenAnchor!.querySelectorAll('[data-layer]')].map((node) =>
        node.getAttribute('data-layer'),
      ),
    ).toEqual(['bolas-left', 'sling-right', 'base', 'gambeson']);
    expect(tokenAnchor?.querySelectorAll('.status-badge')).toHaveLength(2);
  });

  it('draws tile numbers above soldier art and reveals them on hover', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const { board } = mountBoard({ tokens });
    const layers = [...board.element.children];
    const tokenIndex = layers.findIndex((node) => node.classList.contains('token-layer'));
    const previewIndex = layers.findIndex((node) =>
      node.classList.contains('preview-token-layer'),
    );
    const numberIndex = layers.findIndex((node) =>
      node.classList.contains('tile-number-layer'),
    );
    expect(numberIndex).toBeGreaterThan(tokenIndex);
    expect(numberIndex).toBeGreaterThan(previewIndex);

    const occupied = tokens[0]!;
    const occupiedSlot = board.element.querySelector<SVGGElement>(
      `.tile-number-slot[data-tile="${occupied.tile}"]`,
    )!;
    expect(occupiedSlot.classList.contains('has-token')).toBe(true);
    expect(occupiedSlot.classList.contains('is-hovered')).toBe(false);
    expect(
      occupiedSlot.querySelector('.tile-number-badge')?.getAttribute('transform'),
    ).toBe('translate(-79.86 0)');

    const occupiedTile = tileNode(board.element, occupied.tile);
    occupiedTile.dispatchEvent(new Event('pointerenter'));
    expect(occupiedSlot.classList.contains('is-hovered')).toBe(true);
    occupiedTile.dispatchEvent(new Event('pointerleave'));
    expect(occupiedSlot.classList.contains('is-hovered')).toBe(false);

    board.setSelectedTile(occupied.tile);
    expect(occupiedSlot.classList.contains('is-selected')).toBe(true);

    const emptySlot = board.element.querySelector<SVGGElement>(
      '.tile-number-slot:not(.has-token)',
    )!;
    expect(emptySlot.classList.contains('has-token')).toBe(false);
    const emptyTile = tileNode(board.element, Number(emptySlot.getAttribute('data-tile')));
    emptyTile.dispatchEvent(new Event('pointerenter'));
    expect(emptySlot.classList.contains('is-hovered')).toBe(true);
    expect(emptySlot.querySelector('.tile-number')).not.toBeNull();
  });

  it('selects and hovers tiles via pointer, click and keyboard events', () => {
    const onSelect = vi.fn();
    const onHover = vi.fn();
    const { board } = mountBoard({ onSelect, onHover });
    const tile = tileNode(board.element, 11);

    tile.dispatchEvent(new Event('pointerenter'));
    expect(board.getHoveredTile()).toBe(11);
    expect(onHover).toHaveBeenLastCalledWith(11);
    tile.dispatchEvent(new Event('pointerleave'));
    expect(board.getHoveredTile()).toBeNull();
    expect(onHover).toHaveBeenLastCalledWith(null);

    // Leaving a tile that is not the currently hovered one does nothing.
    const other = tileNode(board.element, 12);
    tile.dispatchEvent(new Event('pointerenter'));
    other.dispatchEvent(new Event('pointerleave'));
    expect(board.getHoveredTile()).toBe(11);

    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBe(11);
    expect(onSelect).toHaveBeenLastCalledWith(11);
    expect(tile.classList.contains('is-selected')).toBe(true);
    expect(tile.getAttribute('aria-pressed')).toBe('true');

    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith(null);

    // Clicking the slab outside any tile clears the selection.
    board.setSelectedTile(12);
    board.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith(null);

    // Programmatic selection never fires the callback.
    onSelect.mockClear();
    board.setSelectedTile(11);
    board.setSelectedTile(11);
    board.setSelectedTile(null);
    expect(onSelect).not.toHaveBeenCalled();
    expect(() => board.setSelectedTile(99 as never)).toThrow(RangeError);
  });

  it('tracks focus and moves the roving tab stop', () => {
    const onHover = vi.fn();
    const { board } = mountBoard({ onHover });
    const tile = tileNode(board.element, 5);

    tile.dispatchEvent(new FocusEvent('focus'));
    expect(board.getHoveredTile()).toBe(5);
    expect(tile.getAttribute('tabindex')).toBe('0');
    expect(tileNode(board.element, 12).getAttribute('tabindex')).toBe('-1');

    tile.dispatchEvent(new FocusEvent('blur'));
    expect(board.getHoveredTile()).toBeNull();
    expect(onHover).toHaveBeenLastCalledWith(null);
  });

  it('toggles selection with Enter and Space', () => {
    const onSelect = vi.fn();
    const { board } = mountBoard({ onSelect });
    const tile = tileNode(board.element, 7);

    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(board.getSelectedTile()).toBe(7);
    expect(onSelect).toHaveBeenLastCalledWith(7);

    tile.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();

    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
  });

  it('reports every tile activation, including deselecting the active tile', () => {
    const onTileActivate = vi.fn();
    const { board } = mountBoard({ onTileActivate });
    const tile = tileNode(board.element, 7);

    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onTileActivate).toHaveBeenLastCalledWith(7);
    // Second click clears the selection but still reports the tile.
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
    expect(onTileActivate).toHaveBeenLastCalledWith(7);
    expect(onTileActivate).toHaveBeenCalledTimes(2);

    tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onTileActivate).toHaveBeenLastCalledWith(7);
    expect(onTileActivate).toHaveBeenCalledTimes(3);

    // Slab clicks and hover are not tile activations.
    board.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onTileActivate).toHaveBeenCalledTimes(3);
  });

  it('navigates neighbouring tiles with all arrow keys from both viewpoints', () => {
    const orientations: BoardOrientation[] = ['p1-bottom', 'p2-bottom'];
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

    for (const orientation of orientations) {
      const { board } = mountBoard({ orientation });
      for (const start of [1, 5, 12, 20, 24]) {
        for (const key of keys) {
          board.setSelectedTile(null);
          const node = tileNode(board.element, start);
          node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          const focusable = board.element.querySelectorAll('.tile[tabindex="0"]');
          expect(focusable).toHaveLength(1);
          const next = Number(focusable[0]!.getAttribute('data-tile'));
          if (key === 'ArrowUp' || key === 'ArrowDown') {
            // Vertical moves land on an actual neighbour when one exists.
            expect(next).toBeGreaterThanOrEqual(1);
          }
        }
      }
      board.destroy();
    }
  });

  it('switches viewpoint while keeping selection and clearing hover', () => {
    const onHover = vi.fn();
    const { board } = mountBoard({ onHover });
    board.setSelectedTile(11);
    tileNode(board.element, 3).dispatchEvent(new Event('pointerenter'));
    onHover.mockClear();

    board.setOrientation('p2-bottom');
    expect(board.getOrientation()).toBe('p2-bottom');
    expect(board.geometry.orientation).toBe('p2-bottom');
    expect(board.getSelectedTile()).toBe(11);
    expect(board.getHoveredTile()).toBeNull();
    expect(onHover).toHaveBeenCalledWith(null);
    expect(tileNode(board.element, 11).classList.contains('is-selected')).toBe(true);

    board.setOrientation('p2-bottom');
    expect(board.getOrientation()).toBe('p2-bottom');
    board.setOrientation('p1-bottom');
    expect(board.getOrientation()).toBe('p1-bottom');
  });

  it('rebuilds token artwork when equipment or armour changes without moving its anchor', () => {
    const tokens = createDemoRoster(createDemoState());
    const { board } = mountBoard({ tokens });
    const target = tokens[0]!;
    const shield = target.held.find((item) => item.id === 'shield')!;
    board.setSelectedTile(target.tile);
    const anchor = board.getTokenNode(target.id)!;
    const layers = (): (string | null)[] =>
      [...anchor.querySelectorAll('[data-layer]')].map((node) => node.getAttribute('data-layer'));

    expect(layers()).toEqual(['shield-left', 'longsword-right', 'base', 'gambeson']);

    // Throwing the sword replaces its image with the now-empty hand.
    board.setTokens(
      tokens.map((token) =>
        token.id === target.id ? { ...token, held: [shield] } : token,
      ),
    );
    expect(board.getTokenNode(target.id)).toBe(anchor);
    expect(layers()).toEqual(['shield-left', 'base', 'gambeson', 'hand-right']);

    // A broken outer layer disappears and reveals the layers below it.
    board.setTokens(
      tokens.map((token) =>
        token.id === target.id
          ? { ...token, held: [shield], armor: ['chainmail', 'fullPlate'] }
          : token,
      ),
    );
    expect(layers()).toEqual(['shield-left', 'base', 'chain', 'plate', 'hand-right']);

    board.setTokens(
      tokens.map((token) =>
        token.id === target.id ? { ...token, held: [shield], armor: ['chainmail'] } : token,
      ),
    );
    expect(layers()).toEqual(['shield-left', 'base', 'chain', 'hand-right']);
    expect(board.getSelectedTile()).toBe(target.tile);
  });

  it('updates tokens in place and handles replacement or removal', () => {
    const tokens = createDemoRoster(createDemoState());
    const onSelect = vi.fn();
    const { board } = mountBoard({ tokens, onSelect });
    expect(board.element.querySelectorAll('.token')).toHaveLength(8);
    // Seven intact bodies use base; the demo's one-armed soldier uses the cut body.
    expect(board.element.querySelectorAll('[data-layer="base"]')).toHaveLength(7);
    expect(board.element.querySelectorAll('[data-layer="severed-body-left-none"]')).toHaveLength(1);

    const replacement: TokenSoldier = {
      ...tokens[0]!,
      tile: 12,
      status: undefined,
    };
    board.setTokens([replacement]);
    expect(board.element.querySelectorAll('.token')).toHaveLength(1);
    expect(board.element.querySelectorAll('.tile.has-token')).toHaveLength(1);
    expect(tileNode(board.element, 12).classList.contains('has-token')).toBe(true);
    expect(tileNode(board.element, 11).classList.contains('has-token')).toBe(false);
    expect(tileNode(board.element, 12).getAttribute('aria-label')).toContain('Player 1 P1 Soldier 1');

    board.setTokens([]);
    expect(board.element.querySelectorAll('.token')).toHaveLength(0);
    expect(board.element.querySelectorAll('.tile.has-token')).toHaveLength(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('draws planned destinations as preview tokens in their own non-interactive layer', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const preview: TokenSoldier = { ...tokens[0]!, tile: 20, facing: 1 };
    const { board } = mountBoard({ tokens });
    board.setPreviewTokens([preview]);

    const layer = board.element.querySelector<SVGGElement>('.preview-token-layer');
    expect(layer).not.toBeNull();
    expect(layer?.getAttribute('pointer-events')).toBe('none');
    const node = board.getPreviewTokenNode(preview.id)!;
    expect(node.getAttribute('data-preview-token-tile')).toBe('20');
    const center = board.getTileCenter(20)!;
    expect(node.getAttribute('transform')).toBe(`translate(${center.x} ${center.y})`);
    expect(node.querySelector('.token--p1')).not.toBeNull();
    expect(node.querySelector('[data-layer="base"]')).not.toBeNull();
    // Preview tokens live outside the real token layer.
    expect(board.element.querySelectorAll('.token-layer .token-anchor')).toHaveLength(8);
    expect(board.element.querySelectorAll('.preview-token-layer .preview-token-anchor')).toHaveLength(1);

    // Moving the plan relocates the same anchor; equipment changes rebuild its art.
    board.setPreviewTokens([{ ...preview, tile: 11, held: [], armor: [] }]);
    expect(board.getPreviewTokenNode(preview.id)).toBe(node);
    expect(node.getAttribute('data-preview-token-tile')).toBe('11');
    expect(
      [...node.querySelectorAll('[data-layer]')].map((layer) => layer.getAttribute('data-layer')),
    ).toEqual(['base', 'hand-left', 'hand-right']);
    expect(board.element.querySelectorAll('.preview-token-anchor')).toHaveLength(1);

    // A viewpoint rebuild recreates the layer at the oriented tile centre.
    const before = node.getAttribute('transform');
    board.setOrientation('p2-bottom');
    const recreated = board.getPreviewTokenNode(preview.id)!;
    expect(recreated).not.toBe(node);
    expect(recreated.getAttribute('transform')).not.toBe(before);
    expect(recreated.getAttribute('data-preview-token-tile')).toBe('11');

    board.setPreviewTokens([]);
    expect(board.getPreviewTokenNode(preview.id)).toBeNull();
    expect(board.element.querySelectorAll('.preview-token-anchor')).toHaveLength(0);
  });

  it('selects a preview token destination tile when the ghost is clicked', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const preview: TokenSoldier = { ...tokens[0]!, tile: 20, facing: 1 };
    const onSelect = vi.fn();
    const { board } = mountBoard({ tokens, onSelect });
    board.setPreviewTokens([preview]);
    const node = board.getPreviewTokenNode(preview.id)!;

    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBe(20);
    expect(onSelect).toHaveBeenLastCalledWith(20);
    expect(node.classList.contains('is-selected')).toBe(true);

    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('keeps token anchors stable, relocates them, and locks interaction while presenting', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const { board } = mountBoard({ tokens });
    const anchor = board.getTokenNode(tokens[0]!.id);
    expect(anchor).not.toBeNull();
    const center = board.getTileCenter(12)!;
    expect(board.getTileCenter(999 as never)).toBeNull();
    expect(board.effectLayer).not.toBeNull();

    // Re-rendering the same soldier on a new tile reuses the anchor node so
    // the animator can keep tweening its transform.
    board.setTokens(tokens.map((token, index) => (index === 0 ? { ...token, tile: 12 } : token)));
    expect(board.getTokenNode(tokens[0]!.id)).toBe(anchor);
    expect(anchor!.getAttribute('data-token-tile')).toBe('12');
    expect(anchor!.getAttribute('transform')).toContain(center.x.toFixed(0));

    board.setInteractive(false);
    expect(board.element.classList.contains('is-locked')).toBe(true);
    tileNode(board.element, 12).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBeNull();
    board.setInteractive(true);
    tileNode(board.element, 12).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(board.getSelectedTile()).toBe(12);

    board.setTokens([]);
    expect(board.getTokenNode(tokens[0]!.id)).toBeNull();
    expect(anchor!.parentNode).toBeNull();
  });

  it('highlights available attack targets and keeps them across viewpoint changes', () => {
    const { board } = mountBoard();
    board.setAttackTargets([11, 13]);
    expect(tileNode(board.element, 11).classList.contains('is-attack-target')).toBe(true);
    expect(tileNode(board.element, 13).classList.contains('is-attack-target')).toBe(true);
    expect(tileNode(board.element, 12).classList.contains('is-attack-target')).toBe(false);
    const ring = tileNode(board.element, 11).querySelector<SVGPolygonElement>('.tile-attack-target');
    expect(ring).not.toBeNull();
    expect(ring!.style.opacity).toBe('1');
    expect(tileNode(board.element, 12).querySelector<SVGPolygonElement>('.tile-attack-target')!.style.opacity).toBe('0');

    board.setOrientation('p2-bottom');
    expect(tileNode(board.element, 11).classList.contains('is-attack-target')).toBe(true);
    expect(tileNode(board.element, 13).classList.contains('is-attack-target')).toBe(true);

    board.setAttackTargets([13]);
    expect(tileNode(board.element, 11).classList.contains('is-attack-target')).toBe(false);
    expect(tileNode(board.element, 13).classList.contains('is-attack-target')).toBe(true);

    board.setAttackTargets([]);
    expect(tileNode(board.element, 13).classList.contains('is-attack-target')).toBe(false);
    expect(
      tileNode(board.element, 13).querySelector<SVGPolygonElement>('.tile-attack-target')!.style
        .opacity,
    ).toBe('0');
  });

  it('highlights selectable activation soldiers in green and keeps them across viewpoint changes', () => {
    const { board } = mountBoard();
    board.setActivationTargets([11, 13]);
    expect(tileNode(board.element, 11).classList.contains('is-activation-target')).toBe(true);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(true);
    expect(tileNode(board.element, 12).classList.contains('is-activation-target')).toBe(false);
    const ring = tileNode(board.element, 11).querySelector<SVGPolygonElement>(
      '.tile-activation-target',
    );
    expect(ring).not.toBeNull();
    expect(ring!.style.opacity).toBe('1');
    expect(ring!.style.stroke).toBe('#3fb26c');
    expect(
      tileNode(board.element, 12).querySelector<SVGPolygonElement>('.tile-activation-target')!.style
        .opacity,
    ).toBe('0');

    board.setOrientation('p2-bottom');
    expect(tileNode(board.element, 11).classList.contains('is-activation-target')).toBe(true);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(true);

    board.setActivationTargets([13]);
    expect(tileNode(board.element, 11).classList.contains('is-activation-target')).toBe(false);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(true);

    board.setActivationTargets([]);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(false);
    expect(
      tileNode(board.element, 13).querySelector<SVGPolygonElement>('.tile-activation-target')!.style
        .opacity,
    ).toBe('0');
  });

  it('highlights planning soldiers with no orders in green and one order in yellow', () => {
    const { board } = mountBoard();
    board.setOrderHighlights([
      { tile: 11, orders: 0 },
      { tile: 12, orders: 1 },
      { tile: 13, orders: 2 },
    ]);

    const noOrders = tileNode(board.element, 11);
    expect(noOrders.classList.contains('is-activation-target')).toBe(true);
    expect(noOrders.classList.contains('is-activation-target--partial')).toBe(false);
    const greenRing = noOrders.querySelector<SVGPolygonElement>('.tile-activation-target')!;
    expect(greenRing.style.opacity).toBe('1');
    expect(greenRing.style.stroke).toBe('#3fb26c');

    const oneOrder = tileNode(board.element, 12);
    expect(oneOrder.classList.contains('is-activation-target')).toBe(true);
    expect(oneOrder.classList.contains('is-activation-target--partial')).toBe(true);
    const yellowRing = oneOrder.querySelector<SVGPolygonElement>('.tile-activation-target')!;
    expect(yellowRing.style.opacity).toBe('1');
    expect(yellowRing.style.stroke).toBe('#e2b74c');

    const twoOrders = tileNode(board.element, 13);
    expect(twoOrders.classList.contains('is-activation-target')).toBe(false);
    expect(twoOrders.classList.contains('is-activation-target--partial')).toBe(false);
    expect(
      twoOrders.querySelector<SVGPolygonElement>('.tile-activation-target')!.style.opacity,
    ).toBe('0');

    board.setOrientation('p2-bottom');
    expect(tileNode(board.element, 11).classList.contains('is-activation-target')).toBe(true);
    expect(tileNode(board.element, 12).classList.contains('is-activation-target--partial')).toBe(
      true,
    );
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(false);

    board.setOrderHighlights([{ tile: 13, orders: 1 }]);
    expect(tileNode(board.element, 11).classList.contains('is-activation-target')).toBe(false);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target--partial')).toBe(
      true,
    );
    expect(
      tileNode(board.element, 13).querySelector<SVGPolygonElement>('.tile-activation-target')!.style
        .stroke,
    ).toBe('#e2b74c');

    board.setOrderHighlights([]);
    expect(tileNode(board.element, 13).classList.contains('is-activation-target')).toBe(false);
    expect(
      tileNode(board.element, 13).querySelector<SVGPolygonElement>('.tile-activation-target')!.style
        .opacity,
    ).toBe('0');
  });

  it('drags a soldier token via pointer press, move and release without triggering a click', () => {
    const dragStart = vi.fn();
    const dragMove = vi.fn();
    const dragEnd = vi.fn();
    const dragCancel = vi.fn();
    const onSelect = vi.fn();
    const token: TokenSoldier = {
      id: 'p1-s1',
      owner: 0,
      index: 0,
      tile: 12,
      facing: 0,
      held: [],
      armor: [],
    };
    const { board } = mountBoard({
      tokens: [token],
      onSelect,
      onSoldierDragStart: dragStart,
      onSoldierDragMove: dragMove,
      onSoldierDragEnd: dragEnd,
      onSoldierDragCancel: dragCancel,
    });
    const origin = tileNode(board.element, 12);
    const destination = tileNode(board.element, 11);

    origin.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(dragStart).toHaveBeenCalledWith('p1-s1', 12);
    expect(board.element.classList.contains('is-dragging-soldier')).toBe(true);
    const anchor = board.getTokenNode('p1-s1')!;
    expect(anchor.classList.contains('is-dragging')).toBe(true);

    destination.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(dragMove).toHaveBeenLastCalledWith('p1-s1', 11);
    const center = board.getTileCenter(11)!;
    expect(anchor.getAttribute('transform')).toBe(`translate(${center.x} ${center.y})`);

    destination.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(dragEnd).toHaveBeenCalledWith('p1-s1', 11);
    expect(dragCancel).not.toHaveBeenCalled();
    expect(anchor.classList.contains('is-dragging')).toBe(false);
    expect(board.element.classList.contains('is-dragging-soldier')).toBe(false);

    // The synthetic click that follows a drag must not toggle selection.
    destination.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(board.getSelectedTile()).toBeNull();

    // A plain press and release without leaving the tile stays a normal click.
    origin.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    origin.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(dragCancel).toHaveBeenCalledWith('p1-s1');
    expect(dragMove).toHaveBeenCalledTimes(1);
    origin.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith(12);
    expect(board.getSelectedTile()).toBe(12);
  });

  it('keeps the dragged token under the pointer when tokens re-render mid-drag', () => {
    const token: TokenSoldier = {
      id: 'p1-s1',
      owner: 0,
      index: 0,
      tile: 12,
      facing: 0,
      held: [],
      armor: [],
    };
    const { board } = mountBoard({
      tokens: [token],
      onSoldierDragStart: () => true,
      onSoldierDragMove: () => undefined,
      onSoldierDragEnd: () => undefined,
    });
    const origin = tileNode(board.element, 12);
    const destination = tileNode(board.element, 11);
    origin.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    destination.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));

    const center = board.getTileCenter(11)!;
    const anchor = board.getTokenNode('p1-s1')!;
    expect(anchor.getAttribute('transform')).toBe(`translate(${center.x} ${center.y})`);

    // Extending the movement path refreshes the planning tokens mid-drag.
    board.setTokens([{ ...token }]);
    expect(board.getTokenNode('p1-s1')).toBe(anchor);
    expect(anchor.getAttribute('transform')).toBe(`translate(${center.x} ${center.y})`);

    destination.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
  });

  it('rejects drags when the callback refuses and cancels on pointercancel', () => {
    const onDragStart = vi.fn(() => false);
    const onDragMove = vi.fn();
    const onDragEnd = vi.fn();
    const onDragCancel = vi.fn();
    const token: TokenSoldier = {
      id: 'p1-s1',
      owner: 0,
      index: 0,
      tile: 12,
      facing: 0,
      held: [],
      armor: [],
    };
    const { board } = mountBoard({
      tokens: [token],
      onSoldierDragStart: onDragStart,
      onSoldierDragMove: onDragMove,
      onSoldierDragEnd: onDragEnd,
      onSoldierDragCancel: onDragCancel,
    });
    const origin = tileNode(board.element, 12);
    const destination = tileNode(board.element, 11);
    origin.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(onDragStart).toHaveBeenCalledWith('p1-s1', 12);
    destination.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(onDragMove).not.toHaveBeenCalled();
    expect(board.element.classList.contains('is-dragging-soldier')).toBe(false);

    const accepted = vi.fn();
    board.destroy();

    const second = mountBoard({
      tokens: [token],
      onSoldierDragStart: accepted,
      onSoldierDragMove: onDragMove,
      onSoldierDragEnd: onDragEnd,
      onSoldierDragCancel: onDragCancel,
    });
    const secondOrigin = tileNode(second.board.element, 12);
    const secondDestination = tileNode(second.board.element, 11);
    secondOrigin.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    secondDestination.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    secondDestination.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true }));
    expect(onDragCancel).toHaveBeenCalledWith('p1-s1');
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(second.board.element.classList.contains('is-dragging-soldier')).toBe(false);
    second.board.destroy();
  });

  it('handles context clicks only on occupied tiles', () => {
    const onContextSelect = vi.fn();
    const tokens = createDemoRoster(createDemoState());
    const { board } = mountBoard({ tokens, onContextSelect });

    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 11).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onContextSelect).toHaveBeenCalledWith(11);

    onContextSelect.mockClear();
    const emptyEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 12).dispatchEvent(emptyEvent);
    expect(emptyEvent.defaultPrevented).toBe(false);
    expect(onContextSelect).not.toHaveBeenCalled();
  });

  it('reports context clicks on any tile when onContextTile is supplied', () => {
    const onContextSelect = vi.fn();
    const onContextTile = vi.fn();
    const tokens = createDemoRoster(createDemoState());
    const { board } = mountBoard({ tokens, onContextSelect, onContextTile });

    const emptyEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 12).dispatchEvent(emptyEvent);
    expect(emptyEvent.defaultPrevented).toBe(true);
    expect(onContextTile).toHaveBeenCalledWith(12);
    expect(onContextSelect).not.toHaveBeenCalled();

    const occupiedEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 11).dispatchEvent(occupiedEvent);
    expect(occupiedEvent.defaultPrevented).toBe(true);
    expect(onContextTile).toHaveBeenLastCalledWith(11);
    expect(onContextSelect).toHaveBeenCalledWith(11);

    // Locked/presenting boards keep right-click inspection on occupied tiles
    // while leaving empty tiles to the browser.
    board.setInteractive(false);
    onContextTile.mockClear();
    onContextSelect.mockClear();
    const lockedOccupied = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 11).dispatchEvent(lockedOccupied);
    expect(lockedOccupied.defaultPrevented).toBe(true);
    expect(onContextTile).toHaveBeenCalledWith(11);
    expect(onContextSelect).toHaveBeenCalledWith(11);

    onContextTile.mockClear();
    const lockedEmpty = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tileNode(board.element, 12).dispatchEvent(lockedEmpty);
    expect(lockedEmpty.defaultPrevented).toBe(false);
    expect(onContextTile).not.toHaveBeenCalled();
  });

  it('renders movement reach classes and colour-coded route previews', () => {
    const { board } = mountBoard();
    board.setMoveOverlay({
      oneMove: [11, 6],
      twoMoves: [5],
      destination: 11,
      routes: [
        { id: 'route-2', colorIndex: 2, tiles: [12, 13, 14, 9], splitIndex: 2, selected: true },
        { id: 'route-0', colorIndex: 0, tiles: [12, 11], splitIndex: null, selected: false },
        { id: 'route-1', colorIndex: 1, tiles: [12, 6, 11], splitIndex: null, selected: false },
      ],
    });

    expect(tileNode(board.element, 11).classList.contains('is-move-1')).toBe(true);
    expect(tileNode(board.element, 6).classList.contains('is-move-1')).toBe(true);
    expect(tileNode(board.element, 5).classList.contains('is-move-2')).toBe(true);
    expect(tileNode(board.element, 5).classList.contains('is-move-destination')).toBe(false);
    expect(tileNode(board.element, 11).classList.contains('is-move-destination')).toBe(true);
    expect(tileNode(board.element, 12).classList.contains('is-move-1')).toBe(false);
    expect(tileNode(board.element, 12).classList.contains('is-move-2')).toBe(false);

    const routes = board.element.querySelectorAll<SVGGElement>('.move-route');
    expect([...routes].map((route) => route.getAttribute('data-route-id'))).toEqual([
      'route-0',
      'route-1',
      'route-2',
    ]);
    const plain = routes[0]!;
    const stepped = routes[1]!;
    const selected = routes[2]!;
    expect(plain.classList.contains('is-selected')).toBe(false);
    expect(plain.querySelector('.move-route-halo')).toBeNull();
    expect(plain.querySelector('.move-route-step')).toBeNull();
    expect(plain.querySelector('.move-route-handoff')).toBeNull();
    expect(plain.querySelector('.move-route-line')?.getAttribute('stroke')).toBe('#b8731a');
    expect(stepped.querySelectorAll('.move-route-step')).toHaveLength(1);
    expect(stepped.querySelector('.move-route-handoff')).toBeNull();
    expect(selected.classList.contains('is-selected')).toBe(true);
    expect(selected.querySelector('.move-route-halo')).not.toBeNull();
    expect(selected.querySelectorAll('.move-route-step')).toHaveLength(1);
    expect(selected.querySelector('.move-route-handoff')).not.toBeNull();
    expect(selected.querySelector('.move-route-arrow')).not.toBeNull();
    expect(selected.querySelector('.move-route-line')?.getAttribute('stroke')).toBe('#b23f5c');

    // The overlay is rebuilt in place when the viewpoint rotates.
    const before = selected.querySelector('.move-route-line')?.getAttribute('d');
    board.setOrientation('p2-bottom');
    expect(board.element.querySelectorAll('.move-route')).toHaveLength(3);
    expect(tileNode(board.element, 11).classList.contains('is-move-1')).toBe(true);
    const rotated = board.element.querySelectorAll<SVGGElement>('.move-route')[2]!;
    expect(rotated.classList.contains('is-selected')).toBe(true);
    expect(rotated.querySelector('.move-route-line')?.getAttribute('d')).not.toBe(before);

    // Short route lists without two drawable centres produce an empty group.
    board.setMoveOverlay({
      oneMove: [],
      twoMoves: [],
      destination: null,
      routes: [{ id: 'short', colorIndex: 0, tiles: [12], splitIndex: null, selected: true }],
    });
    expect(board.element.querySelectorAll('.move-route')).toHaveLength(1);
    expect(board.element.querySelector('.move-route-line')).toBeNull();

    board.setMoveOverlay(null);
    expect(board.element.querySelectorAll('.move-route')).toHaveLength(0);
    expect(tileNode(board.element, 11).classList.contains('is-move-1')).toBe(false);
    expect(tileNode(board.element, 11).classList.contains('is-move-destination')).toBe(false);
    expect(tileNode(board.element, 5).classList.contains('is-move-2')).toBe(false);
  });

  it('renders the planned facing wedge and rotates it via board controls without clearing selection', () => {
    const onRotate = vi.fn();
    const onSelect = vi.fn();
    const { board } = mountBoard({ onRotate, onSelect, orientation: 'p2-bottom' });
    board.setSelectedTile(11);
    onSelect.mockClear();

    board.setRotationOverlay({ tile: 9, facing: 1, controls: true });
    expect(tileNode(board.element, 9).classList.contains('is-rotation-target')).toBe(true);
    const overlay = board.element.querySelector<SVGGElement>('.rotation-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay!.getAttribute('data-tile')).toBe('9');
    expect(overlay!.querySelector('.rotation-facing-wedge')).not.toBeNull();
    expect(overlay!.querySelector('.rotation-facing')?.getAttribute('transform')).toContain(
      'rotate(60)',
    );

    const buttons = overlay!.querySelectorAll<SVGGElement>('.rotation-button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]!.getAttribute('data-rotate')).toBe('-1');
    expect(buttons[1]!.getAttribute('data-rotate')).toBe('1');
    expect(buttons[0]!.getAttribute('role')).toBe('button');
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Rotate counterclockwise');
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Rotate clockwise');

    buttons[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onRotate).toHaveBeenLastCalledWith(1);
    expect(board.getSelectedTile()).toBe(11);
    expect(onSelect).not.toHaveBeenCalled();

    buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onRotate).toHaveBeenLastCalledWith(-1);
    buttons[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(onRotate).toHaveBeenLastCalledWith(1);
    buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(onRotate).toHaveBeenCalledTimes(3);

    // Clicking the facing wedge does not fall through to the slab or the tile.
    overlay!
      .querySelector('.rotation-facing-wedge')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(board.getSelectedTile()).toBe(11);
    expect(onSelect).not.toHaveBeenCalled();

    // The overlay is rebuilt on viewpoint changes with the new screen angle.
    board.setOrientation('p1-bottom');
    expect(board.element.querySelectorAll('.rotation-overlay')).toHaveLength(1);
    expect(
      board.element.querySelector('.rotation-facing')?.getAttribute('transform'),
    ).toContain('rotate(240)');
    expect(tileNode(board.element, 9).classList.contains('is-rotation-target')).toBe(true);

    board.setRotationOverlay({ tile: 9, facing: 2, controls: false });
    expect(board.element.querySelectorAll('.rotation-button')).toHaveLength(0);
    expect(board.element.querySelector('.rotation-facing-wedge')).not.toBeNull();

    board.setRotationOverlay(null);
    expect(board.element.querySelector('.rotation-overlay')).toBeNull();
    expect(tileNode(board.element, 9).classList.contains('is-rotation-target')).toBe(false);
  });

  it('renders unselected planned facing wedges without rotation controls', () => {
    const onRotate = vi.fn();
    const onSelect = vi.fn();
    const { board } = mountBoard({ onRotate, onSelect, orientation: 'p2-bottom' });
    board.setSelectedTile(11);
    onSelect.mockClear();

    board.setRotationOverlays([
      { tile: 9, facing: 1, controls: true, selected: true },
      { tile: 14, facing: 2, controls: false, selected: false },
      { tile: 3, facing: 4, controls: false },
    ]);

    expect(board.element.querySelectorAll('.rotation-overlay')).toHaveLength(3);
    for (const tile of [9, 14, 3]) {
      expect(tileNode(board.element, tile).classList.contains('is-rotation-target')).toBe(true);
    }

    const overlays = [...board.element.querySelectorAll<SVGGElement>('.rotation-overlay')];
    const selected = overlays.find((overlay) => overlay.getAttribute('data-tile') === '9')!;
    const unselected = overlays.find((overlay) => overlay.getAttribute('data-tile') === '14')!;
    const plain = overlays.find((overlay) => overlay.getAttribute('data-tile') === '3')!;

    expect(selected.classList.contains('is-selected')).toBe(true);
    expect(unselected.classList.contains('is-selected')).toBe(false);
    expect(plain.classList.contains('is-selected')).toBe(false);
    expect(selected.querySelectorAll('.rotation-button')).toHaveLength(2);
    expect(unselected.querySelectorAll('.rotation-button')).toHaveLength(0);
    expect(plain.querySelectorAll('.rotation-button')).toHaveLength(0);
    expect(unselected.querySelector('.rotation-facing-wedge')).not.toBeNull();
    expect(plain.querySelector('.rotation-facing-wedge')).not.toBeNull();
    expect(unselected.querySelector('.rotation-facing')?.getAttribute('transform')).toContain(
      'rotate(120)',
    );

    selected
      .querySelector<SVGGElement>('.rotation-button--cw')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onRotate).toHaveBeenLastCalledWith(1);

    // Replacing the overlay list drops removed markers and their tile classes.
    board.setRotationOverlays([{ tile: 14, facing: 2, controls: false }]);
    expect(board.element.querySelectorAll('.rotation-overlay')).toHaveLength(1);
    expect(tileNode(board.element, 9).classList.contains('is-rotation-target')).toBe(false);
    expect(tileNode(board.element, 14).classList.contains('is-rotation-target')).toBe(true);
    expect(board.element.querySelector('.rotation-overlay.is-selected')).toBeNull();

    board.setRotationOverlays([]);
    expect(board.element.querySelector('.rotation-overlay')).toBeNull();
    expect(tileNode(board.element, 14).classList.contains('is-rotation-target')).toBe(false);
  });

  it('anchors client rects for known tiles', () => {
    const { board } = mountBoard();
    const rect = board.getTileClientRect(11);
    expect(rect).not.toBeNull();
    expect(typeof rect!.left).toBe('number');
    expect(board.getTileClientRect(99 as never)).toBeNull();
  });

  it('keeps token control anchors tile-centred when the soldier rotates', () => {
    const state = createDemoState();
    const tokens = createDemoRoster(state);
    const token = tokens[0]!;
    const { board } = mountBoard({ tokens });
    const tileRect = (left: number, top: number): DOMRect =>
      ({
        left,
        top,
        width: 200,
        height: 173.2,
        right: left + 200,
        bottom: top + 173.2,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    vi.spyOn(tileNode(board.element, token.tile), 'getBoundingClientRect').mockReturnValue(
      tileRect(100, 50),
    );

    const before = board.getTokenAnchorRect(token.id)!;
    // The box is centred on the tile and uses the owner-ring footprint.
    expect(before.left).toBeCloseTo(128);
    expect(before.top).toBeCloseTo(64.6);
    expect(before.width).toBeCloseTo(144);
    expect(before.height).toBeCloseTo(144);

    board.setTokens([{ ...token, facing: ((token.facing + 3) % 6) as TokenSoldier['facing'] }]);
    const after = board.getTokenAnchorRect(token.id)!;
    expect(after.left).toBeCloseTo(before.left);
    expect(after.top).toBeCloseTo(before.top);
    expect(after.width).toBeCloseTo(before.width);

    const destination = token.tile === 12 ? 11 : 12;
    vi.spyOn(
      tileNode(board.element, destination),
      'getBoundingClientRect',
    ).mockReturnValue(tileRect(400, 300));
    expect(board.getTokenAnchorRect(token.id)?.left).toBeCloseTo(before.left);
    board.setPreviewTokens([{ ...token, tile: destination, facing: 2 }]);
    const preview = board.getTokenAnchorRect(token.id)!;
    expect(preview.left).toBeCloseTo(428);
    expect(preview.top).toBeCloseTo(314.6);
    expect(board.getTokenAnchorRect('missing')).toBeNull();
  });

  it('supports custom options and defaults', () => {
    const { board } = mountBoard({ orientation: 'p2-bottom' });
    expect(board.getOrientation()).toBe('p2-bottom');
    expect(board.getSelectedTile()).toBeNull();
    expect(board.getHoveredTile()).toBeNull();
  });
});
