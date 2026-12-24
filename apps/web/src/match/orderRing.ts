import {
  giveOptionsFor,
  grappleOptionsFor,
  lootOptionsFor,
  type GameState,
  type OrderKind,
  type SoldierState,
} from '@arena/engine';
import {
  DEFAULT_ORDER_DRAFT,
  DRAFT_ORDER_LABELS,
  ORDER_PIP_LABELS,
  type DraftOrderKind,
  type PlanDraft,
} from './planning';
import './orderRing.css';

export type OrderRingSlot = 0 | 1;

export interface OrderRingModel {
  readonly state: GameState;
  readonly draft: PlanDraft;
  readonly selectedSoldierId: string | null;
}

export interface OrderRingOptions {
  /** Viewport box of the soldier's token, used to anchor the pips and ring. */
  anchorForSoldier(soldierId: string): DOMRect | null;
  onSetKind(soldierId: string, index: OrderRingSlot, kind: DraftOrderKind): void;
}

export interface OrderRing {
  readonly element: HTMLElement;
  render(model: OrderRingModel): void;
  hide(): void;
  destroy(): void;
}

const RING_RADIUS = 92;
const RING_EXTENT = 124;

/**
 * Order verbs worth offering on the board right now. Movement and rotation
 * have their own board controls; these are filtered to actions the soldier
 * can actually attempt, while the orders panel still lists every kind.
 */
export function availableOrderKinds(state: GameState, soldier: SoldierState): OrderKind[] {
  const kinds: OrderKind[] = ['attack'];
  if (grappleOptionsFor(state, soldier).length > 0) kinds.push('grapple');
  if (lootOptionsFor(state, soldier).length > 0) kinds.push('loot');
  if (giveOptionsFor(state, soldier).length > 0) kinds.push('give');
  if (soldier.held.length > 0 || soldier.stowed.length > 0) kinds.push('switch');
  if (soldier.grapple !== null) kinds.push('breakFree');
  return kinds;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function slotFromString(value: string | undefined): OrderRingSlot | null {
  if (value === '0') return 0;
  if (value === '1') return 1;
  return null;
}

function kindLabel(kind: DraftOrderKind): string {
  return DRAFT_ORDER_LABELS[kind];
}

export function createOrderRing(
  mount: HTMLElement,
  options: OrderRingOptions,
): OrderRing {
  const root = document.createElement('div');
  root.className = 'order-ring-layer';
  root.hidden = true;
  mount.append(root);

  let model: OrderRingModel | null = null;
  let menu: { readonly soldierId: string; readonly slot: OrderRingSlot } | null = null;
  let focusMenuOnPaint = false;
  let painting = false;
  let pendingPipFocus: { readonly soldierId: string; readonly slot: OrderRingSlot } | null = null;

  const selectedSoldier = (): SoldierState | null => {
    if (!model || model.selectedSoldierId === null) return null;
    const soldier = model.state.soldiers.find(
      (candidate) => candidate.id === model!.selectedSoldierId,
    );
    return soldier && soldier.alive ? soldier : null;
  };

  const orderAt = (soldierId: string, slot: OrderRingSlot): DraftOrderKind => {
    const pair = model?.draft[soldierId];
    return pair?.[slot]?.kind ?? DEFAULT_ORDER_DRAFT.kind;
  };

  const layout = (): void => {
    const soldier = selectedSoldier();
    const pips = root.querySelector<HTMLElement>('.order-token-pips');
    const ring = root.querySelector<HTMLElement>('.order-ring');
    if (!soldier || !pips) return;
    const anchor = options.anchorForSoldier(soldier.id);
    if (!anchor) return;
    const mountRect = mount.getBoundingClientRect();
    const x = anchor.left + anchor.width / 2 - mountRect.left;
    const y = anchor.top + anchor.height / 2 - mountRect.top;
    pips.style.left = `${x}px`;
    pips.style.top = `${y}px`;
    if (ring) {
      const width = mountRect.width || mount.clientWidth;
      const height = mountRect.height || mount.clientHeight;
      ring.style.left = `${clamp(x, RING_EXTENT, width - RING_EXTENT)}px`;
      ring.style.top = `${clamp(y, RING_EXTENT, height - RING_EXTENT)}px`;
    }
  };

  const paintPips = (soldier: SoldierState): HTMLElement => {
    const pips = document.createElement('div');
    pips.className = 'order-token-pips';
    pips.setAttribute('role', 'group');
    pips.setAttribute('aria-label', `Orders for ${soldier.name}`);

    for (const slot of [0, 1] as const) {
      const kind = orderAt(soldier.id, slot);
      const empty = kind === 'unselected';
      const isOpen = menu !== null && menu.soldierId === soldier.id && menu.slot === slot;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `order-pip order-pip--${slot}${empty ? ' is-empty' : ''}${isOpen ? ' is-open' : ''}`;
      button.dataset.ringPip = String(slot);
      button.dataset.slot = String(slot);
      button.textContent = ORDER_PIP_LABELS[kind];
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', String(isOpen));
      button.setAttribute('aria-controls', `order-ring-${slot}`);
      const label = empty ? 'empty' : kindLabel(kind);
      button.setAttribute(
        'aria-label',
        `Order ${slot + 1}: ${label}. ${empty ? 'Choose an order' : 'Change or clear this order'}`,
      );
      button.title = `Order ${slot + 1}: ${label}`;
      pips.append(button);
    }
    return pips;
  };

  const paintRing = (soldier: SoldierState, slot: OrderRingSlot): HTMLElement => {
    const current = orderAt(soldier.id, slot);
    const ring = document.createElement('div');
    ring.className = 'order-ring';
    ring.id = `order-ring-${slot}`;
    ring.setAttribute('role', 'dialog');
    ring.setAttribute('aria-label', `Choose order ${slot + 1} for ${soldier.name}`);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'order-ring-center';
    close.dataset.ringAction = 'close';
    close.setAttribute('aria-label', 'Close order menu');
    const closeSlot = document.createElement('span');
    closeSlot.className = 'order-ring-slot';
    closeSlot.textContent = `Order ${slot + 1}`;
    const closeHint = document.createElement('span');
    closeHint.className = 'order-ring-close';
    closeHint.textContent = 'Close';
    close.append(closeSlot, closeHint);
    ring.append(close);

    const kinds: DraftOrderKind[] = [...availableOrderKinds(model!.state, soldier)];
    if (current !== 'unselected') kinds.push('unselected');
    const count = kinds.length;

    kinds.forEach((kind, index) => {
      const angle = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(1, count);
      const button = document.createElement('button');
      button.type = 'button';
      const clear = kind === 'unselected';
      button.className = `order-ring-action${clear ? ' order-ring-action--clear' : ''}${kind === current ? ' is-current' : ''}`;
      button.dataset.ringAction = clear ? 'clear' : 'kind';
      if (!clear) button.dataset.kind = kind;
      button.style.setProperty('--x', `${Math.round(Math.cos(angle) * RING_RADIUS)}px`);
      button.style.setProperty('--y', `${Math.round(Math.sin(angle) * RING_RADIUS)}px`);
      button.setAttribute('aria-pressed', String(kind === current));
      button.setAttribute(
        'aria-label',
        clear
          ? `Clear order ${slot + 1}`
          : `Set order ${slot + 1} to ${kindLabel(kind)}`,
      );
      button.title = clear ? 'Clear this order' : kindLabel(kind);

      const code = document.createElement('span');
      code.className = 'order-ring-code';
      code.textContent = ORDER_PIP_LABELS[kind];
      code.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'order-ring-label';
      label.textContent = clear ? 'Clear' : DRAFT_ORDER_LABELS[kind];
      label.setAttribute('aria-hidden', 'true');
      button.append(code, label);
      ring.append(button);
    });

    return ring;
  };

  const paint = (): void => {
    painting = true;
    try {
      root.replaceChildren();
      const soldier = selectedSoldier();
      if (!model || !soldier) {
        menu = null;
        root.hidden = true;
        return;
      }
      root.hidden = false;

      const pips = paintPips(soldier);
      root.append(pips);
      if (menu && menu.soldierId === soldier.id) {
        root.append(paintRing(soldier, menu.slot));
      }
      layout();

      if (focusMenuOnPaint && menu) {
        focusMenuOnPaint = false;
        const target =
          root.querySelector<HTMLButtonElement>('.order-ring-action.is-current') ??
          root.querySelector<HTMLButtonElement>('.order-ring-action') ??
          root.querySelector<HTMLButtonElement>('.order-ring-center');
        target?.focus();
      }
      if (pendingPipFocus && pendingPipFocus.soldierId === soldier.id) {
        root
          .querySelector<HTMLButtonElement>(`.order-pip[data-slot="${pendingPipFocus.slot}"]`)
          ?.focus();
        pendingPipFocus = null;
      }
    } finally {
      painting = false;
    }
  };

  const closeMenu = (restoreFocus: boolean): void => {
    if (!menu) return;
    if (restoreFocus) pendingPipFocus = { ...menu };
    menu = null;
    paint();
  };

  const openMenu = (soldierId: string, slot: OrderRingSlot): void => {
    menu = { soldierId, slot };
    focusMenuOnPaint = true;
    paint();
  };

  const commitKind = (kind: DraftOrderKind): void => {
    if (!menu) return;
    const { soldierId, slot } = menu;
    if (kind === orderAt(soldierId, slot)) {
      closeMenu(true);
      return;
    }
    pendingPipFocus = { soldierId, slot };
    menu = null;
    options.onSetKind(soldierId, slot, kind);
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !model) return;

    const pip = target.closest<HTMLButtonElement>('[data-ring-pip]');
    if (pip) {
      const soldier = selectedSoldier();
      const slot = slotFromString(pip.dataset.ringPip);
      if (!soldier || slot === null) return;
      if (menu && menu.soldierId === soldier.id && menu.slot === slot) {
        closeMenu(true);
      } else {
        openMenu(soldier.id, slot);
      }
      return;
    }

    const action = target.closest<HTMLButtonElement>('[data-ring-action]');
    if (!action || !menu) return;
    const kind = action.dataset.ringAction;
    if (kind === 'close') {
      closeMenu(true);
    } else if (kind === 'clear') {
      commitKind('unselected');
    } else if (kind === 'kind' && action.dataset.kind) {
      commitKind(action.dataset.kind as DraftOrderKind);
    }
  });

  root.addEventListener('focusout', (event) => {
    if (!menu || painting) return;
    const next = event.relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    closeMenu(false);
  });

  const onDocumentPointerDown = (event: PointerEvent): void => {
    if (!menu) return;
    const target = event.target;
    if (target instanceof Node && root.contains(target)) return;
    closeMenu(false);
  };

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && menu) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const onResize = (): void => layout();

  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
  window.addEventListener('resize', onResize);

  return {
    element: root,
    render: (next) => {
      model = next;
      // Any external planning update closes the transient menu; a player can
      // reopen a pip to edit it again.
      menu = null;
      focusMenuOnPaint = false;
      paint();
    },
    hide: () => {
      model = null;
      menu = null;
      focusMenuOnPaint = false;
      root.hidden = true;
      root.replaceChildren();
    },
    destroy: () => {
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
      window.removeEventListener('resize', onResize);
      root.remove();
    },
  };
}
