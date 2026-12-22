import {
  ORDER_KINDS,
  ORDER_LABELS,
  itemName,
  livingSoldiers,
  type Item,
  type OrderKind,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import { moveRouteColor, moveRouteLetter } from '../board/overlay';
import { soldierLetter } from '../tokens/model';
import { escapeHtml } from './html';
import type { MoveRegions, MoveRoute } from './movePlanning';
import {
  DO_NOTHING_DRAFT,
  type DraftOrder,
  type DraftPair,
  type PlanDraft,
  type PlanValidation,
} from './planning';
import type { MatchView } from './session';
import './match.css';

export type OrderSlot = 0 | 1;

export interface PickedDestination {
  readonly soldierId: string;
  readonly index: OrderSlot;
}

/** Board-driven move planning state for the currently selected soldier. */
export interface PlannerContext {
  readonly selectedSoldierId: string;
  readonly region: MoveRegions;
  readonly destination: TileId | null;
  readonly routes: readonly MoveRoute[];
  readonly selectedRouteIndex: number | null;
}

export type OrdersPanelAction =
  | {
      readonly type: 'setKind';
      readonly soldierId: string;
      readonly index: OrderSlot;
      readonly kind: OrderKind;
    }
  | {
      readonly type: 'setSwitch';
      readonly soldierId: string;
      readonly index: OrderSlot;
      readonly field: 'stow' | 'draw';
      readonly uid: string | undefined;
    }
  | { readonly type: 'pickDestination'; readonly soldierId: string; readonly index: OrderSlot }
  | { readonly type: 'selectSoldier'; readonly soldierId: string }
  | { readonly type: 'selectRoute'; readonly routeIndex: number }
  | { readonly type: 'clear' }
  | { readonly type: 'lock' };

export interface OrdersPanelOptions {
  readonly onAction: (action: OrdersPanelAction) => void;
}

export interface OrdersPanel {
  readonly element: HTMLElement;
  render(
    view: MatchView,
    draft: PlanDraft,
    validation: PlanValidation,
    picking: PickedDestination | null,
    planner?: PlannerContext | null,
  ): void;
  hide(): void;
  destroy(): void;
}

function slotFromDataset(value: string | undefined): OrderSlot {
  return value === '1' ? 1 : 0;
}

function itemOptions(items: readonly Item[], selected: string | undefined): string {
  const placeholder = `<option value="">—</option>`;
  const options = items.map(
    (item) =>
      `<option value="${escapeHtml(item.uid)}"${item.uid === selected ? ' selected' : ''}>${escapeHtml(itemName(item))}</option>`,
  );
  return placeholder + options.join('');
}

function renderOrderRow(
  soldier: SoldierState,
  index: OrderSlot,
  order: DraftOrder,
  error: string | null,
  picking: PickedDestination | null,
): string {
  const kindOptions = ORDER_KINDS.map(
    (kind) =>
      `<option value="${kind}"${kind === order.kind ? ' selected' : ''}>${escapeHtml(ORDER_LABELS[kind])}</option>`,
  ).join('');

  const isPicking =
    picking !== null && picking.soldierId === soldier.id && picking.index === index;

  let extra = '';
  if (order.kind === 'move') {
    const hasDestination = order.tile !== undefined;
    extra = `<button type="button" class="order-pick${isPicking ? ' is-picking' : ''}" data-action="pick-destination" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}" aria-pressed="${isPicking}">
      ${isPicking ? 'Click a board tile…' : hasDestination ? 'Destination chosen' : 'Choose destination'}
    </button>`;
  } else if (order.kind === 'switch') {
    extra = `<div class="order-switch-fields">
      <label class="order-field"><span>Stow</span><select data-role="switch-field" data-field="stow" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}">${itemOptions(soldier.held, order.stow)}</select></label>
      <label class="order-field"><span>Draw</span><select data-role="switch-field" data-field="draw" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}">${itemOptions(soldier.stowed, order.draw)}</select></label>
    </div>`;
  }

  const errorMarkup = error
    ? `<p class="order-error" role="alert">${escapeHtml(error)}</p>`
    : '';

  return `<div class="order-row${error ? ' has-error' : ''}">
    <label class="order-kind-field">
      <span class="order-slot-label">Order ${index + 1}</span>
      <select data-role="order-kind" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}">${kindOptions}</select>
    </label>
    ${extra}
    ${errorMarkup}
  </div>`;
}

function renderRouteList(planner: PlannerContext): string {
  if (planner.routes.length === 0) return '';
  const multiple = planner.routes.length > 1;
  const buttons = planner.routes
    .map((route, index) => {
      const selected = index === planner.selectedRouteIndex;
      const color = moveRouteColor(index);
      const steps = route.legs.reduce((total, leg) => total + leg.length, 0);
      const moveLabel = route.moves === 2 ? '2 Moves' : '1 Move';
      const splitLabel = route.moves === 2 ? ' · ◇ first Move ends' : '';
      return `<button type="button" class="move-route-btn${selected ? ' is-selected' : ''}" data-action="select-route" data-route-index="${index}" aria-pressed="${selected}" style="--route-color:${color}">
        <span class="move-route-swatch" aria-hidden="true"></span>
        <span class="move-route-label">Route ${moveRouteLetter(index)}</span>
        <span class="move-route-meta">${steps} step${steps === 1 ? '' : 's'} · ${moveLabel}${splitLabel}</span>
      </button>`;
    })
    .join('');
  const note = multiple
    ? 'The bold route is planned on the board. Pick another to revise the path.'
    : 'Auto-generated path previewed on the board.';
  return `<div class="move-routes">
    <p class="move-routes-title">${multiple ? 'Choose a route' : 'Planned route'}</p>
    <div class="move-route-list" role="group" aria-label="Move routes">${buttons}</div>
    <p class="move-route-note">${escapeHtml(note)}</p>
  </div>`;
}

function renderMovePlanner(planner: PlannerContext): string {
  const { region, routes } = planner;
  const reachable = region.oneMove.length + region.twoMoves.length;
  let hint: string;
  if (region.speed <= 0) {
    hint = 'This soldier cannot move (speed 0).';
  } else if (reachable === 0) {
    hint = 'No unoccupied tile is reachable.';
  } else {
    hint = 'Right-click a highlighted tile on the board to set movement.';
  }
  return `<div class="move-planner">
    <div class="move-planner-head">
      <span class="move-planner-title">Move range</span>
      <span class="move-planner-speed">Speed ${region.speed}</span>
    </div>
    <div class="move-legend">
      <span class="move-legend-item move-legend-item--1"><i></i>1 Move</span>
      <span class="move-legend-item move-legend-item--2"><i></i>2 Moves</span>
    </div>
    <p class="move-hint">${escapeHtml(hint)}</p>
    ${routes.length > 0 ? renderRouteList(planner) : ''}
  </div>`;
}

function renderSoldier(
  soldier: SoldierState,
  pair: DraftPair,
  errors: readonly [string | null, string | null],
  picking: PickedDestination | null,
  planner: PlannerContext | null,
): string {
  const held = soldier.held.length > 0 ? soldier.held.map(itemName).join(' + ') : 'unarmed';
  const selected = planner !== null && planner.selectedSoldierId === soldier.id;
  return `<article class="order-soldier${selected ? ' is-selected' : ''}">
    <header class="order-soldier-head">
      <button type="button" class="order-soldier-select" data-action="select-soldier" data-soldier-id="${escapeHtml(soldier.id)}" aria-pressed="${selected}">
        <span class="order-letter">${soldierLetter(soldier.index)}</span>
        <span class="order-holder">${escapeHtml(held)}</span>
      </button>
    </header>
    ${renderOrderRow(soldier, 0, pair[0], errors[0], picking)}
    ${renderOrderRow(soldier, 1, pair[1], errors[1], picking)}
    ${selected && planner ? renderMovePlanner(planner) : ''}
  </article>`;
}

export function createOrdersPanel(options: OrdersPanelOptions): OrdersPanel {
  const root = document.createElement('section');
  root.className = 'orders-panel';
  root.setAttribute('aria-label', 'Orders');
  root.hidden = true;

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const soldierId = target.dataset.soldierId;
    if (!soldierId) return;
    const index = slotFromDataset(target.dataset.index);
    if (target.dataset.role === 'order-kind') {
      options.onAction({
        type: 'setKind',
        soldierId,
        index,
        kind: target.value as OrderKind,
      });
      return;
    }
    if (target.dataset.role === 'switch-field') {
      const field = target.dataset.field === 'draw' ? 'draw' : 'stow';
      options.onAction({
        type: 'setSwitch',
        soldierId,
        index,
        field,
        uid: target.value === '' ? undefined : target.value,
      });
    }
  });

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'clear') {
      options.onAction({ type: 'clear' });
      return;
    }
    if (action === 'lock') {
      options.onAction({ type: 'lock' });
      return;
    }
    if (action === 'select-soldier') {
      const soldierId = button.dataset.soldierId;
      if (!soldierId) return;
      options.onAction({ type: 'selectSoldier', soldierId });
      return;
    }
    if (action === 'select-route') {
      const routeIndex = Number(button.dataset.routeIndex);
      if (!Number.isInteger(routeIndex) || routeIndex < 0) return;
      options.onAction({ type: 'selectRoute', routeIndex });
      return;
    }
    if (action === 'pick-destination') {
      const soldierId = button.dataset.soldierId;
      if (!soldierId) return;
      options.onAction({
        type: 'pickDestination',
        soldierId,
        index: slotFromDataset(button.dataset.index),
      });
    }
  });

  const render = (
    view: MatchView,
    draft: PlanDraft,
    validation: PlanValidation,
    picking: PickedDestination | null,
    planner: PlannerContext | null = null,
  ): void => {
    root.hidden = false;
    const soldiers = livingSoldiers(view.state, view.viewer);
    const cards = soldiers
      .map((soldier) => {
        const pair = draft[soldier.id] ?? ([DO_NOTHING_DRAFT, DO_NOTHING_DRAFT] as const);
        const errors: readonly [string | null, string | null] =
          validation.errors[soldier.id] ?? [null, null];
        return renderSoldier(soldier, pair, errors, picking, planner);
      })
      .join('');

    const body =
      soldiers.length > 0
        ? cards
        : '<p class="orders-empty">No living soldiers remain to give orders.</p>';
    const hint = validation.valid
      ? '<p class="orders-hint">Both orders per soldier are legal. Lock when ready.</p>'
      : '<p class="orders-hint orders-hint--error">Fix the highlighted orders before locking.</p>';

    root.innerHTML = `<header class="orders-head">
        <div>
          <p class="orders-kicker">Round ${view.round}</p>
          <h2 class="orders-title">Orders</h2>
        </div>
        <span class="seat-badge seat-p${view.viewer + 1}">Player ${view.viewer + 1}</span>
      </header>
      <p class="orders-sub">Write two orders per living soldier. Keep them secret from your opponent.</p>
      <div class="orders-list">${body}</div>
      <footer class="orders-foot">
        ${hint}
        <div class="orders-actions">
          <button type="button" class="panel-btn" data-action="clear">Clear</button>
          <button type="button" class="panel-btn panel-btn--primary" data-action="lock"${validation.valid ? '' : ' disabled'}>Lock orders</button>
        </div>
      </footer>`;
  };

  return {
    element: root,
    render,
    hide: () => {
      root.hidden = true;
    },
    destroy: () => {
      root.remove();
    },
  };
}
