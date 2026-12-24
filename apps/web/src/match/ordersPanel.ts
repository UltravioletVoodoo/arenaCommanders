import {
  defensePreferenceOptionsFor,
  itemName,
  livingSoldiers,
  reactionPreferenceKey,
  reactionPreferenceOptionsFor,
  type DefensePreference,
  type Direction,
  type Item,
  type ReactionAttackPreference,
  type SoldierState,
  type Stance,
  type TileId,
} from '@arena/engine';
import { moveRouteColor } from '../board/overlay';
import { soldierLetter } from '../tokens/model';
import { escapeHtml } from './html';
import type { MoveRegions, MoveRoute } from './movePlanning';
import { directionLabel } from './presentation';
import { plannedAttackGroups, type PlannedAttackGroup } from './plannedAttacks';
import {
  DEFAULT_ORDER_DRAFT,
  DRAFT_ORDER_KINDS,
  DRAFT_ORDER_LABELS,
  withStanceMode,
  type DraftOrder,
  type DraftOrderKind,
  type DraftPair,
  type PlanDraft,
  type PlanValidation,
  type StanceDraft,
} from './planning';
import { HUMAN_SEAT, type MatchView } from './session';
import './match.css';

export type OrderSlot = 0 | 1;

type StancePreference = DefensePreference | ReactionAttackPreference;

export interface PickedDestination {
  readonly soldierId: string;
  readonly index: OrderSlot;
}

/** Board-driven move planning state for the currently selected soldier. */
export interface PlannerContext {
  readonly selectedSoldierId: string;
  readonly region: MoveRegions;
  readonly destination: TileId | null;
  readonly route: MoveRoute | null;
  /** Facing committed with the final planned Move (or current facing). */
  readonly facing: Direction;
  /** Tile where the planned facing marker is drawn. */
  readonly facingTile: TileId;
  /** False when the soldier cannot turn (grappled, D30). */
  readonly canRotate: boolean;
}

export type OrdersPanelAction =
  | {
      readonly type: 'setKind';
      readonly soldierId: string;
      readonly index: OrderSlot;
      readonly kind: DraftOrderKind;
    }
  | {
      readonly type: 'setSwitch';
      readonly soldierId: string;
      readonly index: OrderSlot;
      readonly field: 'stow' | 'draw';
      readonly uid: string | undefined;
    }
  | { readonly type: 'setStance'; readonly soldierId: string; readonly stance: Stance }
  | { readonly type: 'pickDestination'; readonly soldierId: string; readonly index: OrderSlot }
  | { readonly type: 'rotate'; readonly soldierId: string; readonly delta: -1 | 1 }
  | { readonly type: 'selectSoldier'; readonly soldierId: string }
  | { readonly type: 'clear' }
  | { readonly type: 'lock' };

export interface OrdersPanelOptions {
  readonly onAction: (action: OrdersPanelAction) => void;
  /** Hovering or keyboard-focusing an order row highlights that beat on the board. */
  readonly onFocusOrder?: (beat: { readonly soldierId: string; readonly index: OrderSlot } | null) => void;
}

export interface OrdersPanel {
  readonly element: HTMLElement;
  render(
    view: MatchView,
    draft: PlanDraft,
    validation: PlanValidation,
    picking: PickedDestination | null,
    planner?: PlannerContext | null,
    stances?: StanceDraft,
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

function attackReachSummary(attack: PlannedAttackGroup): string {
  const chips: string[] = [];
  if (attack.melee.maxReach > 0) {
    chips.push(
      `<span class="order-attack-mode order-attack-mode--melee">Melee ${attack.melee.maxReach}</span>`,
    );
  }
  if (attack.ranged.maxReach > 0) {
    chips.push(
      `<span class="order-attack-mode order-attack-mode--ranged">Ranged up to ${attack.ranged.maxReach}</span>`,
    );
  }
  return chips.join('');
}

function renderOrderRow(
  soldier: SoldierState,
  index: OrderSlot,
  order: DraftOrder,
  error: string | null,
  picking: PickedDestination | null,
  attack: PlannedAttackGroup | undefined,
): string {
  const kindOptions = DRAFT_ORDER_KINDS.map(
    (kind) =>
      `<option value="${kind}"${kind === order.kind ? ' selected' : ''}>${escapeHtml(DRAFT_ORDER_LABELS[kind])}</option>`,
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
  } else if (order.kind === 'attack' && attack) {
    extra = `<p class="order-attack-note">${attackReachSummary(attack)}<span class="order-attack-copy">Targets chosen at execution · preview on board</span></p>`;
  }

  const errorMarkup = error
    ? `<p class="order-error" role="alert">${escapeHtml(error)}</p>`
    : '';

  return `<div class="order-row${error ? ' has-error' : ''}${order.kind === 'attack' ? ' order-row--attack' : ''}" data-order-beat data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}">
    <label class="order-kind-field">
      <span class="order-slot-label">Order ${index + 1}</span>
      <select data-role="order-kind" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}">${kindOptions}</select>
    </label>
    ${extra}
    ${errorMarkup}
  </div>`;
}

function renderRouteSummary(route: MoveRoute, colorIndex: number): string {
  const color = moveRouteColor(colorIndex);
  const steps = route.legs.reduce((total, leg) => total + leg.length, 0);
  const moveLabel = route.moves === 2 ? '2 Moves' : '1 Move';
  const splitLabel = route.moves === 2 ? ' · ◇ first Move ends' : '';
  return `<div class="move-routes">
    <p class="move-routes-title">Planned path</p>
    <div class="move-route-card" aria-label="Planned move path" style="--route-color:${color}">
      <span class="move-route-swatch" aria-hidden="true"></span>
      <span class="move-route-meta">${steps} step${steps === 1 ? '' : 's'} · ${moveLabel}${splitLabel}</span>
    </div>
    <p class="move-route-note">${escapeHtml('Path shown on the board — committed when you lock orders.')}</p>
  </div>`;
}

function renderRotationControls(planner: PlannerContext): string {
  const disabled = planner.canRotate ? '' : ' disabled';
  const note = planner.canRotate
    ? 'Rotate on the board or with these buttons. Turning in place spends a Move order.'
    : 'Grappled: this soldier cannot move or turn.';
  return `<div class="move-facing">
    <div class="move-facing-head">
      <span class="move-facing-title">Final facing</span>
      <span class="move-facing-value">${escapeHtml(directionLabel(planner.facing))}</span>
    </div>
    <div class="move-facing-controls">
      <button type="button" class="move-rotate-btn" data-action="rotate" data-soldier-id="${escapeHtml(planner.selectedSoldierId)}" data-delta="-1" aria-label="Rotate counterclockwise" title="Rotate counterclockwise"${disabled}>↺ CCW</button>
      <button type="button" class="move-rotate-btn" data-action="rotate" data-soldier-id="${escapeHtml(planner.selectedSoldierId)}" data-delta="1" aria-label="Rotate clockwise" title="Rotate clockwise"${disabled}>↻ CW</button>
    </div>
    <p class="move-facing-note">${escapeHtml(note)}</p>
  </div>`;
}

function renderMovePlanner(planner: PlannerContext, colorIndex: number): string {
  const { region, route } = planner;
  const reachable = region.oneMove.length + region.twoMoves.length;
  let hint: string;
  if (region.speed <= 0) {
    hint = 'This soldier cannot change tiles (speed 0), but can still rotate in place.';
  } else if (reachable === 0) {
    hint = 'No tile is reachable.';
  } else {
    hint = 'Drag the soldier to a highlighted tile on the board to set movement.';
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
    ${route ? renderRouteSummary(route, colorIndex) : ''}
    ${renderRotationControls(planner)}
  </div>`;
}

function preferenceKey(preference: StancePreference): string {
  if ('kind' in preference) {
    return preference.kind === 'dodge' ? 'dodge' : `parry:${preference.itemUid}`;
  }
  return `attack:${reactionPreferenceKey(preference)}`;
}

function availableStancePreferences(
  soldier: SoldierState,
  mode: Stance['mode'],
): { readonly preference: StancePreference; readonly label: string }[] {
  return mode === 'aggressive'
    ? reactionPreferenceOptionsFor(soldier).map((option) => ({
        preference: option.preference,
        label: option.label,
      }))
    : defensePreferenceOptionsFor(soldier).map((option) => ({
        preference: option.preference,
        label: option.label,
      }));
}

function includedStancePreferences(stance: Stance): readonly StancePreference[] {
  return stance.mode === 'aggressive' ? stance.reactions : stance.defenses;
}

function withStancePreferences(
  stance: Stance,
  preferences: readonly StancePreference[],
): Stance {
  return stance.mode === 'aggressive'
    ? { ...stance, reactions: preferences as readonly ReactionAttackPreference[] }
    : { ...stance, defenses: preferences as readonly DefensePreference[] };
}

function renderStance(soldier: SoldierState, stance: Stance): string {
  const mode = stance.mode;
  const available = availableStancePreferences(soldier, mode);
  const labelByKey = new Map(available.map((option) => [preferenceKey(option.preference), option.label]));
  const included = includedStancePreferences(stance);
  const includedKeys = new Set(included.map(preferenceKey));
  const remaining = available.filter((option) => !includedKeys.has(preferenceKey(option.preference)));

  const rows = included
    .map((preference, index) => {
      const key = preferenceKey(preference);
      const label = labelByKey.get(key) ?? 'Unavailable preference';
      return `<li class="stance-pref">
        <span class="stance-pref-label">${escapeHtml(label)}</span>
        <span class="stance-pref-controls">
          <button type="button" class="stance-pref-btn" data-action="stance-move" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}" data-dir="-1" aria-label="Move up" title="Move up"${index === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="stance-pref-btn" data-action="stance-move" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}" data-dir="1" aria-label="Move down" title="Move down"${index === included.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" class="stance-pref-btn" data-action="stance-remove" data-soldier-id="${escapeHtml(soldier.id)}" data-index="${index}" aria-label="Remove preference" title="Remove preference">✕</button>
        </span>
      </li>`;
    })
    .join('');

  const emptyText =
    mode === 'aggressive'
      ? 'No reaction weapon chosen — this soldier will not react offensively.'
      : 'No defense chosen — this soldier will take the hit.';
  const list = rows
    ? `<ol class="stance-prefs">${rows}</ol>`
    : `<p class="stance-empty">${escapeHtml(emptyText)}</p>`;

  const addMarkup =
    remaining.length > 0
      ? `<label class="stance-add-field">
          <span>Add preference</span>
          <select data-role="stance-add" data-soldier-id="${escapeHtml(soldier.id)}">
            <option value="">—</option>
            ${remaining
              .map(
                (option, index) =>
                  `<option value="${index}">${escapeHtml(option.label)}</option>`,
              )
              .join('')}
          </select>
        </label>`
      : '';

  const hint =
    mode === 'aggressive'
      ? 'Reaction is spent on the first Opportunity Attack or Pre-Emptive Strike; top of the list wins.'
      : 'Reaction is kept for defense; the first legal choice in the list is used.';
  const orderHeading =
    mode === 'aggressive' ? 'Reaction attack priority' : 'Defense priority';

  return `<div class="order-stance" data-mode="${mode}">
    <div class="stance-head">
      <span class="stance-title">Reaction</span>
      <div class="stance-toggle" role="group" aria-label="Reaction stance for ${escapeHtml(soldier.name)}">
        <button type="button" class="stance-btn${mode === 'aggressive' ? ' is-active' : ''}" data-action="set-stance-mode" data-soldier-id="${escapeHtml(soldier.id)}" data-mode="aggressive" aria-pressed="${mode === 'aggressive'}">Aggressive</button>
        <button type="button" class="stance-btn${mode === 'defensive' ? ' is-active' : ''}" data-action="set-stance-mode" data-soldier-id="${escapeHtml(soldier.id)}" data-mode="defensive" aria-pressed="${mode === 'defensive'}">Defensive</button>
      </div>
    </div>
    <p class="stance-hint">${escapeHtml(hint)}</p>
    <div class="stance-priority">
      <span class="stance-priority-title">${escapeHtml(orderHeading)}</span>
      ${list}
      ${addMarkup}
    </div>
  </div>`;
}

function renderSoldier(
  soldier: SoldierState,
  pair: DraftPair,
  stance: Stance,
  errors: readonly [string | null, string | null],
  picking: PickedDestination | null,
  planner: PlannerContext | null,
  attacks: ReadonlyMap<string, PlannedAttackGroup>,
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
    ${renderOrderRow(soldier, 0, pair[0], errors[0], picking, attacks.get(`${soldier.id}:0`))}
    ${renderOrderRow(soldier, 1, pair[1], errors[1], picking, attacks.get(`${soldier.id}:1`))}
    ${renderStance(soldier, stance)}
    ${selected && planner ? renderMovePlanner(planner, soldier.index) : ''}
  </article>`;
}

export function createOrdersPanel(options: OrdersPanelOptions): OrdersPanel {
  const root = document.createElement('section');
  root.className = 'orders-panel';
  root.setAttribute('aria-label', 'Orders');
  root.hidden = true;

  let lastState: MatchView['state'] | null = null;
  let lastStances: StanceDraft = {};
  let activeBeatKey: string | null = null;

  const beatFromTarget = (
    target: EventTarget | null,
  ): { readonly soldierId: string; readonly index: OrderSlot } | null => {
    if (!(target instanceof Element)) return null;
    const row = target.closest<HTMLElement>('[data-order-beat]');
    if (!row || !root.contains(row)) return null;
    const soldierId = row.dataset.soldierId;
    const index = row.dataset.index;
    if (!soldierId || (index !== '0' && index !== '1')) return null;
    return { soldierId, index: index === '1' ? 1 : 0 };
  };

  const setActiveBeat = (
    beat: { readonly soldierId: string; readonly index: OrderSlot } | null,
  ): void => {
    const key = beat ? `${beat.soldierId}:${beat.index}` : null;
    if (key === activeBeatKey) return;
    activeBeatKey = key;
    options.onFocusOrder?.(beat);
  };

  root.addEventListener('pointerover', (event) => {
    setActiveBeat(beatFromTarget(event.target));
  });
  root.addEventListener('pointerleave', () => {
    setActiveBeat(null);
  });
  root.addEventListener('focusin', (event) => {
    setActiveBeat(beatFromTarget(event.target));
  });
  root.addEventListener('focusout', (event) => {
    const from = beatFromTarget(event.target);
    if (!from) return;
    const to = beatFromTarget(event.relatedTarget);
    if (!to || to.soldierId !== from.soldierId || to.index !== from.index) {
      setActiveBeat(null);
    }
  });

  const soldierFor = (soldierId: string): SoldierState | undefined =>
    lastState?.soldiers.find((soldier) => soldier.id === soldierId);
  const stanceFor = (soldier: SoldierState): Stance =>
    lastStances[soldier.id] ?? soldier.stance;
  const commitStance = (soldier: SoldierState, stance: Stance): void => {
    options.onAction({ type: 'setStance', soldierId: soldier.id, stance });
  };

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const soldierId = target.dataset.soldierId;
    if (!soldierId) return;
    if (target.dataset.role === 'stance-add') {
      const soldier = soldierFor(soldierId);
      if (!soldier) return;
      const stance = stanceFor(soldier);
      const included = includedStancePreferences(stance);
      const includedKeys = new Set(included.map(preferenceKey));
      const remaining = availableStancePreferences(soldier, stance.mode).filter(
        (option) => !includedKeys.has(preferenceKey(option.preference)),
      );
      const choice = target.value === '' ? undefined : remaining[Number(target.value)];
      if (!choice) return;
      commitStance(
        soldier,
        withStancePreferences(stance, [...included, choice.preference]),
      );
      return;
    }
    const index = slotFromDataset(target.dataset.index);
    if (target.dataset.role === 'order-kind') {
      options.onAction({
        type: 'setKind',
        soldierId,
        index,
        kind: target.value as DraftOrderKind,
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
    if (action === 'set-stance-mode') {
      const soldier = button.dataset.soldierId ? soldierFor(button.dataset.soldierId) : undefined;
      if (!soldier) return;
      const mode = button.dataset.mode === 'aggressive' ? 'aggressive' : 'defensive';
      commitStance(soldier, withStanceMode(stanceFor(soldier), soldier, mode));
      return;
    }
    if (action === 'stance-move' || action === 'stance-remove') {
      const soldier = button.dataset.soldierId ? soldierFor(button.dataset.soldierId) : undefined;
      if (!soldier) return;
      const stance = stanceFor(soldier);
      const preferences = [...includedStancePreferences(stance)];
      const index = Number(button.dataset.index);
      if (!Number.isInteger(index) || index < 0 || index >= preferences.length) return;
      if (action === 'stance-remove') {
        preferences.splice(index, 1);
      } else {
        const delta = button.dataset.dir === '1' ? 1 : -1;
        const targetIndex = index + delta;
        if (targetIndex < 0 || targetIndex >= preferences.length) return;
        const moved = preferences[index]!;
        preferences[index] = preferences[targetIndex]!;
        preferences[targetIndex] = moved;
      }
      commitStance(soldier, withStancePreferences(stance, preferences));
      return;
    }
    if (action === 'select-soldier') {
      const soldierId = button.dataset.soldierId;
      if (!soldierId) return;
      options.onAction({ type: 'selectSoldier', soldierId });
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
      return;
    }
    if (action === 'rotate') {
      const soldierId = button.dataset.soldierId;
      if (!soldierId) return;
      options.onAction({
        type: 'rotate',
        soldierId,
        delta: button.dataset.delta === '1' ? 1 : -1,
      });
    }
  });

  const render = (
    view: MatchView,
    draft: PlanDraft,
    validation: PlanValidation,
    picking: PickedDestination | null,
    planner: PlannerContext | null = null,
    stances: StanceDraft = {},
  ): void => {
    root.hidden = false;
    lastState = view.state;
    lastStances = stances;
    // Rebuilding the rows drops any hover; keyboard focus is replaced too.
    setActiveBeat(null);
    const attackGroups = new Map<string, PlannedAttackGroup>();
    for (const group of plannedAttackGroups(view.state, HUMAN_SEAT, draft)) {
      for (const index of group.orders) {
        attackGroups.set(`${group.soldierId}:${index}`, group);
      }
    }
    const soldiers = livingSoldiers(view.state, HUMAN_SEAT);
    const cards = soldiers
      .map((soldier) => {
        const pair = draft[soldier.id] ?? ([DEFAULT_ORDER_DRAFT, DEFAULT_ORDER_DRAFT] as const);
        const errors: readonly [string | null, string | null] =
          validation.errors[soldier.id] ?? [null, null];
        return renderSoldier(
          soldier,
          pair,
          stanceFor(soldier),
          errors,
          picking,
          planner,
          attackGroups,
        );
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
        <span class="seat-badge seat-p${HUMAN_SEAT + 1}">Player ${HUMAN_SEAT + 1}</span>
      </header>
      <p class="orders-sub">Write two orders and a reaction stance per living soldier. Keep them secret from your opponent.</p>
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
