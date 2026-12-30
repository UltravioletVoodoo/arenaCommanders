import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTool, makeWeapon, type GameState, type SoldierState } from '@arena/engine';
import { createHoverCallout } from '../src/inspector/hoverCallout';
import { createDemoState } from '../src/tokens/demoRoster';

function rect(top: number, left: number, width = 100, height = 100): DOMRect {
  return {
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function setup(
  anchor: (tile: number) => DOMRect | null,
  delayMs?: number,
) {
  const callout = createHoverCallout({
    anchorForTile: anchor,
    ...(delayMs === undefined ? {} : { delayMs }),
  });
  const el = document.querySelector<HTMLDivElement>('.hover-callout')!;
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 120 });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 48 });
  return { callout, el };
}

function stateAndSoldier(id = 'p2-s4'): { state: GameState; soldier: SoldierState } {
  const state = createDemoState();
  const soldier = state.soldiers.find((entry) => entry.id === id)!;
  return { state, soldier };
}

describe('hover callout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the hover-intent delay before showing', () => {
    const { state, soldier } = stateAndSoldier();
    const { callout, el } = setup(() => rect(300, 200));
    expect(el.getAttribute('role')).toBe('tooltip');
    expect(el.getAttribute('aria-hidden')).toBe('true');

    callout.request(20, state, soldier);
    expect(el.innerHTML).toBe('');
    vi.advanceTimersByTime(279);
    expect(el.classList.contains('is-visible')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(el.classList.contains('is-visible')).toBe(true);
    expect(el.innerHTML).toContain('P2 Soldier 4');
    expect(el.innerHTML).toContain('Bleeding');
    expect(el.innerHTML).toContain('Punctured Organ');
    expect(el.innerHTML).toContain('Sling + Bolas');
    expect(el.style.left).toBe('190px');
    expect(el.style.top).toBe('242px');
    callout.destroy();
  });

  it('honours a custom delay and shows a clear-conditions message', () => {
    const { state, soldier } = stateAndSoldier('p1-s1');
    const { callout, el } = setup(() => rect(300, 200), 5);
    el.removeAttribute('data-sentinel');
    callout.request(11, state, soldier);
    vi.advanceTimersByTime(4);
    expect(el.classList.contains('is-visible')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(el.classList.contains('is-visible')).toBe(true);
    expect(el.innerHTML).toContain('No active conditions');
    expect(el.innerHTML).toContain('Longsword + Shield');
    callout.destroy();
  });

  it('cancels a pending request when hidden or replaced', () => {
    const { state, soldier } = stateAndSoldier();
    const { callout, el } = setup(() => rect(300, 200), 100);

    callout.request(20, state, soldier);
    callout.hide();
    vi.advanceTimersByTime(100);
    expect(el.innerHTML).toBe('');
    expect(el.classList.contains('is-visible')).toBe(false);

    callout.request(20, state, soldier);
    vi.advanceTimersByTime(50);
    callout.request(11, state, stateAndSoldier('p1-s1').soldier);
    vi.advanceTimersByTime(100);
    expect(el.innerHTML).toContain('P1 Soldier 1');
    expect(el.classList.contains('is-visible')).toBe(true);
    callout.hide();
    expect(el.classList.contains('is-visible')).toBe(false);
    callout.destroy();
  });

  it('does not show when the tile has no anchor rect', () => {
    const { state, soldier } = stateAndSoldier();
    const { callout, el } = setup(() => null);
    callout.request(20, state, soldier);
    vi.advanceTimersByTime(280);
    expect(el.innerHTML).toContain('P2 Soldier 4');
    expect(el.classList.contains('is-visible')).toBe(false);
    callout.destroy();
  });

  it('flips below the tile when there is no room above and clamps to the viewport', () => {
    const { state, soldier } = stateAndSoldier();
    const { callout, el } = setup(() => rect(5, 200), 0);
    callout.request(20, state, soldier);
    vi.advanceTimersByTime(0);
    expect(el.classList.contains('is-visible')).toBe(true);
    expect(el.style.top).toBe('115px');

    callout.destroy();

    const left = setup(() => rect(200, -200), 0);
    left.callout.request(20, state, soldier);
    vi.advanceTimersByTime(0);
    expect(left.el.style.left).toBe('8px');
    left.callout.destroy();

    const bottom = setup(() => rect(900, 200), 0);
    bottom.callout.request(20, state, soldier);
    vi.advanceTimersByTime(0);
    expect(bottom.el.style.top).toBe('712px');
    bottom.callout.destroy();
  });

  it('hides on window resize and cleans up on destroy', () => {
    const { state, soldier } = stateAndSoldier();
    const { callout, el } = setup(() => rect(300, 200), 0);
    callout.request(20, state, soldier);
    vi.advanceTimersByTime(0);
    expect(el.classList.contains('is-visible')).toBe(true);
    window.dispatchEvent(new Event('resize'));
    expect(el.classList.contains('is-visible')).toBe(false);

    const removeSpy = vi.spyOn(window, 'removeEventListener');
    callout.destroy();
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(document.querySelector('.hover-callout')).toBeNull();
  });

  it('shows loose items and ammo on a soldier tile, grouped by type', () => {
    const { state, soldier } = stateAndSoldier('p1-s1');
    state.groundItems.push(
      { tile: 11, item: makeWeapon('g1', 'axe') },
      { tile: 11, item: makeWeapon('g2', 'axe') },
      { tile: 11, item: makeTool('g3', 'shield') },
    );
    state.groundAmmo.push(
      { tile: 11, ammo: 'arrow', count: 5 },
      { tile: 11, ammo: 'arrow', count: 2 },
    );
    state.groundItems.push({ tile: 12, item: makeWeapon('other', 'dagger') });
    const { callout, el } = setup(() => rect(300, 200), 0);
    callout.request(11, state, soldier);
    vi.advanceTimersByTime(0);

    expect(el.classList.contains('is-visible')).toBe(true);
    expect(el.innerHTML).toContain('Longsword + Shield');
    const ground = el.querySelector('.callout-ground');
    expect(ground?.textContent).toContain('On tile');
    expect(ground?.textContent).toContain('Axe ×2');
    expect(ground?.textContent).toContain('Shield');
    expect(ground?.textContent).toContain('Arrows ×7');
    expect(el.textContent).not.toContain('Dagger');
    callout.destroy();
  });

  it('shows a tile-only callout for loose items with no soldier', () => {
    const { state } = stateAndSoldier('p2-s4');
    state.groundItems.push({ tile: 13, item: makeWeapon('g1', 'axe') });
    state.groundAmmo.push({ tile: 13, ammo: 'bullet', count: 3 });
    const { callout, el } = setup(() => rect(300, 200), 0);
    callout.request(13, state, null);
    vi.advanceTimersByTime(0);

    expect(el.classList.contains('is-visible')).toBe(true);
    expect(el.querySelector('.callout-head')).toBeNull();
    expect(el.querySelector('.callout-ground--only')?.textContent).toContain('Loose equipment');
    expect(el.textContent).toContain('Axe');
    expect(el.textContent).toContain('Bullets ×3');
    callout.destroy();
  });

  it('stays hidden for a tile with no soldier and no loose items', () => {
    const { state } = stateAndSoldier('p2-s4');
    const { callout, el } = setup(() => rect(300, 200), 0);
    callout.request(13, state, null);
    vi.advanceTimersByTime(0);

    expect(el.classList.contains('is-visible')).toBe(false);
    expect(el.innerHTML).toBe('');
    callout.destroy();
  });

  it('escapes HTML in names and condition labels', () => {
    const { state, soldier } = stateAndSoldier('p1-s1');
    const evil = `<"&'>`;
    const customState: GameState = {
      ...state,
      soldiers: state.soldiers.map((entry) =>
        entry.id === soldier.id ? { ...entry, name: evil } : entry,
      ),
    };
    const { callout, el } = setup(() => rect(300, 200), 0);
    callout.request(11, customState, { ...soldier, name: evil });
    vi.advanceTimersByTime(0);
    expect(el.querySelector('.callout-name')?.textContent).toBe(evil);
    expect(el.querySelector('.callout-name')?.innerHTML).toContain('&lt;');
    expect(el.querySelector('.callout-name')?.innerHTML).toContain('&gt;');
    expect(el.querySelector('.callout-name')?.innerHTML).toContain('&amp;');
    callout.destroy();
  });
});
