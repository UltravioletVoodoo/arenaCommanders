import './styles/app.css';
import {
  movementSpeed,
  shortestPath,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import { createBoardView, type RotationOverlay } from './board/board';
import type { BoardOrientation } from './board/geometry';
import { createHoverCallout } from './inspector/hoverCallout';
import { createInspectorPanel } from './inspector/inspector';
import { markersFromState, tokensFromState } from './match/boardTokens';
import {
  attackOptionForTarget,
  attackTargetsFor,
  legalAttackPrompt,
} from './match/attackTargets';
import { createEventLog } from './match/eventLog';
import { createNewMatchPopover } from './match/newMatchPopover';
import { createNotableCard } from './match/notableCard';
import {
  executionMoves,
  moveRegions,
  plannedMoveFor,
  plannedMoves,
  shortestMoveRoute,
  type MoveRoute,
} from './match/movePlanning';
import {
  createOrdersPanel,
  type OrdersPanelAction,
  type PickedDestination,
  type PlannerContext,
} from './match/ordersPanel';
import { createPassScreen } from './match/passScreen';
import {
  applyMovePlan,
  createPlanDraft,
  draftToPlan,
  facingForPath,
  plannedFacingFor,
  rotateDraftFacing,
  setMoveDestination as setDraftMoveDestination,
  setOrderKind as setDraftOrderKind,
  setSwitchField as setDraftSwitchField,
  validateDraft,
  type MoveLegPlan,
  type PlanDraft,
} from './match/planning';
import { createPromptCard } from './match/promptCard';
import { createMatchSession, defaultMatchConfig, randomSeed, type MatchView } from './match/session';
import { createVictoryOverlay } from './match/victoryOverlay';
import {
  TOKEN_VARIANTS,
  TOKEN_VARIANT_LABELS,
  heldItemNames,
  soldierLetter,
  type TokenSoldier,
  type TokenVariant,
} from './tokens/model';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('#app mount point is missing');
}

const tokenButtonsMarkup = TOKEN_VARIANTS.map(
  (variant, i) =>
    `<button type="button" class="view-btn token-btn" data-variant="${variant}" aria-pressed="${i === 0}">${TOKEN_VARIANT_LABELS[variant]}</button>`,
).join('');

app.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <svg class="brand-mark" viewBox="0 0 40 44" aria-hidden="true">
          <polygon points="36,22 28,35.86 12,35.86 4,22 12,8.14 28,8.14" fill="none" stroke="currentColor" stroke-width="1.6"/>
          <polygon points="30,22 25,30.66 15,30.66 10,22 15,13.34 25,13.34" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>
          <circle cx="20" cy="22" r="2.4" fill="currentColor"/>
        </svg>
        <div class="brand-copy">
          <h1>Arena Commanders</h1>
          <p>Hotseat arena</p>
        </div>
      </div>
      <div class="controls">
        <div
          class="view-switch token-switch"
          role="group"
          aria-label="Token style"
          title="Preview the code-drawn soldier token styles."
        >
          <span class="view-label" aria-hidden="true">Tokens</span>
          ${tokenButtonsMarkup}
        </div>
        <div
          class="view-switch"
          role="group"
          aria-label="Board viewpoint"
          title="The board rotates to the acting player automatically. Preview either side here."
        >
          <span class="view-label" aria-hidden="true">View</span>
          <button type="button" class="view-btn" data-orientation="p1-bottom" aria-pressed="true">Player 1</button>
          <button type="button" class="view-btn" data-orientation="p2-bottom" aria-pressed="false">Player 2</button>
        </div>
        <div id="new-match-mount"></div>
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
      <aside class="orders-slot" id="orders-mount" aria-label="Orders panel"></aside>
      <div class="stage">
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

const boardMount = app.querySelector<HTMLDivElement>('#board-mount')!;
const workspace = app.querySelector<HTMLElement>('.workspace')!;
const ordersMount = app.querySelector<HTMLElement>('#orders-mount')!;
const logMount = app.querySelector<HTMLElement>('#event-log-mount')!;
const newMatchMount = app.querySelector<HTMLElement>('#new-match-mount')!;
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const legendSideP1 = app.querySelector<HTMLSpanElement>('#legend-side-p1')!;
const legendSideP2 = app.querySelector<HTMLSpanElement>('#legend-side-p2')!;
const toggleButton = app.querySelector<HTMLButtonElement>('#inspector-toggle')!;
const viewButtons = [...app.querySelectorAll<HTMLButtonElement>('.view-btn[data-orientation]')];
const tokenButtons = [...app.querySelectorAll<HTMLButtonElement>('.token-btn')];

const session = createMatchSession(defaultMatchConfig());

let draft: PlanDraft = {};
let draftKey: string | null = null;
let picking: PickedDestination | null = null;
let selectedSoldierId: string | null = null;
let tokenByTile = new Map<TileId, TokenSoldier>();
let soldierById = new Map<string, (typeof session.view.state.soldiers)[number]>();
let lastViewer: PlayerId | null = null;
let lastMatchId = -1;

const board = createBoardView(boardMount, {
  orientation: 'p1-bottom',
  tokens: [],
  markers: [],
  tokenVariant: 'medallion',
  onSelect: handleBoardSelect,
  onTileActivate: handleBoardTileActivate,
  onHover: handleBoardHover,
  onContextTile: handleBoardContext,
  onRotate: handleBoardRotate,
});

const callout = createHoverCallout({
  anchorForTile: (tile) => board.getTileClientRect(tile),
});

// The inspector starts closed; it opens from the toolbar toggle or by
// right-clicking a soldier on the board. Its viewer is always the acting seat.
const inspector = createInspectorPanel(workspace, {
  state: session.view.state,
  viewer: session.view.viewer,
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

const ordersPanel = createOrdersPanel({ onAction: handleOrdersAction });
ordersMount.append(ordersPanel.element);

const eventLog = createEventLog();
logMount.append(eventLog.element);

const passScreen = createPassScreen({
  onConfirm: () => session.confirmPass(),
});

const promptCard = createPromptCard({
  onChoose: (decision) => session.answer(decision),
});

const notableCard = createNotableCard({
  onContinue: () => session.acknowledgeNotable(),
});

let newMatch: ReturnType<typeof createNewMatchPopover> | null = null;

const victoryOverlay = createVictoryOverlay({
  onRestart: () => {
    const next = { ...session.view.config, seed: randomSeed() };
    session.reset(next);
    newMatch?.setConfig(next);
  },
});

const popover = createNewMatchPopover({
  initialConfig: session.view.config,
  onStart: (config) => {
    session.reset(config);
    popover.setConfig(config);
  },
});
newMatch = popover;
newMatchMount.append(popover.element);

app.append(passScreen.element, promptCard.element, notableCard.element, victoryOverlay.element);

toggleButton.setAttribute('aria-pressed', String(inspector.isOpen()));

function orientationFor(player: PlayerId): BoardOrientation {
  return player === 0 ? 'p1-bottom' : 'p2-bottom';
}

function soldierAt(
  tile: TileId | null,
): { token: TokenSoldier; soldier: (typeof session.view.state.soldiers)[number] } | null {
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
  const view = session.view;
  const active = soldierAt(tile);
  inspector.setSelectedId(active?.soldier.id ?? null);
  if (view.screen === 'planning') {
    if (tile === null) {
      selectedSoldierId = null;
    } else if (active && active.soldier.alive && active.soldier.owner === view.viewer) {
      selectPlanningSoldier(active.soldier.id);
    } else {
      selectedSoldierId = null;
    }
    syncOrders(view);
  }
  renderStatus();
  refreshHoverCallout();
}

/** Every board activation (even clearing the selected tile) can pick a Move destination. */
function handleBoardTileActivate(tile: TileId): void {
  const view = session.view;
  if (view.screen === 'prompt' && view.prompt?.kind === 'activation') {
    const active = soldierAt(tile);
    if (
      active &&
      active.soldier.alive &&
      view.prompt.options.includes(active.soldier.id)
    ) {
      session.answer({ kind: 'activation', soldierId: active.soldier.id });
    }
    return;
  }
  if (view.screen !== 'planning' || picking === null) return;
  const pick = picking;
  picking = null;
  const owner = soldierById.get(pick.soldierId);
  if (owner && owner.alive && owner.owner === view.viewer) {
    const path = shortestPath(view.state, owner, tile, movementSpeed(owner)).steps;
    const facing = facingForPath(owner.tile, path, owner.facing);
    draft = setDraftMoveDestination(draft, pick.soldierId, pick.index, tile, path, facing);
    selectedSoldierId = pick.soldierId;
  }
  syncOrders(view);
  renderStatus();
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

/**
 * Right-click while a soldier is selected in planning: an available move tile
 * sets the Move order(s) and previews the computed shortest path. Otherwise
 * right-clicking a soldier selects it and opens the inspector.
 */
function attackPromptForView(view: MatchView) {
  if (view.screen !== 'prompt' || view.prompt?.kind !== 'attack') return null;
  return legalAttackPrompt(view.state, view.prompt);
}

function handleBoardContext(tile: TileId): void {
  const view = session.view;
  const attackPrompt = attackPromptForView(view);
  if (attackPrompt) {
    const target = attackTargetsFor(view.state, attackPrompt).find(
      (candidate) => candidate.tile === tile,
    );
    if (target) {
      const option = attackOptionForTarget(attackPrompt, target.soldierId);
      if (option) session.answer({ kind: 'attack', optionId: option.id });
    }
    return;
  }
  if (view.screen === 'prompt' && view.prompt?.kind === 'attack') return;
  if (view.screen === 'planning' && selectedSoldierId !== null) {
    const soldier = soldierById.get(selectedSoldierId);
    if (soldier && soldier.alive && soldier.owner === view.viewer) {
      const route = shortestMoveRoute(view.state, soldier, tile);
      if (route) {
        draft = applyMovePlan(draft, soldier.id, routeLegPlans(route, soldier));
        picking = null;
        board.setSelectedTile(soldier.tile);
        inspector.setSelectedId(soldier.id);
        syncOrders(view);
        renderStatus();
        refreshHoverCallout();
        return;
      }
    }
  }

  const active = soldierAt(tile);
  if (!active) return;
  board.setSelectedTile(tile);
  inspector.setSelectedId(active.soldier.id);
  inspector.setOpen(true);
  if (view.screen === 'planning' && active.soldier.alive && active.soldier.owner === view.viewer) {
    selectPlanningSoldier(active.soldier.id);
    syncOrders(view);
  }
  renderStatus();
  refreshHoverCallout();
}

function handleBoardHover(_tile: TileId | null): void {
  renderStatus();
  refreshHoverCallout();
}

/**
 * Show the compact hover peek for the hovered soldier, unless the full
 * inspector is already open on that same soldier.
 */
function refreshHoverCallout(): void {
  const view = session.view;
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
  const view = session.view;
  if (view.screen !== 'planning' || soldierId !== selectedSoldierId) return false;
  const soldier = soldierById.get(soldierId);
  if (!soldier || !soldier.alive || soldier.owner !== view.viewer || soldier.grapple !== null) {
    return false;
  }
  draft = rotateDraftFacing(draft, soldier, delta);
  picking = null;
  return true;
}

function handleBoardRotate(delta: -1 | 1): void {
  if (selectedSoldierId === null) return;
  if (!rotatePlannedFacing(selectedSoldierId, delta)) return;
  syncOrders(session.view);
  renderStatus();
  refreshHoverCallout();
}

function handleOrdersAction(action: OrdersPanelAction): void {
  const view = session.view;
  if (view.screen !== 'planning') return;
  switch (action.type) {
    case 'setKind':
      draft = setDraftOrderKind(draft, action.soldierId, action.index, action.kind);
      if (
        action.kind !== 'move' &&
        picking !== null &&
        picking.soldierId === action.soldierId &&
        picking.index === action.index
      ) {
        picking = null;
      }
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
    case 'pickDestination':
      picking =
        picking !== null &&
        picking.soldierId === action.soldierId &&
        picking.index === action.index
          ? null
          : { soldierId: action.soldierId, index: action.index };
      break;
    case 'rotate':
      rotatePlannedFacing(action.soldierId, action.delta);
      break;
    case 'selectSoldier': {
      const soldier = soldierById.get(action.soldierId);
      if (soldier && soldier.alive && soldier.owner === view.viewer) {
        board.setSelectedTile(soldier.tile);
        inspector.setSelectedId(soldier.id);
        selectPlanningSoldier(soldier.id);
        renderStatus();
        refreshHoverCallout();
      }
      break;
    }
    case 'clear':
      draft = createPlanDraft(view.state, view.viewer);
      picking = null;
      break;
    case 'lock':
      picking = null;
      try {
        session.lockOrders(draftToPlan(view.state, view.viewer, draft));
      } catch {
        // Validation disables Lock until every order is legal; ignore stale clicks.
      }
      break;
  }
  syncOrders(session.view);
}

function plannerContext(view: MatchView): PlannerContext | null {
  if (view.screen !== 'planning' || selectedSoldierId === null) return null;
  const soldier = soldierById.get(selectedSoldierId);
  if (!soldier || !soldier.alive || soldier.owner !== view.viewer) return null;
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
  const plans = executionMoves(view.state, view.viewer);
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

  const planned = plannedMoves(view.state, view.viewer, draft);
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

function syncOrders(view: MatchView): void {
  if (view.screen !== 'planning') {
    draftKey = null;
    picking = null;
    selectedSoldierId = null;
    ordersPanel.hide();
    syncMoveOverlay(view, null);
    return;
  }
  const key = `${view.matchId}:${view.round}:${view.viewer}`;
  if (key !== draftKey) {
    draftKey = key;
    draft = createPlanDraft(view.state, view.viewer);
    picking = null;
    selectedSoldierId = null;
  }
  if (selectedSoldierId !== null) {
    const soldier = soldierById.get(selectedSoldierId);
    if (!soldier || !soldier.alive || soldier.owner !== view.viewer) {
      selectedSoldierId = null;
    }
  }
  const context = plannerContext(view);
  syncMoveOverlay(view, context);
  ordersPanel.render(view, draft, validateDraft(view.state, view.viewer, draft), picking, context);
}

let pendingAutoAttack = false;

/**
 * Safety net for attack prompts that only offer a single target soldier:
 * resolve them automatically instead of asking the player to target on the
 * board.
 */
function scheduleAutoAttackIfSingleTarget(view: MatchView): void {
  const prompt = attackPromptForView(view);
  if (!prompt || prompt.chooser !== view.viewer || prompt.options.length === 0) return;
  const targets = attackTargetsFor(view.state, prompt);
  if (targets.length !== 1) return;
  const option = prompt.options[0]!;
  if (pendingAutoAttack) return;
  pendingAutoAttack = true;
  queueMicrotask(() => {
    pendingAutoAttack = false;
    const current = session.view;
    if (current.screen !== 'prompt' || current.prompt?.kind !== 'attack') return;
    if (current.prompt.chooser !== current.viewer) return;
    if (!current.prompt.options.some((candidate) => candidate.id === option.id)) return;
    session.answer({ kind: 'attack', optionId: option.id });
  });
}

function syncMatch(view: MatchView): void {
  if (view.matchId !== lastMatchId) {
    lastMatchId = view.matchId;
    lastViewer = null;
  }
  if (view.viewer !== lastViewer) {
    lastViewer = view.viewer;
    const target = orientationFor(view.viewer);
    if (board.getOrientation() !== target) board.setOrientation(target);
    renderView();
  }

  const tokens = tokensFromState(view.state);
  tokenByTile = new Map(tokens.map((token) => [token.tile, token]));
  soldierById = new Map(view.state.soldiers.map((soldier) => [soldier.id, soldier]));
  board.setTokens(tokens);
  board.setMarkers(markersFromState(view.state));
  const attackPrompt = attackPromptForView(view);
  board.setAttackTargets(
    attackPrompt
      ? attackTargetsFor(view.state, attackPrompt).map((target) => target.tile)
      : [],
  );
  inspector.setState(view.state);
  inspector.setViewer(view.viewer);
  eventLog.render(view);
  syncOrders(view);

  if (view.screen === 'pass' && view.pass) passScreen.show(view.pass);
  else passScreen.hide();
  if (
    view.screen === 'prompt' &&
    view.prompt &&
    view.prompt.kind !== 'activation' &&
    view.prompt.kind !== 'attack'
  ) {
    promptCard.show(view.state, view.prompt);
  } else {
    promptCard.hide();
  }
  if (view.screen === 'notable') notableCard.show(view.notable);
  else notableCard.hide();
  if (view.screen === 'victory') victoryOverlay.show(view.state);
  else victoryOverlay.hide();

  if (view.screen === 'planning') refreshHoverCallout();
  else callout.hide();
  renderStatus();
  scheduleAutoAttackIfSingleTarget(view);
}

function describeZone(tile: TileId): string {
  const zone = board.geometry.byTile.get(tile)?.zone ?? null;
  return zone === null ? 'Open ground' : `Player ${zone + 1} deployment`;
}

function renderStatus(): void {
  const view = session.view;
  const seat = `Player ${view.viewer + 1} · Round ${view.round}`;
  if (view.screen === 'prompt' && view.prompt?.kind === 'activation') {
    statusText.textContent = `${seat} · Choose a soldier to activate · Click a living soldier that has not acted this round`;
    return;
  }
  if (view.screen === 'prompt' && view.prompt?.kind === 'attack') {
    statusText.textContent = `${seat} · Choose a target · Right-click a highlighted enemy soldier on the board`;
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

/** Reflect the current viewpoint in the switch and the near/far legend. */
function renderView(): void {
  const orientation = board.getOrientation();
  for (const button of viewButtons) {
    const active = button.dataset.orientation === orientation;
    button.setAttribute('aria-pressed', String(active));
  }
  const { homeEdge } = board.geometry;
  legendSideP1.textContent = homeEdge[0] === 'bottom' ? 'near side' : 'far side';
  legendSideP2.textContent = homeEdge[1] === 'bottom' ? 'near side' : 'far side';
}

for (const button of viewButtons) {
  button.addEventListener('click', () => {
    const orientation = button.dataset.orientation as BoardOrientation;
    if (orientation === board.getOrientation()) return;
    board.setOrientation(orientation);
    renderView();
    renderStatus();
    refreshHoverCallout();
  });
}

for (const button of tokenButtons) {
  button.addEventListener('click', () => {
    const variant = button.dataset.variant as TokenVariant;
    if (variant === board.getTokenVariant()) return;
    board.setTokenVariant(variant);
    for (const other of tokenButtons) {
      other.setAttribute('aria-pressed', String(other.dataset.variant === variant));
    }
    callout.hide();
    renderStatus();
  });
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

session.subscribe(syncMatch);
syncMatch(session.view);
renderView();
renderStatus();
