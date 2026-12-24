import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGame,
  neighbours,
  type GameState,
  type SoldierState,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  availableOrderKinds,
  createOrderRing,
  type OrderRingSlot,
} from '../src/match/orderRing';
import {
  createPlanDraft,
  setOrderKind,
  type DraftOrderKind,
  type PlanDraft,
} from '../src/match/planning';

function game(): GameState {
  return createGame(makeSetups('men-at-arms', 'duelists'), 5);
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function selectedSoldier(state: GameState): SoldierState {
  return state.soldiers.find((soldier) => soldier.owner === 0)!;
}

describe('availableOrderKinds', () => {
  it('offers only the verbs that apply right now', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    // Men-at-arms start beside an ally, so Give applies as well as Switch.
    expect(availableOrderKinds(state, soldier)).toEqual(['attack', 'give', 'switch']);
  });

  it('adds Break Free only while grappled', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    soldier.grapple = { kind: 'bolas', bolas: { kind: 'tool', id: 'bolas', uid: 'b1', hp: null } };
    expect(availableOrderKinds(state, soldier)).toContain('breakFree');
  });

  it('adds Give when an ally is adjacent', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    const ally = state.soldiers.find((s) => s.owner === 0 && s.id !== soldier.id)!;
    ally.tile = neighbours(soldier.tile)[0]!;
    expect(availableOrderKinds(state, soldier)).toContain('give');
  });

  it('adds Grapple with a free hand beside an ungrappled enemy', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    soldier.held = [];
    const enemy = state.soldiers.find((s) => s.owner === 1)!;
    enemy.tile = neighbours(soldier.tile)[0]!;
    expect(availableOrderKinds(state, soldier)).toContain('grapple');
  });

  it('adds Loot beside a corpse carrying gear', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    const corpse = state.soldiers.find((s) => s.owner === 1)!;
    corpse.alive = false;
    corpse.tile = neighbours(soldier.tile)[0]!;
    expect(availableOrderKinds(state, soldier)).toContain('loot');
  });

  it('omits Switch when the soldier carries nothing', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    soldier.held = [];
    soldier.stowed = [];
    expect(availableOrderKinds(state, soldier)).toEqual(['attack']);
  });
});

describe('order ring', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  function build(initialSelected: string | null = null) {
    const state = game();
    const soldier = selectedSoldier(state);
    let draft: PlanDraft = createPlanDraft(state, 0);
    let selectedSoldierId = initialSelected;
    const mount = document.createElement('div');
    document.body.append(mount);
    vi.spyOn(mount, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 600));
    const chosen: { soldierId: string; slot: OrderRingSlot; kind: DraftOrderKind }[] = [];
    const ring = createOrderRing(mount, {
      anchorForSoldier: () => rect(300, 260, 80, 80),
      onSetKind: (soldierId, slot, kind) => {
        chosen.push({ soldierId, slot, kind });
        draft = setOrderKind(draft, soldierId, slot, kind);
        ring.render({ state, draft, selectedSoldierId });
      },
    });
    const render = () =>
      ring.render({ state, draft, selectedSoldierId });
    return {
      state,
      soldier,
      mount,
      ring,
      chosen,
      render,
      select(id: string | null) {
        selectedSoldierId = id;
        render();
      },
      setDraft(next: PlanDraft) {
        draft = next;
        render();
      },
      get draft() {
        return draft;
      },
    };
  }

  it('draws two empty pips on the selected token and hides without a selection', () => {
    const ctx = build();
    ctx.render();
    expect(ctx.ring.element.hidden).toBe(true);

    ctx.select(ctx.soldier.id);
    expect(ctx.ring.element.hidden).toBe(false);
    const pips = [...ctx.ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    expect(pips).toHaveLength(2);
    expect(pips.map((pip) => pip.textContent)).toEqual(['+', '+']);
    expect(pips[0]!.getAttribute('aria-label')).toContain('Order 1: empty');
    expect(pips.every((pip) => pip.classList.contains('is-empty'))).toBe(true);
    expect(pips[0]!.getAttribute('aria-expanded')).toBe('false');
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    // The pip group is centred on the token anchor (300+40, 260+40).
    const group = ctx.ring.element.querySelector<HTMLElement>('.order-token-pips')!;
    expect(group.style.left).toBe('340px');
    expect(group.style.top).toBe('300px');

    ctx.select(null);
    expect(ctx.ring.element.hidden).toBe(true);
    expect(ctx.ring.element.children).toHaveLength(0);
    ctx.ring.destroy();
  });

  it('opens a filtered verb ring from an empty pip and commits the chosen order', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const pips = () => [...ctx.ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    click(pips()[1]!);
    expect(pips()[1]!.getAttribute('aria-expanded')).toBe('true');
    const ring = ctx.ring.element.querySelector<HTMLElement>('.order-ring')!;
    expect(ring).not.toBeNull();
    expect(ring.getAttribute('aria-label')).toContain('Choose order 2');
    const labels = [...ring.querySelectorAll('.order-ring-label')].map((el) => el.textContent);
    expect(labels).toEqual(['Attack', 'Give', 'Switch Equipment']);
    // No irrelevant verbs and no Clear on an empty slot.
    expect(ring.querySelector('[data-ring-action="clear"]')).toBeNull();
    expect(ring.querySelector('[data-kind="loot"]')).toBeNull();
    expect(ring.querySelector('[data-kind="grapple"]')).toBeNull();
    // Keyboard focus lands on the first action.
    expect(document.activeElement).toBe(ring.querySelector('.order-ring-action'));

    click(ring.querySelector('[data-kind="attack"]')!);
    expect(ctx.chosen).toEqual([{ soldierId: ctx.soldier.id, slot: 1, kind: 'attack' }]);
    expect(ctx.draft[ctx.soldier.id]?.[1]?.kind).toBe('attack');
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    expect(ctx.ring.element.querySelectorAll('.order-pip')[1]!.textContent).toBe('AT');
    expect(document.activeElement).toBe(ctx.ring.element.querySelectorAll('.order-pip')[1]);
    ctx.ring.destroy();
  });

  it('marks the current order and offers Clear to empty the slot', () => {
    const ctx = build();
    ctx.setDraft(setOrderKind(ctx.draft, ctx.soldier.id, 0, 'switch'));
    ctx.select(ctx.soldier.id);
    const pip = ctx.ring.element.querySelector<HTMLButtonElement>('.order-pip')!;
    expect(pip.textContent).toBe('SW');
    expect(pip.getAttribute('aria-label')).toContain('Order 1: Switch Equipment');

    click(pip);
    const ring = ctx.ring.element.querySelector('.order-ring')!;
    const current = ring.querySelector('.order-ring-action.is-current')!;
    expect(current.getAttribute('data-kind')).toBe('switch');
    expect(current.getAttribute('aria-pressed')).toBe('true');
    const clear = ring.querySelector<HTMLButtonElement>('[data-ring-action="clear"]')!;
    expect(clear).not.toBeNull();
    expect(clear.getAttribute('aria-label')).toBe('Clear order 1');

    // Choosing the order already in the slot just closes the ring.
    click(current);
    expect(ctx.chosen).toEqual([]);
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();

    const freshPip = ctx.ring.element.querySelector<HTMLButtonElement>('.order-pip')!;
    click(freshPip);
    click(ctx.ring.element.querySelector('[data-ring-action="clear"]')!);
    expect(ctx.chosen).toEqual([{ soldierId: ctx.soldier.id, slot: 0, kind: 'unselected' }]);
    expect(ctx.draft[ctx.soldier.id]?.[0]?.kind).toBe('unselected');
    ctx.ring.destroy();
  });

  it('toggles the same pip, switches slots, and closes on Escape, outside press or focus loss', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const pip = (slot: 0 | 1) =>
      ctx.ring.element.querySelector<HTMLButtonElement>(`.order-pip[data-slot="${slot}"]`)!;

    click(pip(0));
    expect(ctx.ring.element.querySelector('.order-ring')?.getAttribute('aria-label')).toContain(
      'Choose order 1',
    );
    click(pip(0));
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    expect(document.activeElement).toBe(pip(0));

    click(pip(0));
    click(pip(1));
    expect(ctx.ring.element.querySelector('.order-ring')?.getAttribute('aria-label')).toContain(
      'Choose order 2',
    );

    // Escape closes and returns focus to the pip that opened the menu.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    expect(document.activeElement).toBe(pip(1));

    click(pip(0));
    // A press outside the pips and ring dismisses the menu.
    ctx.mount.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();

    click(pip(0));
    const action = ctx.ring.element.querySelector<HTMLButtonElement>('.order-ring-action')!;
    action.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    );
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    ctx.ring.destroy();
  });

  it('clamps the ring inside the board near an edge while the pips stay on the token', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    const draft = createPlanDraft(state, 0);
    const mount = document.createElement('div');
    document.body.append(mount);
    vi.spyOn(mount, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 600));
    const ring = createOrderRing(mount, {
      anchorForSoldier: () => rect(4, 4, 20, 20),
      onSetKind: vi.fn(),
    });
    ring.render({ state, draft, selectedSoldierId: soldier.id });
    click(ring.element.querySelector('.order-pip')!);
    const group = ring.element.querySelector<HTMLElement>('.order-token-pips')!;
    expect(group.style.left).toBe('14px');
    expect(group.style.top).toBe('14px');
    const menu = ring.element.querySelector<HTMLElement>('.order-ring')!;
    expect(menu.style.left).toBe('124px');
    expect(menu.style.top).toBe('124px');
    ring.destroy();
  });

  it('clears its model and listens for teardown', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    click(ctx.ring.element.querySelector('.order-pip')!);
    ctx.ring.hide();
    expect(ctx.ring.element.hidden).toBe(true);
    expect(ctx.ring.element.children).toHaveLength(0);
    ctx.ring.destroy();
    expect(document.body.contains(ctx.ring.element)).toBe(false);
    // Global listeners no longer reach the destroyed ring.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('resize'));
  });
});
