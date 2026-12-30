import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, makeTool, type GameState, type SoldierState } from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  ORDER_RING_KINDS,
  createOrderRing,
  type OrderRingSlot,
} from '../src/match/orderRing';
import {
  createPlanDraft,
  setOrderKind,
  setSwitchField,
  validateDraft,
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

describe('order ring actions', () => {
  it('always offers every non-movement order regardless of the current board state', () => {
    expect(ORDER_RING_KINDS).toEqual([
      'attack',
      'grapple',
      'loot',
      'give',
      'switch',
      'breakFree',
    ]);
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
    const switched: {
      soldierId: string;
      slot: OrderRingSlot;
      field: 'stow' | 'draw';
      uid: string | undefined;
    }[] = [];
    const ring = createOrderRing(mount, {
      anchorForSoldier: () => rect(300, 260, 80, 80),
      onSetKind: (soldierId, slot, kind) => {
        chosen.push({ soldierId, slot, kind });
        draft = setOrderKind(draft, soldierId, slot, kind);
        render();
      },
      onSetSwitch: (soldierId, slot, field, uid) => {
        switched.push({ soldierId, slot, field, uid });
        draft = setSwitchField(draft, soldierId, slot, field, uid);
        render();
      },
    });
    const render = () => {
      const validation = validateDraft(state, 0, draft);
      ring.render({
        state,
        draft,
        selectedSoldierId,
        errorForOrder: (soldierId, slot) => validation.errors[soldierId]?.[slot] ?? null,
      });
    };
    return {
      state,
      soldier,
      mount,
      ring,
      chosen,
      switched,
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

  it('shows only one order pip for a soldier with a Punctured Organ', () => {
    const ctx = build();
    ctx.soldier.injuries = [{ uid: 'po', kind: 'puncturedOrgan' }];
    ctx.select(ctx.soldier.id);
    const pips = [...ctx.ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    expect(pips).toHaveLength(1);
    expect(pips[0]!.dataset.ringPip).toBe('0');
  });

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
    // Pips mirror the rotation controls: 46 x 57 board units from the centre
    // on the 144-unit owner ring (anchor width 80 here).
    expect(group.style.getPropertyValue('--pip-offset-x')).toBe('25.56px');
    expect(group.style.getPropertyValue('--pip-offset-y')).toBe('31.67px');

    ctx.select(null);
    expect(ctx.ring.element.hidden).toBe(true);
    expect(ctx.ring.element.children).toHaveLength(0);
    ctx.ring.destroy();
  });

  it('omits Grapple while both hands are full until the first order can free a hand', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const pips = () => [...ctx.ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    const labelsFor = (slot: 0 | 1): (string | null)[] => {
      click(pips()[slot]!);
      const labels = [...ctx.ring.element.querySelectorAll('.order-ring-label')].map(
        (el) => el.textContent,
      );
      click(pips()[slot]!);
      return labels;
    };

    // The men-at-arms starts holding a longsword and shield: both hands full.
    expect(ctx.soldier.held).toHaveLength(2);
    expect(labelsFor(0)).not.toContain('Grapple');
    expect(labelsFor(1)).not.toContain('Grapple');

    // Slot 0 with Attack or a stow allows Grapple in slot 1, but never slot 0.
    ctx.setDraft(setOrderKind(ctx.draft, ctx.soldier.id, 0, 'attack'));
    expect(labelsFor(1)).toContain('Grapple');
    expect(labelsFor(0)).not.toContain('Grapple');

    ctx.setDraft(setOrderKind(ctx.draft, ctx.soldier.id, 0, 'switch'));
    expect(labelsFor(1)).not.toContain('Grapple');

    ctx.setDraft(
      setSwitchField(ctx.draft, ctx.soldier.id, 0, 'stow', ctx.soldier.held[0]!.uid),
    );
    expect(labelsFor(1)).toContain('Grapple');

    // A stowed item drawn without stowing does not free a hand.
    ctx.setDraft(
      setOrderKind(
        setSwitchField(ctx.draft, ctx.soldier.id, 0, 'stow', undefined),
        ctx.soldier.id,
        0,
        'switch',
      ),
    );
    ctx.setDraft(
      setSwitchField(ctx.draft, ctx.soldier.id, 0, 'draw', ctx.soldier.stowed[0]!.uid),
    );
    expect(labelsFor(1)).not.toContain('Grapple');

    // One free hand makes Grapple available in either slot again.
    ctx.soldier.held = [ctx.soldier.held[0]!];
    ctx.setDraft(createPlanDraft(ctx.state, 0));
    expect(labelsFor(0)).toContain('Grapple');
    expect(labelsFor(1)).toContain('Grapple');

    // A held bolas allows Grapple in either slot even with both hands full.
    ctx.soldier.held = [ctx.soldier.held[0]!, makeTool('bo', 'bolas')];
    ctx.setDraft(createPlanDraft(ctx.state, 0));
    expect(labelsFor(0)).toContain('Grapple');
    expect(labelsFor(1)).toContain('Grapple');
    ctx.ring.destroy();
  });

  it('opens every order verb available to an empty-handed pip regardless of board state and commits the choice', () => {
    const ctx = build();
    ctx.soldier.held = [];
    ctx.select(ctx.soldier.id);
    const pips = () => [...ctx.ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    click(pips()[1]!);
    expect(pips()[1]!.getAttribute('aria-expanded')).toBe('true');
    const ring = ctx.ring.element.querySelector<HTMLElement>('.order-ring')!;
    expect(ring).not.toBeNull();
    expect(ring.getAttribute('aria-label')).toContain('Choose order 2');
    const labels = [...ring.querySelectorAll('.order-ring-label')].map((el) => el.textContent);
    expect(labels).toEqual([
      'Attack',
      'Grapple',
      'Loot',
      'Give',
      'Switch Equipment',
      'Break Free',
    ]);
    // Even with no adjacent enemy, loose item, ally or grapple, every verb appears.
    expect(ring.querySelectorAll('.order-ring-action')).toHaveLength(6);
    // No Clear on an empty slot, and Move stays on its board controls.
    expect(ring.querySelector('[data-ring-action="clear"]')).toBeNull();
    expect(ring.querySelector('[data-kind="move"]')).toBeNull();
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
    ctx.setDraft(setOrderKind(ctx.draft, ctx.soldier.id, 0, 'attack'));
    ctx.select(ctx.soldier.id);
    const pip = ctx.ring.element.querySelector<HTMLButtonElement>('.order-pip')!;
    expect(pip.textContent).toBe('AT');
    expect(pip.getAttribute('aria-label')).toContain('Order 1: Attack');

    click(pip);
    const ring = ctx.ring.element.querySelector('.order-ring')!;
    const current = ring.querySelector('.order-ring-action.is-current')!;
    expect(current.getAttribute('data-kind')).toBe('attack');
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

  it('opens a Switch Equipment editor from the ring and updates stow and draw choices', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const pip = (slot: 0 | 1) =>
      ctx.ring.element.querySelector<HTMLButtonElement>(`.order-pip[data-slot="${slot}"]`)!;

    click(pip(0));
    click(ctx.ring.element.querySelector('[data-kind="switch"]')!);
    expect(ctx.chosen).toEqual([{ soldierId: ctx.soldier.id, slot: 0, kind: 'switch' }]);
    const editor = ctx.ring.element.querySelector<HTMLElement>('.order-switch-editor')!;
    expect(editor).not.toBeNull();
    expect(editor.getAttribute('aria-label')).toContain('Switch Equipment');
    expect(document.activeElement).toBe(editor.querySelector('[data-field="stow"]'));
    const done = editor.querySelector<HTMLButtonElement>('[data-ring-action="done"]')!;
    expect(done.disabled).toBe(true);
    expect(editor.querySelector('.order-switch-error')?.textContent).toContain(
      'must stow or draw at least one item',
    );

    const stow = editor.querySelector<HTMLSelectElement>('[data-field="stow"]')!;
    const draw = editor.querySelector<HTMLSelectElement>('[data-field="draw"]')!;
    expect(stow.options).toHaveLength(ctx.soldier.held.length + 1);
    expect(draw.options).toHaveLength(ctx.soldier.stowed.length + 1);
    stow.value = ctx.soldier.held[0]!.uid;
    stow.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.switched.at(-1)).toEqual({
      soldierId: ctx.soldier.id,
      slot: 0,
      field: 'stow',
      uid: ctx.soldier.held[0]!.uid,
    });
    // The editor stays open and focus returns to the select after the rerender.
    expect(ctx.ring.element.querySelector('.order-switch-editor')).not.toBeNull();
    const nextDone = ctx.ring.element.querySelector<HTMLButtonElement>(
      '[data-ring-action="done"]',
    )!;
    expect(nextDone.disabled).toBe(false);
    expect(document.activeElement).toBe(
      ctx.ring.element.querySelector('[data-field="stow"]'),
    );

    const nextDraw = ctx.ring.element.querySelector<HTMLSelectElement>('[data-field="draw"]')!;
    nextDraw.value = ctx.soldier.stowed[0]!.uid;
    nextDraw.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.switched.at(-1)).toEqual({
      soldierId: ctx.soldier.id,
      slot: 0,
      field: 'draw',
      uid: ctx.soldier.stowed[0]!.uid,
    });

    click(ctx.ring.element.querySelector('[data-ring-action="done"]')!);
    expect(ctx.ring.element.querySelector('.order-switch-editor')).toBeNull();
    expect(document.activeElement).toBe(pip(0));

    // Clicking a Switch pip reopens its editor directly; Change type returns to the ring.
    click(pip(0));
    expect(ctx.ring.element.querySelector('.order-switch-editor')).not.toBeNull();
    click(ctx.ring.element.querySelector('[data-ring-action="change-kind"]')!);
    expect(ctx.ring.element.querySelector('.order-ring')).not.toBeNull();
    expect(
      ctx.ring.element.querySelector('.order-ring-action.is-current')?.getAttribute('data-kind'),
    ).toBe('switch');

    // Clearing from the editor empties the slot.
    click(ctx.ring.element.querySelector('.order-ring-action.is-current')!);
    expect(ctx.ring.element.querySelector('.order-switch-editor')).not.toBeNull();
    click(ctx.ring.element.querySelector('[data-ring-action="clear"]')!);
    expect(ctx.draft[ctx.soldier.id]?.[0]?.kind).toBe('unselected');
    expect(ctx.ring.element.querySelector('.order-pip[data-slot="0"]')?.textContent).toBe('+');
    ctx.ring.destroy();
  });

  it('marks invalid slots on their pips and exposes the issue in the label', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    const draft = setOrderKind(createPlanDraft(state, 0), soldier.id, 0, 'switch');
    const mount = document.createElement('div');
    document.body.append(mount);
    vi.spyOn(mount, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 600));
    const ring = createOrderRing(mount, {
      anchorForSoldier: () => rect(300, 260, 80, 80),
      onSetKind: vi.fn(),
      onSetSwitch: vi.fn(),
    });
    ring.render({
      state,
      draft,
      selectedSoldierId: soldier.id,
      errorForOrder: (_soldierId, slot) =>
        slot === 0 ? 'Switch Equipment must stow or draw at least one item' : null,
    });
    const pips = [...ring.element.querySelectorAll<HTMLButtonElement>('.order-pip')];
    expect(pips[0]!.classList.contains('is-invalid')).toBe(true);
    expect(pips[0]!.getAttribute('aria-label')).toContain('must stow or draw');
    expect(pips[1]!.classList.contains('is-invalid')).toBe(false);
    ring.destroy();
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
      onSetSwitch: vi.fn(),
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

  it('opens a slot programmatically for the selected soldier and ignores stale selections', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    ctx.ring.openMenu(ctx.soldier.id, 1);
    const ring = ctx.ring.element.querySelector('.order-ring');
    expect(ring?.getAttribute('aria-label')).toContain('Choose order 2');
    expect(document.activeElement).toBe(ctx.ring.element.querySelector('.order-ring-action'));

    // Menu state survives only for the selected soldier; another id is ignored.
    ctx.ring.openMenu('someone-else', 0);
    expect(ctx.ring.element.querySelector('.order-ring')?.getAttribute('aria-label')).toContain(
      'Choose order 2',
    );
    ctx.ring.render({
      state: ctx.state,
      draft: ctx.draft,
      selectedSoldierId: null,
    });
    ctx.ring.openMenu(ctx.soldier.id, 0);
    expect(ctx.ring.element.querySelector('.order-ring')).toBeNull();
    ctx.ring.destroy();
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
