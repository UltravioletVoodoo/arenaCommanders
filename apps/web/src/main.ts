import './styles/app.css';
import {
  movementSpeed,
  type Direction,
  type Prompt,
  type SoldierState,
  type Stance,
  type TileId,
} from '@arena/engine';
import {
  createBoardView,
  type AttackReachOverlay,
  type OrderHighlight,
  type RotationOverlay,
} from './board/board';
import { createHoverCallout } from './inspector/hoverCallout';
import { createInspectorPanel } from './inspector/inspector';
import { markersFromState, tokenFromSoldier, tokensFromState } from './match/boardTokens';
import {
  attackOptionForTarget,
  attackTargetsFor,
  legalAttackPrompt,
} from './match/attackTargets';
import { hoverAttackIndicator, type PendingAttackIndicator } from './match/attackIndicator';
import { activationTargetsFor } from './match/activationTargets';
import { createEventLog } from './match/eventLog';
import {
  executionMoves,
  extendMovePath,
  moveRegions,
  moveRouteFromPath,
  plannedMoveFor,
  plannedMoves,
  shortestMoveRoute,
  type MoveRegions,
  type MoveRoute,
} from './match/movePlanning';
import { createCommandDock } from './match/commandDock';
import { createOrderRing } from './match/orderRing';
import { createReactionControl } from './match/reactionControl';
import { plannedAttackGroups } from './match/plannedAttacks';
import {
  applyMovePlan,
  createPlanDraft,
  createStanceDraft,
  draftOrderCount,
  draftToPlan,
  facingForPath,
  plannedFacingFor,
  rotateDraftFacing,
  setDraftStance,
  setOrderKind as setDraftOrderKind,
  setSwitchField as setDraftSwitchField,
  validateDraft,
  type DraftOrderKind,
  type MoveLegPlan,
  type PlanDraft,
  type StanceDraft,
} from './match/planning';
import { createPromptCard } from './match/promptCard';
import {
  HUMAN_SEAT,
  defaultMatchConfig,
  type MatchConfig,
  type MatchView,
} from './match/session';
import { createMainMenu } from './menu/mainMenu';
import { createMusterView } from './muster/musterView';
import type { MusterRoster } from './muster/roster';
import { aiPresetForSeed, type PresetId } from './match/presets';
import { createMatchPresenter } from './match/presenter';
import { createBoardAnimator } from './animation/animator';
import { createVictoryOverlay } from './match/victoryOverlay';
import {
  heldItemNames,
  soldierLetter,
  type TokenSoldier,
  type TokenVariant,
} from './tokens/model';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('#app mount point is missing');
}

app.innerHTML = `
  <div id="menu-root"></div>
  <div id="muster-root"></div>
  <div class="app-shell" hidden>
    <header class="topbar">
      <div class="brand">
        <svg class="brand-mark" viewBox="0 0 40 44" aria-hidden="true">
          <polygon points="36,22 28,35.86 12,35.86 4,22 12,8.14 28,8.14" fill="none" stroke="currentColor" stroke-width="1.6"/>
          <polygon points="30,22 25,30.66 15,30.66 10,22 15,13.34 25,13.34" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>
          <circle cx="20" cy="22" r="2.4" fill="currentColor"/>
        </svg>
        <div class="brand-copy">
          <h1>Arena Commanders</h1>
          <p>Local vs AI arena</p>
        </div>
      </div>
      <div class="controls">
        <button
          type="button"
          class="view-btn panel-toggle"
          id="inspector-toggle"
          aria-pressed="false"
          aria-controls="inspector"
          title="Show or hide the soldier inspector."
        >Inspector</button>
      </div>
    </header>

    <main class="workspace">
      <div class="stage" id="stage">
        <div class="board-mount" id="board-mount"></div>
      </div>
      <aside class="log-slot" id="event-log-mount"></aside>
    </main>

    <footer class="statusbar">
      <div class="legend" aria-label="Deployment zones">
        <span class="legend-item legend-p1"><i></i>Player 1<span class="legend-side" id="legend-side-p1"></span></span>
        <span class="legend-item legend-p2"><i></i>Player 2<span class="legend-side" id="legend-side-p2"></span></span>
      </div>
      <p class="status-text" id="status-text" aria-live="polite"></p>
    </footer>
  </div>
`;

const menuRoot = app.querySelector<HTMLElement>('#menu-root')!;
const musterRoot = app.querySelector<HTMLElement>('#muster-root')!;
const appShell = app.querySelector<HTMLElement>('.app-shell')!;
const boardMount = app.querySelector<HTMLDivElement>('#board-mount')!;
const workspace = app.querySelector<HTMLElement>('.workspace')!;
const stage = app.querySelector<HTMLElement>('#stage')!;
const logMount = app.querySelector<HTMLElement>('#event-log-mount')!;
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const legendSideP1 = app.querySelector<HTMLSpanElement>('#legend-side-p1')!;
const legendSideP2 = app.querySelector<HTMLSpanElement>('#legend-side-p2')!;
const toggleButton = app.querySelector<HTMLButtonElement>('#inspector-toggle')!;

/** Board-driven move planning state for the currently selected soldier. */
interface PlannerContext {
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

type PlanningAction =
  | {
      readonly type: 'setKind';
      readonly soldierId: string;
      readonly index: 0 | 1;
      readonly kind: DraftOrderKind;
    }
  | {
      readonly type: 'setSwitch';
      readonly soldierId: string;
      readonly index: 0 | 1;
      readonly field: 'stow' | 'draw';
      readonly uid: string | undefined;
    }
  | { readonly type: 'setStance'; readonly soldierId: string; readonly stance: Stance }
  | { readonly type: 'lock' };

let draft: PlanDraft = {};
let stanceDraft: StanceDraft = {};
let draftKey: string | null = null;
let selectedSoldierId: string | null = null;
interface SoldierDragState {
  readonly soldierId: string;
  readonly baselineDraft: PlanDraft;
  path: readonly TileId[];
}
let soldierDrag: SoldierDragState | null = null;
let tokenByTile = new Map<TileId, TokenSoldier>();
let soldierById = new Map<string, (typeof presenter.view.state.soldiers)[number]>();
let tokenVariant: TokenVariant = 'medallion';

const board = createBoardView(boardMount, {
  orientation: 'p1-bottom',
  tokens: [],
  markers: [],
  tokenVariant,
  onSelect: handleBoardSelect,
  onTileActivate: handleBoardTileActivate,
  onHover: handleBoardHover,
  onContextTile: handleBoardContext,
  onRotate: handleBoardRotate,
  onSoldierDragStart: handleSoldierDragStart,
  onSoldierDragMove: handleSoldierDragMove,
  onSoldierDragEnd: handleSoldierDragEnd,
  onSoldierDragCancel: handleSoldierDragCancel,
});

const animator = createBoardAnimator(board);
const reducedMotion =
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const presenter = createMatchPresenter(defaultMatchConfig(), {
  player: animator,
  reducedMotion,
});

const callout = createHoverCallout({
  anchorForTile: (tile) => board.getTileClientRect(tile),
});

const soldierAnchor = (soldierId: string): DOMRect | null =>
  (board.getPreviewTokenNode(soldierId) ?? board.getTokenNode(soldierId))?.getBoundingClientRect() ??
  null;

const orderRing = createOrderRing(boardMount, {
  anchorForSoldier: soldierAnchor,
  onSetKind: (soldierId, index, kind) => {
    handlePlanningAction({ type: 'setKind', soldierId, index, kind });
  },
  onSetSwitch: (soldierId, index, field, uid) => {
    handlePlanningAction({ type: 'setSwitch', soldierId, index, field, uid });
  },
});

const reactionControl = createReactionControl(boardMount, {
  anchorForSoldier: soldierAnchor,
  onSetStance: (soldierId, stance) => {
    handlePlanningAction({ type: 'setStance', soldierId, stance });
  },
});

const commandDock = createCommandDock({
  onLock: () => handlePlanningAction({ type: 'lock' }),
});
stage.append(commandDock.element);

// The inspector starts closed; it opens from the toolbar toggle or by
// right-clicking a soldier on the board. Its viewer is always the human seat.
const inspector = createInspectorPanel(workspace, {
  state: presenter.view.state,
  viewer: HUMAN_SEAT,
  selectedId: null,
  open: false,
  onSelectSoldier: (soldier) => {
    board.setSelectedTile(soldier.tile);
    inspector.setSelectedId(soldier.id);
    renderStatus();
    refreshHoverCallout();
  },
  onOpenChange: (open) => {
    toggleButton.setAttribute('aria-pressed', String(open));
    if (open) callout.hide();
    if (!open) toggleButton.focus();
    refreshHoverCallout();
  },
});

const eventLog = createEventLog();
logMount.append(eventLog.element);

const promptCard = createPromptCard({
  onChoose: (decision) => presenter.answer(decision),
});

toggleButton.setAttribute('aria-pressed', String(inspector.isOpen()));

const victoryOverlay = createVictoryOverlay({
  onMainMenu: () => returnToMainMenu(),
});

const menu = createMainMenu({
  initialSeed: presenter.view.config.seed,
  tokenVariant,
  onStartMatch: (seed) => openMuster(seed),
  onTokenVariantChange: (variant) => setTokenVariant(variant),
});
menuRoot.append(menu.element);

let pendingSeed = presenter.view.config.seed;
let pendingAiPreset: PresetId = presenter.view.config.p2Preset;

const muster = createMusterView({
  onBegin: (roster) => beginBattle(roster),
  onBack: () => returnToMainMenu(),
});
musterRoot.append(muster.element);

boardMount.append(promptCard.element);
app.append(victoryOverlay.element);

function openMuster(seed: number): void {
  pendingSeed = seed;
  pendingAiPreset = aiPresetForSeed(seed);
  menu.hide();
  victoryOverlay.hide();
  appShell.hidden = true;
  muster.open();
}

function beginBattle(roster: MusterRoster): void {
  startMatch({ p1Roster: roster, p2Preset: pendingAiPreset, seed: pendingSeed });
}

function startMatch(config: MatchConfig): void {
  menu.hide();
  muster.hide();
  victoryOverlay.hide();
  appShell.hidden = false;
  presenter.reset(config);
  renderView();
  renderStatus();
}

function returnToMainMenu(): void {
  victoryOverlay.hide();
  muster.hide();
  inspector.setOpen(false);
  callout.hide();
  menu.setSeed(pendingSeed);
  appShell.hidden = true;
  menu.show('home');
}

function setTokenVariant(variant: TokenVariant): void {
  if (variant === tokenVariant) return;
  tokenVariant = variant;
  board.setTokenVariant(variant);
  callout.hide();
  if (!appShell.hidden) renderStatus();
}

function soldierAt(
  tile: TileId | null,
): { token: TokenSoldier; soldier: (typeof presenter.view.state.soldiers)[number] } | null {
  if (tile === null) return null;
  const token = tokenByTile.get(tile);
  if (!token) return null;
  const soldier = soldierById.get(token.id);
  if (!soldier) return null;
  return { token, soldier };
}

function selectPlanningSoldier(soldierId: string): void {
  selectedSoldierId = soldierId;
}

/** Board selection drives the inspector and the contextual move planner. */
function handleBoardSelect(tile: TileId | null): void {
  const view = presenter.view;
  if (view.screen === 'presenting') return;
  const active = soldierAt(tile);
  inspector.setSelectedId(active?.soldier.id ?? null);
  if (view.screen === 'planning') {
    if (tile === null) {
      selectedSoldierId = null;
    } else if (active && active.soldier.alive && active.soldier.owner === HUMAN_SEAT) {
      selectPlanningSoldier(active.soldier.id);
    } else {
      selectedSoldierId = null;
    }
    syncOrders(view);
  }
  renderStatus();
  refreshHoverCallout();
}

/**
 * Pick up a soldier on pointer-down. Only the human's living, movable soldiers
 * during planning can be dragged; other presses stay ordinary clicks.
 */
function handleSoldierDragStart(soldierId: string, _tile: TileId): boolean {
  const view = presenter.view;
  if (view.screen !== 'planning') return false;
  const soldier = soldierById.get(soldierId);
  if (!soldier || !soldier.alive || soldier.owner !== HUMAN_SEAT) return false;
  if (soldier.grapple !== null || movementSpeed(soldier) <= 0) return false;
  soldierDrag = { soldierId, baselineDraft: draft, path: [] };
  return true;
}

/** Extend the dragged path tile by tile and preview that exact route live. */
function handleSoldierDragMove(soldierId: string, tile: TileId): void {
  const view = presenter.view;
  const drag = soldierDrag;
  if (!drag || drag.soldierId !== soldierId || view.screen !== 'planning') return;
  const soldier = soldierById.get(soldierId);
  if (!soldier || !soldier.alive || soldier.owner !== HUMAN_SEAT) return;

  const nextPath = extendMovePath(
    soldier.tile,
    drag.path,
    tile,
    movementSpeed(soldier) * 2,
  );
  if (nextPath === drag.path) return;
  drag.path = nextPath;

  if (selectedSoldierId !== soldierId) {
    selectedSoldierId = soldierId;
    board.setSelectedTile(soldier.tile);
    inspector.setSelectedId(soldier.id);
  }
  const route = moveRouteFromPath(soldier, nextPath);
  draft = route
    ? applyMovePlan(drag.baselineDraft, soldierId, routeLegPlans(route, soldier))
    : drag.baselineDraft;
  syncOrders(view);
  renderStatus();
}

/** First order slot still awaiting a choice for this soldier, if any. */
function availableOrderSlot(soldierId: string): 0 | 1 | null {
  const pair = draft[soldierId];
  if (!pair) return null;
  if (pair[0].kind === 'unselected') return 0;
  if (pair[1].kind === 'unselected') return 1;
  return null;
}

/** Drop commits the path walked during the drag; dropping off-board cancels it. */
function handleSoldierDragEnd(soldierId: string, tile: TileId | null): void {
  const drag = soldierDrag;
  if (!drag || drag.soldierId !== soldierId) return;
  const moved = tile !== null && drag.path.length > 0;
  if (tile === null && drag.path.length > 0) {
    draft = drag.baselineDraft;
  }
  soldierDrag = null;
  const planning = presenter.view.screen === 'planning';
  if (planning) syncOrders(presenter.view);
  if (moved && planning) {
    const slot = availableOrderSlot(soldierId);
    if (slot !== null) orderRing.openMenu(soldierId, slot);
  }
  renderStatus();
  refreshHoverCallout();
}

/** A press without movement or a cancelled drag leaves the draft untouched. */
function handleSoldierDragCancel(soldierId: string): void {
  const drag = soldierDrag;
  if (!drag || drag.soldierId !== soldierId) return;
  const hadPath = drag.path.length > 0;
  draft = drag.baselineDraft;
  soldierDrag = null;
  if (hadPath && presenter.view.screen === 'planning') {
    syncOrders(presenter.view);
    renderStatus();
    refreshHoverCallout();
  }
}

/** Board activation answers an activation prompt; movement uses drag and rotation controls. */
function handleBoardTileActivate(tile: TileId): void {
  const view = presenter.view;
  if (view.screen !== 'prompt' || view.prompt?.kind !== 'activation') return;
  const active = soldierAt(tile);
  if (active && active.soldier.alive && view.prompt.options.includes(active.soldier.id)) {
    presenter.answer({ kind: 'activation', soldierId: active.soldier.id });
  }
}

function routeLegPlans(route: MoveRoute, soldier: SoldierState): MoveLegPlan[] {
  const legs: MoveLegPlan[] = [];
  let origin = route.origin;
  let facing = soldier.facing;
  for (const steps of route.legs) {
    const destination = steps[steps.length - 1] ?? origin;
    const legFacing = facingForPath(origin, steps, facing);
    legs.push({ destination, path: steps, facing: legFacing });
    origin = destination;
    facing = legFacing;
  }
  return legs;
}

function attackPromptForView(view: MatchView) {
  if (view.screen !== 'prompt' || view.prompt?.kind !== 'attack') return null;
  return legalAttackPrompt(view.state, view.prompt);
}

/**
 * The attack arrow to draw: the pending defense attack, or a preview of the
 * attack aimed at the attack-prompt target currently under the pointer.
 */
function attackIndicatorForView(view: MatchView): PendingAttackIndicator | null {
  if (view.screen !== 'prompt' || !view.prompt) return null;
  const attackPrompt = attackPromptForView(view);
  const hovered = board.getHoveredTile();
  if (!attackPrompt || hovered === null) return null;
  return hoverAttackIndicator(view.state, attackPrompt, hovered);
}

function handleBoardContext(tile: TileId): void {
  const view = presenter.view;
  if (view.screen === 'presenting') return;
  const attackPrompt = attackPromptForView(view);
  if (attackPrompt) {
    const target = attackTargetsFor(view.state, attackPrompt).find(
      (candidate) => candidate.tile === tile,
    );
    if (target) {
      // Commit the same preferred option the hover preview shows.
      const option = attackOptionForTarget(attackPrompt, target.soldierId);
      if (option) presenter.answer({ kind: 'attack', optionId: option.id });
    }
    return;
  }
  if (view.screen === 'prompt' && view.prompt?.kind === 'attack') return;

  const active = soldierAt(tile);
  if (!active) return;
  board.setSelectedTile(tile);
  inspector.setSelectedId(active.soldier.id);
  inspector.setOpen(true);
  if (view.screen === 'planning' && active.soldier.alive && active.soldier.owner === HUMAN_SEAT) {
    selectPlanningSoldier(active.soldier.id);
    syncOrders(view);
  }
  renderStatus();
  refreshHoverCallout();
}

function handleBoardHover(_tile: TileId | null): void {
  const view = presenter.view;
  if (view.screen === 'presenting') return;
  if (view.screen === 'prompt' && view.prompt?.kind === 'attack') {
    board.setAttackIndicator(attackIndicatorForView(view));
  }
  renderStatus();
  refreshHoverCallout();
}

/**
 * Show the compact hover peek for the hovered soldier, unless the full
 * inspector is already open on that same soldier.
 */
function refreshHoverCallout(): void {
  const view = presenter.view;
  if (view.screen !== 'planning') {
    callout.hide();
    return;
  }
  const hovered = soldierAt(board.getHoveredTile());
  if (!hovered) {
    callout.hide();
    return;
  }
  if (inspector.isOpen() && inspector.getSelectedId() === hovered.soldier.id) {
    callout.hide();
    return;
  }
  callout.request(hovered.token.tile, view.state, hovered.soldier);
}

/**
 * Rotate the selected soldier's committed facing by one hex-side. The facing
 * is part of the final planned Move order, so a first rotation with no Move
 * creates a zero-step Move on the soldier's own tile and spends one order.
 */
function rotatePlannedFacing(soldierId: string, delta: -1 | 1): boolean {
  const view = presenter.view;
  if (view.screen !== 'planning' || soldierId !== selectedSoldierId) return false;
  const soldier = soldierById.get(soldierId);
  if (!soldier || !soldier.alive || soldier.owner !== HUMAN_SEAT || soldier.grapple !== null) {
    return false;
  }
  draft = rotateDraftFacing(draft, soldier, delta);
  return true;
}

function handleBoardRotate(delta: -1 | 1): void {
  if (selectedSoldierId === null) return;
  if (!rotatePlannedFacing(selectedSoldierId, delta)) return;
  syncOrders(presenter.view);
  renderStatus();
  refreshHoverCallout();
}

function handlePlanningAction(action: PlanningAction): void {
  const view = presenter.view;
  if (view.screen !== 'planning') return;
  switch (action.type) {
    case 'setKind':
      draft = setDraftOrderKind(draft, action.soldierId, action.index, action.kind);
      break;
    case 'setSwitch':
      draft = setDraftSwitchField(
        draft,
        action.soldierId,
        action.index,
        action.field,
        action.uid,
      );
      break;
    case 'setStance':
      stanceDraft = setDraftStance(stanceDraft, action.soldierId, action.stance);
      break;
    case 'lock':
      try {
        presenter.lockOrders(draftToPlan(view.state, HUMAN_SEAT, draft, stanceDraft));
      } catch {
        // Validation disables Lock until every order is legal; ignore stale clicks.
      }
      break;
  }
  syncOrders(presenter.view);
}

function plannerContext(view: MatchView): PlannerContext | null {
  if (view.screen !== 'planning' || selectedSoldierId === null) return null;
  const soldier = soldierById.get(selectedSoldierId);
  if (!soldier || !soldier.alive || soldier.owner !== HUMAN_SEAT) return null;
  const region = moveRegions(view.state, soldier);
  const planned = plannedMoveFor(view.state, soldier, draft);
  const plannedFacing = plannedFacingFor(soldier, draft);
  return {
    selectedSoldierId: soldier.id,
    region,
    destination: planned?.destination ?? null,
    route: planned?.route ?? null,
    facing: plannedFacing.facing,
    facingTile: plannedFacing.tile,
    canRotate: soldier.grapple === null,
  };
}

/** Keep committed routes and facing wedges visible while orders execute. */
function syncExecutionOverlay(view: MatchView): void {
  const plans = executionMoves(view.state, HUMAN_SEAT);
  const activeId = view.state.activeSoldierId;
  // Paint the active soldier's marker last so it stays on top of overlapping plans.
  const ordered = [...plans].sort(
    (a, b) =>
      Number(a.soldierId === activeId) - Number(b.soldierId === activeId),
  );
  board.setRotationOverlays(
    ordered.map((plan) => ({
      tile: plan.facingTile,
      facing: plan.facing,
      controls: false,
    })),
  );

  const routes = plans
    .filter((plan) => plan.route.tiles.length > 1)
    .map((plan) => {
      const soldier = soldierById.get(plan.soldierId);
      return {
        id: `${plan.soldierId}-${plan.route.id}`,
        colorIndex: soldier?.index ?? 0,
        tiles: plan.route.tiles,
        splitIndex: plan.route.moves === 2 ? (plan.route.legs[0]?.length ?? null) : null,
        selected: plan.soldierId === activeId,
      };
    });

  if (routes.length === 0) {
    board.setMoveOverlay(null);
    return;
  }
  board.setMoveOverlay({
    oneMove: [],
    twoMoves: [],
    destination: null,
    routes,
  });
}

function syncMoveOverlay(view: MatchView, context: PlannerContext | null): void {
  if (view.screen !== 'planning') {
    if (view.state.phase === 'execution') {
      syncExecutionOverlay(view);
    } else {
      board.setMoveOverlay(null);
      board.setRotationOverlays([]);
    }
    return;
  }

  const planned = plannedMoves(view.state, HUMAN_SEAT, draft);
  const plannedIds = new Set(planned.map((move) => move.soldierId));
  const facings: RotationOverlay[] = [];
  for (const move of planned) {
    const soldier = soldierById.get(move.soldierId);
    if (!soldier) continue;
    const plannedFacing = plannedFacingFor(soldier, draft);
    const selected = context !== null && context.selectedSoldierId === soldier.id;
    facings.push({
      tile: plannedFacing.tile,
      facing: plannedFacing.facing,
      controls: context !== null && selected && context.canRotate,
      selected,
    });
  }
  if (context && !plannedIds.has(context.selectedSoldierId)) {
    facings.push({
      tile: context.facingTile,
      facing: context.facing,
      controls: context.canRotate,
      selected: true,
    });
  }
  // Paint the selected wedge last so it stays on top of any overlapping plan.
  facings.sort((a, b) => Number(Boolean(a.selected)) - Number(Boolean(b.selected)));
  board.setRotationOverlays(facings);

  const routes = [];
  for (const move of planned) {
    if (!move.route) continue;
    const route = move.route;
    const soldier = soldierById.get(move.soldierId);
    routes.push({
      id: `${move.soldierId}-${route.id}`,
      colorIndex: soldier?.index ?? 0,
      tiles: route.tiles,
      splitIndex: route.moves === 2 ? (route.legs[0]?.length ?? null) : null,
      selected: context?.selectedSoldierId === move.soldierId,
    });
  }

  if (!context && routes.length === 0) {
    board.setMoveOverlay(null);
    return;
  }

  board.setMoveOverlay({
    oneMove: context?.region.oneMove ?? [],
    twoMoves: context?.region.twoMoves ?? [],
    destination: context?.destination ?? null,
    routes,
  });
}

function attackReachOverlaysFor(
  view: MatchView,
  context: PlannerContext | null,
): AttackReachOverlay[] {
  if (view.screen !== 'planning') return [];
  const groups = plannedAttackGroups(view.state, HUMAN_SEAT, draft);
  if (groups.length === 0) return [];

  const strongId =
    context === null
      ? null
      : (groups.find((group) => group.soldierId === context.selectedSoldierId)?.id ?? null);

  return groups.map((group) => {
    const strong = group.id === strongId;
    const layers = [group.melee, group.ranged].filter((layer) => layer.maxReach > 0);
    return {
      id: group.id,
      soldierId: group.soldierId,
      orders: group.orders,
      tile: group.tile,
      facing: group.facing,
      layers,
      targetTiles: strong ? group.targetTiles : [],
      emphasis: strong ? 'strong' : 'faint',
    };
  });
}

function syncAttackOverlay(view: MatchView, context: PlannerContext | null): void {
  board.setAttackReachOverlays(attackReachOverlaysFor(view, context));
}

/**
 * Show every planned Move destination as a translucent copy of the soldier
 * token. The selected soldier is painted last so its ghost stays on top when
 * several plans share a tile; the command ring anchors to that ghost.
 */
function syncPreviewTokens(view: MatchView): void {
  if (view.screen !== 'planning') {
    board.setPreviewTokens([]);
    return;
  }
  const previews = plannedMoves(view.state, HUMAN_SEAT, draft).flatMap((move) => {
    if (soldierDrag !== null && move.soldierId === soldierDrag.soldierId) return [];
    const soldier = soldierById.get(move.soldierId);
    // A zero-step Move is only a rotation in place; keep that token where it is.
    if (!soldier || move.destination === soldier.tile) return [];
    return [
      tokenFromSoldier(soldier, {
        tile: move.destination,
        facing: plannedFacingFor(soldier, draft).facing,
      }),
    ];
  });
  previews.sort(
    (a, b) => Number(a.id === selectedSoldierId) - Number(b.id === selectedSoldierId),
  );
  board.setPreviewTokens(previews);
}

/** Movement reach, routes, facings and attack reach for the selected soldier. */
function refreshPlanningOverlays(view: MatchView): void {
  const context = plannerContext(view);
  syncPreviewTokens(view);
  syncMoveOverlay(view, context);
  syncAttackOverlay(view, context);
}

/**
 * Highlight each living human soldier's tile that still needs orders assigned:
 * zero orders use the execution-phase activation green, one order is yellow,
 * and soldiers with both orders chosen are unhighlighted.
 */
function planningOrderHighlights(view: MatchView): OrderHighlight[] {
  if (view.screen !== 'planning') return [];
  const highlights: OrderHighlight[] = [];
  for (const soldier of view.state.soldiers) {
    if (!soldier.alive || soldier.owner !== HUMAN_SEAT) continue;
    const orders = draftOrderCount(draft[soldier.id]);
    if (orders === 2) continue;
    highlights.push({ tile: soldier.tile, orders });
  }
  return highlights;
}

function syncOrders(view: MatchView): void {
  if (view.screen !== 'planning') {
    draftKey = null;
    selectedSoldierId = null;
    soldierDrag = null;
    commandDock.hide();
    reactionControl.hide();
    orderRing.hide();
    board.setOrderHighlights([]);
    board.setPreviewTokens([]);
    syncMoveOverlay(view, null);
    board.setAttackReachOverlays([]);
    return;
  }
  const key = `${view.matchId}:${view.round}:${HUMAN_SEAT}`;
  if (key !== draftKey) {
    draftKey = key;
    draft = createPlanDraft(view.state, HUMAN_SEAT);
    stanceDraft = createStanceDraft(view.state, HUMAN_SEAT);
    selectedSoldierId = null;
    soldierDrag = null;
  }
  if (selectedSoldierId !== null) {
    const soldier = soldierById.get(selectedSoldierId);
    if (!soldier || !soldier.alive || soldier.owner !== HUMAN_SEAT) {
      selectedSoldierId = null;
    }
  }
  const validation = validateDraft(view.state, HUMAN_SEAT, draft, stanceDraft);
  refreshPlanningOverlays(view);
  reactionControl.render({
    state: view.state,
    selectedSoldierId,
    stances: stanceDraft,
  });
  orderRing.render({
    state: view.state,
    draft,
    selectedSoldierId,
    errorForOrder: (soldierId, slot) => validation.errors[soldierId]?.[slot] ?? null,
  });
  commandDock.render(validation);
  board.setOrderHighlights(planningOrderHighlights(view));
}

function syncMatch(view: MatchView): void {
  board.setInteractive(view.screen !== 'presenting');
  const tokens = tokensFromState(view.state);
  tokenByTile = new Map(tokens.map((token) => [token.tile, token]));
  soldierById = new Map(view.state.soldiers.map((soldier) => [soldier.id, soldier]));
  board.setTokens(tokens);
  board.setMarkers(markersFromState(view.state));
  const attackPrompt = attackPromptForView(view);
  const attackTargets = attackPrompt ? attackTargetsFor(view.state, attackPrompt) : [];
  board.setAttackTargets(attackTargets.map((target) => target.tile));
  const activationPrompt =
    view.screen === 'prompt' && view.prompt?.kind === 'activation' ? view.prompt : null;
  board.setActivationTargets(
    activationPrompt ? activationTargetsFor(view.state, activationPrompt) : [],
  );
  board.setAttackIndicator(attackIndicatorForView(view));
  inspector.setState(view.state);
  eventLog.render(view);
  syncOrders(view);

  let cardPrompt: Prompt | null = null;
  if (view.screen === 'prompt' && view.prompt && view.prompt.kind !== 'activation') {
    cardPrompt =
      view.prompt.kind === 'attack' && attackTargets.length > 1 ? null : view.prompt;
  }
  if (cardPrompt) promptCard.show(view.state, cardPrompt);
  else promptCard.hide();
  if (view.screen === 'victory') victoryOverlay.show(view.state);
  else victoryOverlay.hide();

  if (view.screen === 'planning') refreshHoverCallout();
  else callout.hide();
  renderStatus();
}

function describeZone(tile: TileId): string {
  const zone = board.geometry.byTile.get(tile)?.zone ?? null;
  return zone === null ? 'Open ground' : `Player ${zone + 1} deployment`;
}

function renderStatus(): void {
  const view = presenter.view;
  const seat = `Player ${HUMAN_SEAT + 1} · Round ${view.round}`;
  if (view.screen === 'presenting') {
    statusText.textContent = `${seat} · Resolving actions…`;
    return;
  }
  if (view.screen === 'prompt' && view.prompt?.kind === 'activation') {
    statusText.textContent = `${seat} · Choose a soldier to activate · Click a highlighted soldier that has not acted this round`;
    return;
  }
  if (view.screen === 'prompt' && view.prompt?.kind === 'attack') {
    const targets = attackTargetsFor(view.state, view.prompt);
    statusText.textContent =
      targets.length <= 1
        ? `${seat} · Choose an attack option`
        : `${seat} · Choose a target · Right-click a highlighted enemy soldier on the board`;
    return;
  }
  const hovered = board.getHoveredTile();
  const selected = board.getSelectedTile();
  const active = hovered ?? selected;
  if (active === null) {
    statusText.textContent = `${seat} · Hover a tile for details · Click a soldier to inspect`;
    return;
  }
  const isSelected = selected === active;
  const token = tokenByTile.get(active);
  const parts: string[] = [];
  if (isSelected) parts.push('Selected');
  parts.push(`Tile ${active}`);
  if (token) {
    parts.push(`Player ${token.owner + 1} · Soldier ${soldierLetter(token.index)}`);
    if (isSelected) {
      const held = heldItemNames(token);
      parts.push(held.length > 0 ? held.join(' + ') : 'unarmed');
    }
  } else {
    parts.push(describeZone(active));
  }
  statusText.textContent = `${seat} · ${parts.join(' · ')}`;
}

/** Reflect the fixed human-side viewpoint in the near/far legend. */
function renderView(): void {
  const { homeEdge } = board.geometry;
  legendSideP1.textContent = homeEdge[0] === 'bottom' ? 'near side' : 'far side';
  legendSideP2.textContent = homeEdge[1] === 'bottom' ? 'near side' : 'far side';
}

toggleButton.addEventListener('click', () => {
  inspector.setOpen(!inspector.isOpen());
});

// Clicking anywhere outside the inspector dismisses it. The toggle button is
// excluded so its own click handler can toggle the panel closed cleanly.
document.addEventListener('pointerdown', (event) => {
  if (!inspector.isOpen()) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (inspector.element.contains(target) || toggleButton.contains(target)) return;
  inspector.setOpen(false);
});

presenter.subscribe(syncMatch);
syncMatch(presenter.view);
renderView();
renderStatus();
menu.show('home');
