import {
  canPlanGrapple,
  itemName,
  orderCapacity,
  type GameState,
  type OrderKind,
  type SoldierState,
} from '@arena/engine';
import {
  ROTATION_CONTROL_OFFSET_X,
  ROTATION_CONTROL_OFFSET_Y,
} from '../board/overlay';
import { TOKEN_ART_FRAME } from '../tokens/render';
import { buttonClass } from '../ui/button';
import {
  DEFAULT_ORDER_DRAFT,
  DRAFT_ORDER_LABELS,
  ORDER_PIP_LABELS,
  draftToOrder,
  type DraftOrderKind,
  type PlanDraft,
} from './planning';
import './orderRing.css';

export type OrderRingSlot = 0 | 1;

export interface OrderRingModel {
  readonly state: GameState;
  readonly draft: PlanDraft;
  readonly selectedSoldierId: string | null;
  /** Validation message for one order slot, shown on the pip and in the switch editor. */
  errorForOrder?: (soldierId: string, slot: OrderRingSlot) => string | null;
}

export interface OrderRingOptions {
  /** Viewport box of the soldier's token, used to anchor the pips and menus. */
  anchorForSoldier(soldierId: string): DOMRect | null;
  onSetKind(soldierId: string, index: OrderRingSlot, kind: DraftOrderKind): void;
  onSetSwitch(
    soldierId: string,
    index: OrderRingSlot,
    field: 'stow' | 'draw',
    uid: string | undefined,
  ): void;
}

export interface OrderRing {
  readonly element: HTMLElement;
  render(model: OrderRingModel): void;
  /** Open the order menu for the selected soldier's slot, e.g. after drag-moving. */
  openMenu(soldierId: string, slot: OrderRingSlot): void;
  hide(): void;
  destroy(): void;
}

const RING_RADIUS = 92;
const RING_EXTENT = 124;
const SWITCH_EXTENT_X = 156;
const SWITCH_EXTENT_Y = 136;

type MenuMode = 'verbs' | 'switch';

interface MenuState {
  readonly soldierId: string;
  readonly slot: OrderRingSlot;
  readonly mode: MenuMode;
}

/**
 * Every order verb is always offered, regardless of the current board state:
 * a general can order a Grapple, Loot or Give now in anticipation of the
 * situation when the order resolves. Move and rotation keep their dedicated
 * board controls because they need a tile or facing gesture.
 */
export const ORDER_RING_KINDS: readonly OrderKind[] = [
  'attack',
  'grapple',
  'loot',
  'give',
  'switch',
  'breakFree',
];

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

function makeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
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
  let menu: MenuState | null = null;
  let pendingMenu: MenuState | null = null;
  let focusMenuOnPaint = false;
  let painting = false;
  let pendingFocus: string | null = null;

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

  const errorAt = (soldierId: string, slot: OrderRingSlot): string | null =>
    model?.errorForOrder?.(soldierId, slot) ?? null;

  const layout = (): void => {
    const soldier = selectedSoldier();
    const pips = root.querySelector<HTMLElement>('.order-token-pips');
    const menuElement = root.querySelector<HTMLElement>('.order-menu');
    if (!soldier || !pips) return;
    const anchor = options.anchorForSoldier(soldier.id);
    if (!anchor) return;
    const mountRect = mount.getBoundingClientRect();
    const x = anchor.left + anchor.width / 2 - mountRect.left;
    const y = anchor.top + anchor.height / 2 - mountRect.top;
    pips.style.left = `${x}px`;
    pips.style.top = `${y}px`;
    // Mirror the rotation controls across the tile centre. The anchor box is
    // the token owner ring, so its width converts board units to screen pixels.
    const scale =
      anchor.width > 0 ? anchor.width / (TOKEN_ART_FRAME.ownerRingRadius * 2) : 1;
    pips.style.setProperty(
      '--pip-offset-x',
      `${(ROTATION_CONTROL_OFFSET_X * scale).toFixed(2)}px`,
    );
    pips.style.setProperty(
      '--pip-offset-y',
      `${(ROTATION_CONTROL_OFFSET_Y * scale).toFixed(2)}px`,
    );
    if (menuElement) {
      const width = mountRect.width || mount.clientWidth;
      const height = mountRect.height || mount.clientHeight;
      const isRing = menuElement.classList.contains('order-ring');
      const extentX = isRing
        ? RING_EXTENT
        : Math.min(SWITCH_EXTENT_X, Math.max(0, width / 2 - 8));
      const extentY = isRing
        ? RING_EXTENT
        : Math.min(SWITCH_EXTENT_Y, Math.max(0, height / 2 - 8));
      menuElement.style.left = `${clamp(x, extentX, width - extentX)}px`;
      menuElement.style.top = `${clamp(y, extentY, height - extentY)}px`;
    }
  };

  const paintPips = (soldier: SoldierState): HTMLElement => {
    const pips = document.createElement('div');
    pips.className = 'order-token-pips';
    pips.setAttribute('role', 'group');
    pips.setAttribute('aria-label', `Orders for ${soldier.name}`);

    const slots: readonly OrderRingSlot[] = orderCapacity(soldier) === 1 ? [0] : [0, 1];
    for (const slot of slots) {
      const kind = orderAt(soldier.id, slot);
      const empty = kind === 'unselected';
      const error = errorAt(soldier.id, slot);
      const isOpen = menu !== null && menu.soldierId === soldier.id && menu.slot === slot;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `order-pip order-pip--${slot}${empty ? ' is-empty' : ''}${isOpen ? ' is-open' : ''}${error ? ' is-invalid' : ''}`;
      button.dataset.ringPip = String(slot);
      button.dataset.slot = String(slot);
      button.dataset.ringFocus = `pip-${slot}`;
      button.textContent = ORDER_PIP_LABELS[kind];
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', String(isOpen));
      button.setAttribute('aria-controls', `order-ring-${slot}`);
      const label = empty ? 'empty' : kindLabel(kind);
      const issue = error ? ` Issue: ${error}` : '';
      button.setAttribute(
        'aria-label',
        `Order ${slot + 1}: ${label}. ${empty ? 'Choose an order' : 'Change or clear this order'}.${issue}`,
      );
      button.title = `Order ${slot + 1}: ${label}${error ? ` — ${error}` : ''}`;
      pips.append(button);
    }
    return pips;
  };

  const paintRing = (soldier: SoldierState, slot: OrderRingSlot): HTMLElement => {
    const current = orderAt(soldier.id, slot);
    const ring = document.createElement('div');
    ring.className = 'order-ring order-menu';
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

    const pair = model?.draft[soldier.id];
    const firstDraft = pair?.[0];
    const firstOrder =
      firstDraft !== undefined && firstDraft.kind !== 'unselected'
        ? draftToOrder(firstDraft)
        : undefined;
    const kinds: DraftOrderKind[] = ORDER_RING_KINDS.filter(
      (kind) => kind !== 'grapple' || canPlanGrapple(soldier, slot, firstOrder),
    );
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

  const switchField = (
    labelText: string,
    field: 'stow' | 'draw',
    items: SoldierState['held'],
    selectedUid: string | undefined,
  ): HTMLLabelElement => {
    const label = makeElement('label', 'order-switch-field');
    label.append(makeElement('span', 'order-switch-label', labelText));
    const select = makeElement('select', 'order-switch-select');
    select.dataset.role = 'switch-field';
    select.dataset.field = field;
    select.dataset.ringFocus = `switch-${field}`;
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '—';
    select.append(placeholder);
    for (const item of items) {
      const option = document.createElement('option');
      option.value = item.uid;
      option.textContent = itemName(item);
      select.append(option);
    }
    select.value = selectedUid ?? '';
    label.append(select);
    return label;
  };

  const paintSwitchEditor = (soldier: SoldierState, slot: OrderRingSlot): HTMLElement => {
    const order = model?.draft[soldier.id]?.[slot];
    const stowUid = order?.kind === 'switch' ? order.stow : undefined;
    const drawUid = order?.kind === 'switch' ? order.draw : undefined;
    const error = errorAt(soldier.id, slot);

    const editor = makeElement('div', 'order-switch-editor order-menu');
    editor.id = `order-ring-${slot}`;
    editor.setAttribute('role', 'dialog');
    editor.setAttribute('aria-label', `Switch Equipment for ${soldier.name}, order ${slot + 1}`);

    const head = makeElement('header', 'order-switch-head');
    const heading = makeElement('div', 'order-switch-heading');
    heading.append(
      makeElement('p', 'order-switch-kicker', `Order ${slot + 1}`),
      makeElement('h3', 'order-switch-title', 'Switch Equipment'),
    );
    const change = makeElement(
      'button',
      `${buttonClass({ size: 'small' })} order-switch-change`,
      'Change type',
    );
    change.type = 'button';
    change.dataset.ringAction = 'change-kind';
    head.append(heading, change);

    const fields = makeElement('div', 'order-switch-fields');
    fields.append(
      switchField('Stow', 'stow', soldier.held, stowUid),
      switchField('Draw', 'draw', soldier.stowed, drawUid),
    );

    const hint = makeElement(
      'p',
      'order-switch-hint',
      'Stow a held item, draw a stowed item, or do both.',
    );

    editor.append(head, fields, hint);
    if (error) {
      const alert = makeElement('p', 'order-switch-error', error);
      alert.setAttribute('role', 'alert');
      editor.append(alert);
    }

    const footer = makeElement('footer', 'order-switch-foot');
    const clear = makeElement(
      'button',
      `${buttonClass({ size: 'small' })} order-switch-clear`,
      'Clear order',
    );
    clear.type = 'button';
    clear.dataset.ringAction = 'clear';
    const done = makeElement(
      'button',
      `${buttonClass({ variant: 'primary', size: 'small' })} order-switch-done`,
      'Done',
    );
    done.type = 'button';
    done.dataset.ringAction = 'done';
    done.dataset.ringFocus = 'switch-done';
    done.disabled = error !== null;
    footer.append(clear, done);
    editor.append(footer);

    return editor;
  };

  const paint = (): void => {
    painting = true;
    try {
      root.replaceChildren();
      const soldier = selectedSoldier();
      if (!model || !soldier) {
        menu = null;
        pendingMenu = null;
        focusMenuOnPaint = false;
        pendingFocus = null;
        root.hidden = true;
        return;
      }
      root.hidden = false;

      root.append(paintPips(soldier));
      if (menu && menu.soldierId === soldier.id) {
        root.append(
          menu.mode === 'verbs'
            ? paintRing(soldier, menu.slot)
            : paintSwitchEditor(soldier, menu.slot),
        );
      }
      layout();

      if (focusMenuOnPaint && menu) {
        focusMenuOnPaint = false;
        const target =
          menu.mode === 'verbs'
            ? (root.querySelector<HTMLButtonElement>('.order-ring-action.is-current') ??
              root.querySelector<HTMLButtonElement>('.order-ring-action') ??
              root.querySelector<HTMLButtonElement>('.order-ring-center'))
            : root.querySelector<HTMLSelectElement>('[data-ring-focus="switch-stow"]');
        target?.focus();
      }
      if (pendingFocus !== null) {
        const key = pendingFocus;
        pendingFocus = null;
        const target =
          root.querySelector<HTMLElement>(`[data-ring-focus="${key}"]:not(:disabled)`) ??
          root.querySelector<HTMLElement>('.order-pip.is-open') ??
          root.querySelector<HTMLElement>('[data-ring-focus^="pip-"]');
        target?.focus();
      }
    } finally {
      painting = false;
    }
  };

  const closeMenu = (restoreFocus: boolean): void => {
    if (!menu) return;
    if (restoreFocus) pendingFocus = `pip-${menu.slot}`;
    pendingMenu = null;
    menu = null;
    focusMenuOnPaint = false;
    paint();
  };

  const openMenu = (soldierId: string, slot: OrderRingSlot): void => {
    if (!model || model.selectedSoldierId !== soldierId) return;
    const soldier = model.state.soldiers.find((candidate) => candidate.id === soldierId);
    if (!soldier || !soldier.alive) return;
    menu = {
      soldierId,
      slot,
      mode: orderAt(soldierId, slot) === 'switch' ? 'switch' : 'verbs',
    };
    pendingFocus = null;
    focusMenuOnPaint = true;
    paint();
  };

  const commitKind = (kind: DraftOrderKind): void => {
    if (!menu) return;
    const { soldierId, slot } = menu;
    const current = orderAt(soldierId, slot);
    if (kind === current) {
      if (kind === 'switch') {
        menu = { soldierId, slot, mode: 'switch' };
        pendingFocus = null;
        focusMenuOnPaint = true;
        paint();
      } else {
        closeMenu(true);
      }
      return;
    }
    menu = null;
    if (kind === 'switch') {
      pendingMenu = { soldierId, slot, mode: 'switch' };
      pendingFocus = null;
      focusMenuOnPaint = true;
    } else {
      pendingMenu = null;
      pendingFocus = `pip-${slot}`;
    }
    options.onSetKind(soldierId, slot, kind);
  };

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (
      !(target instanceof HTMLSelectElement) ||
      target.dataset.role !== 'switch-field' ||
      !menu ||
      menu.mode !== 'switch'
    ) {
      return;
    }
    const { soldierId, slot } = menu;
    const field = target.dataset.field === 'draw' ? 'draw' : 'stow';
    pendingMenu = { ...menu };
    pendingFocus = `switch-${field}`;
    options.onSetSwitch(soldierId, slot, field, target.value === '' ? undefined : target.value);
  });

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
    if (kind === 'close' || kind === 'done') {
      closeMenu(true);
    } else if (kind === 'change-kind') {
      if (menu.mode !== 'switch') return;
      menu = { ...menu, mode: 'verbs' };
      pendingFocus = null;
      focusMenuOnPaint = true;
      paint();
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
      // Only an action initiated inside the menu can carry it across a parent
      // render. External planning updates dismiss the transient menu.
      const keep = pendingMenu;
      pendingMenu = null;
      if (keep && keep.soldierId === next.selectedSoldierId) {
        menu = keep;
      } else {
        menu = null;
        focusMenuOnPaint = false;
      }
      paint();
    },
    openMenu,
    hide: () => {
      model = null;
      menu = null;
      pendingMenu = null;
      focusMenuOnPaint = false;
      pendingFocus = null;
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
