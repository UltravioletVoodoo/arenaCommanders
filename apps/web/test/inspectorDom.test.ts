import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState, SoldierState } from '@arena/engine';
import { createInspectorPanel } from '../src/inspector/inspector';
import { createDemoState } from '../src/tokens/demoRoster';

function makePanel(options: Partial<Parameters<typeof createInspectorPanel>[1]> = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const state = options.state ?? createDemoState();
  const panel = createInspectorPanel(mount, {
    state,
    viewer: 0,
    selectedId: 'p1-s1',
    ...options,
  });
  return { mount, state, panel };
}

function soldier(state: GameState, id: string): SoldierState {
  const found = state.soldiers.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
}

describe('inspector panel DOM', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the empty state and roster for both sides', () => {
    const { panel } = makePanel({ selectedId: null });
    expect(panel.element.classList.contains('inspector')).toBe(true);
    expect(panel.element.querySelector('.inspector-empty-title')?.textContent).toBe(
      'No soldier selected',
    );
    expect(panel.element.querySelectorAll('.roster-side')).toHaveLength(2);
    expect(panel.element.querySelectorAll('.roster-chip')).toHaveLength(8);
    expect(panel.element.querySelectorAll('.roster-chip.is-grave').length).toBeGreaterThan(0);
    expect(panel.element.querySelectorAll('.roster-chip.is-wounded').length).toBeGreaterThan(0);
    expect(panel.element.querySelectorAll('.roster-mark').length).toBeGreaterThan(0);
    expect(panel.element.querySelector('.roster-chip.is-selected')).toBeNull();
    expect(panel.getSelectedId()).toBeNull();
    panel.destroy();
    expect(document.body.querySelector('.inspector')).toBeNull();
  });

  it('renders a full card for the selected soldier', () => {
    const { panel } = makePanel({ selectedId: 'p1-s2' });
    const card = panel.element.querySelector('.soldier-card');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('aria-label')).toBe('P1 Soldier 2 details');
    expect(panel.element.querySelector('.card-name')?.textContent).toBe('P1 Soldier 2');
    expect(panel.element.querySelector('.card-letter')?.textContent).toBe('B');
    expect(panel.element.querySelector('.card-sub')?.textContent).toBe('Player 1');
    expect(panel.element.querySelector('.card-state')?.textContent).toBe('Near death');
    expect(panel.element.querySelector('.card-state')?.classList.contains('is-grave')).toBe(true);
    expect(panel.element.querySelectorAll('.condition-chip')).toHaveLength(1);
    expect(panel.element.querySelector('.condition-detail')?.textContent).toMatch(/Cannot react/i);
    expect(panel.element.querySelectorAll('.wound-track')).toHaveLength(3);
    expect(panel.element.querySelectorAll('.wound-row')).toHaveLength(2);
    expect(panel.element.querySelector('.wound-count')).toBeNull();
    expect(panel.element.querySelectorAll('.armor-row')).toHaveLength(2);
    expect(panel.element.querySelector('.armor-tag')?.textContent).toBe('outer');
    expect(panel.element.querySelector('.armor-vuln')?.textContent).toContain('Bludgeoning');
    expect(panel.element.querySelectorAll('.dmg-pip')).toHaveLength(4);
    expect(panel.element.querySelectorAll('.item-row').length).toBeGreaterThan(0);
    expect(panel.element.querySelectorAll('.prop-chip').length).toBeGreaterThan(0);
    expect(panel.element.querySelectorAll('.stat')).toHaveLength(5);
    expect(panel.element.querySelector('.order-list')).not.toBeNull();
    expect(panel.element.querySelectorAll('.order-list li')).toHaveLength(2);
    expect(panel.element.querySelector('.order-label')?.textContent).toContain('Attack');
    panel.destroy();
  });

  it('renders damage-type badges on weapon rows and not on tools', () => {
    const { panel } = makePanel({ selectedId: 'p1-s1' });
    const rows = [...panel.element.querySelectorAll('.item-row')];
    const types = (row: Element) =>
      [...row.querySelectorAll<HTMLElement>('.damage-badge')].map(
        (badge) => badge.dataset.damageType,
      );

    expect(rows).toHaveLength(3); // held longsword + shield, stowed dagger
    expect(types(rows[0]!)).toEqual(['slashing', 'piercing']);
    expect(types(rows[1]!)).toEqual([]);
    expect(types(rows[2]!)).toEqual(['slashing', 'piercing']);
    expect(
      rows[0]!.querySelector('.item-name-row .damage-badges')?.getAttribute('aria-label'),
    ).toContain('automatic');
    panel.destroy();

    const axe = makePanel({ selectedId: 'p1-s4' });
    const axeRow = axe.panel.element.querySelector('.item-row');
    expect(axeRow).not.toBeNull();
    expect(types(axeRow!)).toEqual(['bludgeoning']);
    expect(
      axeRow!.querySelector('.damage-badges')?.getAttribute('aria-label'),
    ).toBe('Damage: Bludgeoning');
    axe.panel.destroy();
  });

  it('renders wounded, healthy, dead and unhurt variations', () => {
    const state = createDemoState();
    const wounded = makePanel({ state, selectedId: 'p1-s3' });
    expect(wounded.panel.element.querySelector('.card-state')?.textContent).toBe('Wounded');
    expect(wounded.panel.element.querySelector('.card-state')?.classList.contains('is-wounded')).toBe(true);
    expect(wounded.panel.element.querySelector('.wound-note')).toBeNull();
    wounded.panel.destroy();

    const doubled = {
      ...state,
      soldiers: state.soldiers.map((entry) =>
        entry.id === 'p1-s2'
          ? { ...entry, injuries: [...entry.injuries, { uid: 'dup', kind: 'concussed' as const }] }
          : entry,
      ),
    };
    const grouped = makePanel({ state: doubled, selectedId: 'p1-s2' });
    expect(grouped.panel.element.querySelector('.wound-count')?.textContent).toBe('×2');
    grouped.panel.destroy();

    const healthy = makePanel({ state, selectedId: 'p1-s1' });
    expect(healthy.panel.element.querySelector('.card-state')?.textContent).toBe('Unhurt');
    expect(healthy.panel.element.querySelector('.card-state')?.classList.contains('is-healthy')).toBe(true);
    expect(healthy.panel.element.querySelector('.empty-line')?.textContent).toBe(
      'No active conditions',
    );
    expect(healthy.panel.element.querySelectorAll('.empty-line')[1]?.textContent).toBe('Unhurt');
    // An unhurt soldier skips three empty wound tracks, and a soldier with no
    // ammunition skips the empty Ammunition group entirely.
    expect(healthy.panel.element.querySelectorAll('.wound-track')).toHaveLength(0);
    expect(
      [...healthy.panel.element.querySelectorAll('.equip-heading')].map((node) => node.textContent),
    ).not.toContain('Ammunition');
    healthy.panel.destroy();

    const deadState = {
      ...state,
      soldiers: state.soldiers.map((entry) =>
        entry.id === 'p1-s1' ? { ...entry, alive: false, held: [], stowed: [] } : entry,
      ),
    };
    const dead = makePanel({ state: deadState, selectedId: 'p1-s1' });
    expect(dead.panel.element.querySelector('.card-state')?.textContent).toBe('Fallen');
    expect(dead.panel.element.querySelector('.card-state')?.classList.contains('is-dead')).toBe(true);
    expect(dead.panel.element.querySelector('.condition-label')?.textContent).toBe('Fallen');
    expect(dead.panel.element.querySelector('.equip-heading + .empty-line')?.textContent).toBe(
      'Unarmed',
    );
    expect(dead.panel.element.querySelectorAll('.empty-line')[2]?.textContent).toBe(
      'Nothing stowed',
    );
    expect(dead.panel.element.querySelector('.roster-chip.is-dead')).not.toBeNull();
    dead.panel.destroy();
  });

  it('renders unarmoured soldiers, dazed notes, indestructible items and empty ammo', () => {
    const { panel } = makePanel({ selectedId: 'p2-s2' });
    expect(panel.element.querySelector('.armor-vuln')?.textContent).toContain('Bludgeoning');
    expect(panel.element.querySelector('.wound-note')?.textContent).toMatch(/round 1/);
    expect(panel.element.querySelector('.item-durability')?.textContent).toMatch(/2 \/ 2/);
    expect(panel.element.querySelectorAll('.ammo-item.is-empty')).toHaveLength(1);
    panel.destroy();

    const { panel: unarmoured } = makePanel({ selectedId: 'p2-s3' });
    expect(unarmoured.element.querySelector('.armor-total')).toBeNull();
    expect(
      [...unarmoured.element.querySelectorAll('.empty-line')].some(
        (line) => line.textContent === 'Unarmoured',
      ),
    ).toBe(true);
    unarmoured.destroy();

    const { panel: slinger } = makePanel({ selectedId: 'p2-s4' });
    expect(slinger.element.querySelectorAll('.item-durability.item-indestructible')).toHaveLength(2);
    expect(slinger.element.querySelectorAll('.wound-row')).toHaveLength(2);
    slinger.destroy();
  });

  it('escapes HTML in soldier and item text', () => {
    const state = createDemoState();
    const base = soldier(state, 'p1-s1');
    const evil = '<"&>\'';
    const custom = {
      ...state,
      soldiers: state.soldiers.map((entry) =>
        entry.id === base.id
          ? { ...entry, name: `P1 ${evil}` }
          : entry,
      ),
    };
    const { panel } = makePanel({ state: custom, selectedId: base.id });
    expect(panel.element.querySelector('.card-name')?.textContent).toBe(`P1 ${evil}`);
    expect(panel.element.innerHTML).toContain('&lt;');
    expect(panel.element.innerHTML).toContain('&quot;');
    expect(panel.element.innerHTML).toContain('&amp;');
    expect(panel.element.innerHTML).toContain('&gt;');
    panel.destroy();
  });

  it('hides private orders from the wrong viewer and shows them to the owner', () => {
    const { panel } = makePanel({ selectedId: 'p1-s1', viewer: 1 });
    expect(panel.element.querySelector('.order-list')).toBeNull();
    panel.setViewer(0);
    expect(panel.element.querySelector('.order-list')).not.toBeNull();
    panel.setViewer(1);
    expect(panel.element.querySelector('.order-list')).toBeNull();
    panel.destroy();
  });

  it('selects soldiers from the roster and invokes callbacks', () => {
    const state = createDemoState();
    const onSelectSoldier = vi.fn();
    const { panel } = makePanel({ state, onSelectSoldier, selectedId: null });
    const chip = panel.element.querySelector<HTMLButtonElement>(
      '.roster-chip[data-soldier-id="p2-s4"]',
    )!;
    expect(chip.getAttribute('aria-label')).toContain('Player 2 P2 Soldier 4');
    expect(chip.querySelector('.roster-name')?.textContent).toBe('P2 Soldier 4');
    expect(chip.getAttribute('title')).toContain('Bleeding');
    chip.click();
    expect(onSelectSoldier).toHaveBeenCalledWith(soldier(state, 'p2-s4'));

    onSelectSoldier.mockClear();
    panel.element.querySelector('.roster')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelectSoldier).not.toHaveBeenCalled();
    panel.destroy();
  });

  it('updates selection, state, open state and notifies on changes', () => {
    const onOpenChange = vi.fn();
    const { panel, state } = makePanel({ open: true, onOpenChange });
    expect(panel.isOpen()).toBe(true);
    expect(panel.element.hidden).toBe(false);
    expect(panel.element.dataset.open).toBe('true');

    panel.setOpen(true);
    expect(onOpenChange).not.toHaveBeenCalled();
    panel.setOpen(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(panel.isOpen()).toBe(false);
    expect(panel.element.hidden).toBe(true);
    expect(panel.element.dataset.open).toBe('false');

    panel.setOpen(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    panel.element.querySelector<HTMLButtonElement>('.inspector-close')!.click();
    expect(panel.isOpen()).toBe(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(panel.element.hidden).toBe(true);

    panel.setSelectedId('p1-s1');
    expect(panel.getSelectedId()).toBe('p1-s1');
    expect(panel.element.querySelector('.card-name')?.textContent).toBe('P1 Soldier 1');
    panel.setSelectedId('p1-s1');
    panel.setSelectedId(null);
    expect(panel.element.querySelector('.inspector-empty')).not.toBeNull();

    const changedState = {
      ...state,
      soldiers: state.soldiers.map((entry) =>
        entry.id === 'p1-s2' ? { ...entry, name: 'Renamed Soldier' } : entry,
      ),
    };
    panel.setSelectedId('p1-s2');
    panel.setState(changedState);
    expect(panel.element.querySelector('.card-name')?.textContent).toBe('Renamed Soldier');
    expect(
      panel.element.querySelector('.roster-chip[data-soldier-id="p1-s2"]')?.getAttribute('title'),
    ).toContain('Renamed Soldier');
    panel.destroy();
  });

  it('defaults selection to null and open to true while respecting provided defaults', () => {
    const { panel } = makePanel({ selectedId: undefined, open: false });
    expect(panel.getSelectedId()).toBeNull();
    expect(panel.isOpen()).toBe(false);
    panel.destroy();
  });
});
