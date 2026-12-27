import './styles/app.css';
import {
  movementSpeed,
  orderCapacity,
  type Decision,
  type Direction,
  type OrderPlan,
  type PlayerId,
  type Prompt,
  type SoldierState,
  type Stance,
  type TileId,
} from '@arena/engine';
import {
  createBoardView,
  type OrderHighlight,
  type RotationOverlay,
} from './board/board';
import { createHoverCallout } from './inspector/hoverCallout';
import { createInspectorPanel } from './inspector/inspector';
import { markersFromState, planningTokens, tokenFromSoldier, tokensFromState } from './match/boardTokens';
import { attackTargetsFor, legalAttackPrompt } from './match/attackTargets';
import { hoverAttackIndicator, type PendingAttackIndicator } from './match/attackIndicator';
import { activationTargetsFor } from './match/activationTargets';
import { createBoardChoiceMenu } from './match/boardChoiceMenu';
import { giveTargetsFor } from './match/giveTargets';
import { grappleTargetsFor } from './match/grappleTargets';
import { lootTargetsFor } from './match/lootTargets';
import { presentPrompt } from './match/prompts';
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
import { attackReachOverlaysFor } from './match/attackReachOverlays';
import {
  applyMovePlan,
  createPlanDraft,
  createStanceDraft,
  draftOrderCount,
  draftToPlan,
  facingForPath,
  plannedDestinationOf,
  plannedFacingFor,
  plannedMoveDestinations,
  plannedMoveOrders,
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
import { createGameStateRibbon } from './match/gameStateRibbon';
import { gameStatusFor, planProgressFor, type PlanProgress } from './match/gameStatus';
import {
  HUMAN_SEAT,
  defaultMatchConfig,
  type MatchConfig,
  type MatchView,
} from './match/session';
import { createMainMenu } from './menu/mainMenu';
import { createRulebookView } from './rulebook/rulebookView';
import { rulebookHash, rulebookTabFromHash, type RulebookTab } from './rulebook/route';
import { createMusterView } from './muster/musterView';
import type { MusterRoster } from './muster/roster';
import { aiPresetForSeed } from './match/presets';
import { createMatchPresenter } from './match/presenter';
import { createBoardAnimator } from './animation/animator';
import {
  installSoundUnlock,
  loadSoundMuted,
  saveSoundMuted,
} from './audio/browser';
import { createCombatSoundPlayer } from './audio/player';
import { createWebAudioBackend } from './audio/webAudio';
import { createVictoryOverlay } from './match/victoryOverlay';
import { createReplayPresenter, type ReplayPresenter } from './match/replay';
import type { ReplayTimeline } from './match/replayTimeline';
import { heldItemNames, soldierLetter, type TokenSoldier } from './tokens/model';
import { preloadSoldierArt } from './tokens/art';
import { OnlineFlow } from './online/flow';
import type { OnlinePresenter } from './online/presenter';
import { TrysteroTransport } from './online/trysteroTransport';
import { formatRoomCode, roomCodeFromLocation } from './online/code';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('#app mount point is missing');
}

app.innerHTML = `
  <div id="menu-root"></div>
  <div id="muster-root"></div>
  <div id="online-root"></div>
  <div id="online-banner-root"></div>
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
          <p id="mode-subtitle">Local vs AI arena</p>
        </div>
      </div>
      <div class="controls">
        <button
          type="button"
          class="view-btn"
          id="sound-toggle"
          aria-pressed="true"
          title="Mute combat sounds."
        >Sound on</button>
        <button
          type="button"
          class="view-btn"
          id="online-concede"
          title="Concede this online match."
          hidden
        >Concede</button>
        <button
          type="button"
          class="view-btn"
          id="replay-exit"
          title="Stop the replay and return to the main menu."
          hidden
        >Exit replay</button>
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
        <div class="stage-lane" id="stage-lane"></div>
      </div>
      <aside class="log-slot" id="event-log-mount"></aside>
    </main>

    <footer class="statusbar">
      <div class="legend" aria-label="Deployment zones">
        <span class="legend-item legend-p1"><i></i><span id="legend-label-p1">Player 1</span><span class="legend-side" id="legend-side-p1"></span></span>
        <span class="legend-item legend-p2"><i></i><span id="legend-label-p2">Player 2</span><span class="legend-side" id="legend-side-p2"></span></span>
      </div>
      <p class="status-text" id="status-text" aria-live="polite"></p>
    </footer>
  </div>
`;

const menuRoot = app.querySelector<HTMLElement>('#menu-root')!;
const musterRoot = app.querySelector<HTMLElement>('#muster-root')!;
const onlineRoot = app.querySelector<HTMLElement>('#online-root')!;
const onlineBannerRoot = app.querySelector<HTMLElement>('#online-banner-root')!;
const appShell = app.querySelector<HTMLElement>('.app-shell')!;
const boardMount = app.querySelector<HTMLDivElement>('#board-mount')!;
const workspace = app.querySelector<HTMLElement>('.workspace')!;
const stage = app.querySelector<HTMLElement>('#stage')!;
const logMount = app.querySelector<HTMLElement>('#event-log-mount')!;
const stageLane = app.querySelector<HTMLElement>('#stage-lane')!;
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const legendSideP1 = app.querySelector<HTMLSpanElement>('#legend-side-p1')!;
const legendSideP2 = app.querySelector<HTMLSpanElement>('#legend-side-p2')!;
const legendLabelP1 = app.querySelector<HTMLSpanElement>('#legend-label-p1')!;
const legendLabelP2 = app.querySelector<HTMLSpanElement>('#legend-label-p2')!;
const modeSubtitle = app.querySelector<HTMLParagraphElement>('#mode-subtitle')!;
const toggleButton = app.querySelector<HTMLButtonElement>('#inspector-toggle')!;
const concedeButton = app.querySelector<HTMLButtonElement>('#online-concede')!;
const replayExitButton = app.querySelector<HTMLButtonElement>('#replay-exit')!;
const soundToggle = app.querySelector<HTMLButtonElement>('#sound-toggle')!;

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
  /** False when the soldier cannot turn (grappled without a first Break Free, D30). */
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

/** Live planning summary for the state ribbon, refreshed with the draft. */
let planningProgress: PlanProgress | null = null;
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
let previewTokenByTile = new Map<TileId, TokenSoldier>();
let soldierById = new Map<string, (typeof presenter.view.state.soldiers)[number]>();

preloadSoldierArt();

const board = createBoardView(boardMount, {
  orientation: 'p1-bottom',
  tokens: [],
  markers: [],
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
const sound = createCombatSoundPlayer({ backend: createWebAudioBackend() });
const reducedMotion =
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const localPresenter = createMatchPresenter(defaultMatchConfig(), {
  player: animator,
  sound,
  reducedMotion,
});

sound.setMuted(loadSoundMuted());
renderSoundToggle();
soundToggle.addEventListener('click', () => {
  const muted = !sound.isMuted();
  sound.setMuted(muted);
  saveSoundMuted(muted);
  renderSoundToggle();
});
installSoundUnlock(sound);

function renderSoundToggle(): void {
  const muted = sound.isMuted();
  soundToggle.setAttribute('aria-pressed', String(!muted));
  soundToggle.textContent = muted ? 'Sound off' : 'Sound on';
  soundToggle.title = muted ? 'Unmute combat sounds.' : 'Mute combat sounds.';
}

interface UiPresenter {
  readonly view: MatchView;
  lockOrders(plan: OrderPlan): void;
  answer(decision: Decision): void;
  subscribe(listener: (view: MatchView) => void): () => void;
  replayTimeline(): ReplayTimeline | null;
}

let presenter: UiPresenter = localPresenter;
let unsubscribePresenter: (() => void) | null = null;
let humanSeat: PlayerId = HUMAN_SEAT;
let onlineFlow: OnlineFlow | null = null;
let replay: ReplayPresenter | null = null;

const callout = createHoverCallout({
  anchorForTile: (tile) => board.getTileClientRect(tile),
});

const soldierAnchor = (soldierId: string): DOMRect | null =>
  board.getTokenAnchorRect(soldierId);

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

// The inspector starts closed; it opens from the toolbar toggle or by
// right-clicking a soldier on the board. Its viewer follows the local seat.
const inspector = createInspectorPanel(workspace, {
  state: localPresenter.view.state,
  viewer: humanSeat,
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

const gameRibbon = createGameStateRibbon();

const promptCard = createPromptCard({
  onChoose: (decision) => presenter.answer(decision),
});

const choiceMenu = createBoardChoiceMenu(boardMount, {
  onChoose: (decision) => presenter.answer(decision),
});

toggleButton.setAttribute('aria-pressed', String(inspector.isOpen()));

const victoryOverlay = createVictoryOverlay({
  onMainMenu: () => returnToMainMenu(),
  onReplay: () => beginReplay(),
  onReplayAgain: () => restartReplay(),
});

let pendingSeed = localPresenter.view.config.seed;

const muster = createMusterView({
  onBegin: (roster, seed) => {
    if (onlineFlow?.active) onlineFlow.submitRoster(roster);
    else if (seed !== null) beginBattle(roster, seed);
  },
  onBack: () => {
    if (onlineFlow?.active) void onlineFlow.leave();
    else returnToMainMenu();
  },
  onChange: (roster) => {
    if (onlineFlow?.active) onlineFlow.noteDraft(roster);
  },
});
musterRoot.append(muster.element);

const menu = createMainMenu({
  onPlaySinglePlayer: () => openMuster(),
  onCreateOnline: () => void onlineFlow?.createRoom(),
  onJoinOnline: (code) => void onlineFlow?.joinRoom(code),
  onOpenRulebook: () => openRulebook('current'),
});
menuRoot.append(menu.element);

const rulebook = createRulebookView({
  onClose: () => closeRulebook(),
  onTabChange: (tab) => {
    const hash = rulebookHash(tab);
    if (location.hash.includes('room=')) return;
    if (location.hash !== hash) {
      history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    }
  },
});
app.append(rulebook.element);

onlineFlow = new OnlineFlow({
  createTransport: (code) => new TrysteroTransport(code),
  player: animator,
  sound,
  reducedMotion,
  enterOnlineStage,
  beginOnlineMuster,
  beginOnlineBattle,
  hideMuster: () => muster.hide(),
  showMainMenu,
  lobbyElement: menu.onlineRoom,
  setLobbyVisible: (visible) => menu.setOnlineRoomVisible(visible),
});
onlineRoot.append(onlineFlow.panel);
onlineBannerRoot.append(onlineFlow.banner);

// Lower-right state ribbon, directly above Lock Orders, with decisions above it.
stageLane.append(gameRibbon.element, promptCard.element, commandDock.element);
app.append(victoryOverlay.element);

function attachPresenter(next: UiPresenter): void {
  unsubscribePresenter?.();
  unsubscribePresenter = null;
  sound.cancel();
  presenter = next;
  humanSeat = next.view.localSeat ?? HUMAN_SEAT;
  board.setOrientation(humanSeat === 0 ? 'p1-bottom' : 'p2-bottom');
  inspector.setViewer(humanSeat);
  renderView();
  unsubscribePresenter = next.subscribe(syncMatch);
  syncMatch(next.view);
}

function openMuster(): void {
  menu.hide();
  victoryOverlay.hide();
  appShell.hidden = true;
  muster.open({ seed: pendingSeed });
}

function beginBattle(roster: MusterRoster, seed: number): void {
  pendingSeed = seed;
  startMatch({ p1Roster: roster, p2Preset: aiPresetForSeed(seed), seed });
}

function startMatch(config: MatchConfig): void {
  menu.hide();
  muster.hide();
  victoryOverlay.hide();
  appShell.hidden = false;
  modeSubtitle.textContent = 'Local vs AI arena';
  localPresenter.reset(config);
  attachPresenter(localPresenter);
  renderView();
  renderStatus();
}

function enterOnlineStage(): void {
  sound.cancel();
  menu.hide();
  muster.hide();
  victoryOverlay.hide();
  appShell.hidden = true;
  inspector.setOpen(false);
  callout.hide();
}

function beginOnlineMuster(draft: MusterRoster | undefined, seat: PlayerId): void {
  menu.hide();
  victoryOverlay.hide();
  appShell.hidden = true;
  inspector.setOpen(false);
  callout.hide();
  muster.open({ initialRoster: draft, player: seat });
}

function beginOnlineBattle(next: OnlinePresenter): void {
  menu.hide();
  muster.hide();
  victoryOverlay.hide();
  appShell.hidden = false;
  modeSubtitle.textContent = 'Online peer-to-peer arena';
  attachPresenter(next);
  renderView();
  renderStatus();
}

/** Play the just-finished match from its recorded frames, in memory only. */
function beginReplay(): void {
  if (replay) return;
  const timeline = presenter.replayTimeline();
  if (!timeline) return;
  victoryOverlay.hide();
  const controller = createReplayPresenter(timeline, {
    player: animator,
    sound,
    onComplete: () => showReplayComplete(),
  });
  replay = controller;
  attachPresenter(controller);
  modeSubtitle.textContent = 'Match replay';
  replayExitButton.hidden = false;
  controller.start();
}

function restartReplay(): void {
  if (!replay) return;
  victoryOverlay.hide();
  replay.restart();
}

function showReplayComplete(): void {
  const active = replay;
  if (!active || !active.complete) return;
  victoryOverlay.show(active.view.state, {
    winner: active.timeline.result,
    ...(active.timeline.localSeat !== undefined ? { localSeat: active.timeline.localSeat } : {}),
    replay: true,
    replayComplete: true,
  });
}

/** Stop playback and release the replay view source. Does not switch screens. */
function stopReplay(): void {
  const active = replay;
  if (!active) return;
  replay = null;
  active.dispose();
  replayExitButton.hidden = true;
}

/** Reset visible UI to the main menu without touching the network layer. */
function openRulebook(tab: RulebookTab = 'current'): void {
  menu.hide();
  rulebook.show(tab);
}

function closeRulebook(): void {
  rulebook.hide();
  if (rulebookTabFromHash(location.hash) !== null) {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  }
  menu.show('home');
}

/** Reset visible UI to the main menu without touching the network layer. */
function showMainMenu(): void {
  stopReplay();
  localPresenter.discardReplay();
  sound.cancel();
  victoryOverlay.hide();
  muster.hide();
  inspector.setOpen(false);
  callout.hide();
  appShell.hidden = true;
  unsubscribePresenter?.();
  unsubscribePresenter = null;
  presenter = localPresenter;
  humanSeat = HUMAN_SEAT;
  board.setOrientation('p1-bottom');
  inspector.setViewer(HUMAN_SEAT);
  modeSubtitle.textContent = 'Local vs AI arena';
  menu.show('home');
}

function returnToMainMenu(): void {
  if (replay) {
    stopReplay();
    victoryOverlay.hide();
  }
  if (onlineFlow?.active) {
    void onlineFlow.leave();
    return;
  }
  showMainMenu();
}

function soldierAt(
  tile: TileId | null,
): { token: TokenSoldier; soldier: (typeof presenter.view.state.soldiers)[number] } | null {
  if (tile === null) return null;
  const token =
    (presenter.view.screen === 'planning' ? previewTokenByTile.get(tile) : undefined) ??
    tokenByTile.get(tile);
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
    } else if (active && active.soldier.alive && active.soldier.owner === humanSeat) {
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
  if (!soldier || !soldier.alive || soldier.owner !== humanSeat) return false;
  if (
    plannedMoveOrders(soldier, draft[soldierId]?.[0]) === 0 ||
    movementSpeed(soldier) <= 0
  ) {
    return false;
  }
  soldierDrag = { soldierId, baselineDraft: draft, path: [] };
  return true;
}

/** Extend the dragged path tile by tile and preview that exact route live. */
function handleSoldierDragMove(soldierId: string, tile: TileId): void {
  const view = presenter.view;
  const drag = soldierDrag;
  if (!drag || drag.soldierId !== soldierId || view.screen !== 'planning') return;
  const soldier = soldierById.get(soldierId);
  if (!soldier || !soldier.alive || soldier.owner !== humanSeat) return;

  const nextPath = extendMovePath(
    soldier.tile,
    drag.path,
    tile,
    movementSpeed(soldier) *
      plannedMoveOrders(soldier, drag.baselineDraft[soldierId]?.[0]),
  );
  if (nextPath === drag.path) return;
  drag.path = nextPath;

  if (selectedSoldierId !== soldierId) {
    selectedSoldierId = soldierId;
    board.setSelectedTile(soldier.tile);
    inspector.setSelectedId(soldier.id);
  }
  const route = moveRouteFromPath(soldier, nextPath, drag.baselineDraft);
  draft = route
    ? applyMovePlan(
        drag.baselineDraft,
        soldierId,
        routeLegPlans(route, soldier),
        orderCapacity(soldier),
      )
    : drag.baselineDraft;
  syncOrders(view);
  renderStatus();
}

/** First order slot still awaiting a choice for this soldier, if any. */
function availableOrderSlot(soldierId: string): 0 | 1 | null {
  const pair = draft[soldierId];
  const soldier = soldierById.get(soldierId);
  if (!pair || !soldier) return null;
  if (pair[0].kind === 'unselected') return 0;
  if (orderCapacity(soldier) === 1) return null;
  if (pair[1].kind === 'unselected') return 1;
  return null;
}

/**
 * Drop commits the path walked during the drag; dropping off-board cancels it.
 * Passing through another plan's destination is legal, so a conflict is only
 * rejected when the path ends there.
 */
function handleSoldierDragEnd(soldierId: string, tile: TileId | null): void {
  const drag = soldierDrag;
  if (!drag || drag.soldierId !== soldierId) return;
  const destination = plannedDestinationOf(draft[soldierId]);
  const conflicts =
    destination !== null &&
    plannedMoveDestinations(drag.baselineDraft, soldierId).has(destination.tile);
  if ((tile === null || conflicts) && drag.path.length > 0) {
    draft = drag.baselineDraft;
  }
  const moved = tile !== null && drag.path.length > 0 && draft !== drag.baselineDraft;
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

/** Board target choice for a decision prompt; opens an anchored option menu if needed. */
function chooseAttackTarget(tile: TileId): boolean {
  const view = presenter.view;
  const prompt = attackPromptForView(view);
  if (!prompt) return false;
  const target = attackTargetsFor(view.state, prompt).find((candidate) => candidate.tile === tile);
  if (!target) return false;
  if (target.options.length === 1) {
    presenter.answer({ kind: 'attack', optionId: target.options[0]!.id });
    return true;
  }
  const presentation = presentPrompt(view.state, { ...prompt, options: [...target.options] });
  choiceMenu.show(
    board.getTokenAnchorRect(target.soldierId) ?? board.getTileClientRect(tile),
    presentation,
  );
  return true;
}

function grapplePromptForView(view: MatchView) {
  return view.screen === 'prompt' && view.prompt?.kind === 'grapple' ? view.prompt : null;
}

function chooseGrappleTarget(tile: TileId): boolean {
  const view = presenter.view;
  const prompt = grapplePromptForView(view);
  if (!prompt) return false;
  const target = grappleTargetsFor(view.state, prompt).find((candidate) => candidate.tile === tile);
  if (!target) return false;
  if (target.options.length === 1) {
    presenter.answer({ kind: 'grapple', optionId: target.options[0]!.id });
    return true;
  }
  const presentation = presentPrompt(view.state, { ...prompt, options: [...target.options] });
  choiceMenu.show(
    board.getTokenAnchorRect(target.soldierId) ?? board.getTileClientRect(tile),
    presentation,
  );
  return true;
}

function lootPromptForView(view: MatchView) {
  return view.screen === 'prompt' && view.prompt?.kind === 'loot' ? view.prompt : null;
}

function chooseLootTarget(tile: TileId): boolean {
  const view = presenter.view;
  const prompt = lootPromptForView(view);
  if (!prompt) return false;
  const target = lootTargetsFor(prompt).find((candidate) => candidate.tile === tile);
  if (!target) return false;
  if (target.options.length === 1) {
    presenter.answer({ kind: 'loot', optionId: target.options[0]!.id });
    return true;
  }
  const presentation = presentPrompt(view.state, { ...prompt, options: [...target.options] });
  choiceMenu.show(board.getTileClientRect(tile), presentation);
  return true;
}

function givePromptForView(view: MatchView) {
  return view.screen === 'prompt' && view.prompt?.kind === 'give' ? view.prompt : null;
}

function chooseGiveTarget(tile: TileId): boolean {
  const view = presenter.view;
  const prompt = givePromptForView(view);
  if (!prompt) return false;
  const target = giveTargetsFor(view.state, prompt).find((candidate) => candidate.tile === tile);
  if (!target) return false;
  if (target.options.length === 1) {
    const option = target.options[0]!;
    if (option.ammo === null || option.ammo.max <= 1) {
      presenter.answer(
        option.ammo !== null
          ? { kind: 'give', optionId: option.id, amount: option.ammo.max }
          : { kind: 'give', optionId: option.id },
      );
      return true;
    }
  }
  const presentation = presentPrompt(view.state, { ...prompt, options: [...target.options] });
  choiceMenu.show(
    board.getTokenAnchorRect(target.soldierId) ?? board.getTileClientRect(tile),
    presentation,
  );
  return true;
}

/** Board activation answers an activation prompt; movement uses drag and rotation controls. */
function handleBoardTileActivate(tile: TileId): void {
  const view = presenter.view;
  if (view.screen !== 'prompt' || !view.prompt) return;
  switch (view.prompt.kind) {
    case 'activation': {
      const active = soldierAt(tile);
      if (active && active.soldier.alive && view.prompt.options.includes(active.soldier.id)) {
        presenter.answer({ kind: 'activation', soldierId: active.soldier.id });
      }
      return;
    }
    case 'attack':
      chooseAttackTarget(tile);
      return;
    case 'grapple':
      chooseGrappleTarget(tile);
      return;
    case 'loot':
      chooseLootTarget(tile);
      return;
    case 'give':
      chooseGiveTarget(tile);
      return;
    case 'receiveGive': {
      const prompt = view.prompt;
      const receiver = view.state.soldiers.find((soldier) => soldier.id === prompt.receiverId);
      if (!receiver || receiver.tile !== tile) return;
      choiceMenu.show(
        board.getTokenAnchorRect(prompt.receiverId) ?? board.getTileClientRect(tile),
        presentPrompt(view.state, prompt),
      );
      return;
    }
    default:
      return;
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

function grappleIndicatorForView(view: MatchView): PendingAttackIndicator | null {
  const prompt = grapplePromptForView(view);
  const hovered = board.getHoveredTile();
  if (!prompt || hovered === null) return null;
  const target = grappleTargetsFor(view.state, prompt).find((candidate) => candidate.tile === hovered);
  if (!target) return null;
  const option = target.options[0];
  if (!option) return null;
  const attacker = view.state.soldiers.find((soldier) => soldier.id === prompt.soldierId);
  const defender = view.state.soldiers.find((soldier) => soldier.id === target.soldierId);
  if (!attacker || !defender) return null;
  const ranged = option.mode === 'bolas';
  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    attackerTile: attacker.tile,
    defenderTile: defender.tile,
    kind: ranged ? 'ranged' : 'melee',
    mode: ranged ? 'thrown' : 'melee',
  };
}

function handleBoardContext(tile: TileId): void {
  const view = presenter.view;
  if (view.screen === 'presenting') return;
  if (chooseAttackTarget(tile) || chooseGrappleTarget(tile) || chooseLootTarget(tile) || chooseGiveTarget(tile)) {
    return;
  }
  if (view.screen === 'prompt' && view.prompt) {
    switch (view.prompt.kind) {
      case 'attack':
      case 'grapple':
      case 'loot':
      case 'give':
        return;
      default:
        break;
    }
  }

  const active = soldierAt(tile);
  if (!active) return;
  board.setSelectedTile(tile);
  inspector.setSelectedId(active.soldier.id);
  inspector.setOpen(true);
  if (view.screen === 'planning' && active.soldier.alive && active.soldier.owner === humanSeat) {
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
  } else if (view.screen === 'prompt' && view.prompt?.kind === 'grapple') {
    board.setAttackIndicator(grappleIndicatorForView(view));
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
  if (!soldier || !soldier.alive || soldier.owner !== humanSeat) return false;
  if (plannedMoveOrders(soldier, draft[soldierId]?.[0]) === 0) return false;
  const planned = plannedFacingFor(soldier, draft);
  const destination = planned.hasMove ? planned.tile : soldier.tile;
  if (plannedMoveDestinations(draft, soldier.id).has(destination)) return false;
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
        presenter.lockOrders(draftToPlan(view.state, humanSeat, draft, stanceDraft));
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
  if (!soldier || !soldier.alive || soldier.owner !== humanSeat) return null;
  const region = moveRegions(view.state, soldier, draft);
  const planned = plannedMoveFor(view.state, soldier, draft);
  const plannedFacing = plannedFacingFor(soldier, draft);
  return {
    selectedSoldierId: soldier.id,
    region,
    destination: planned?.destination ?? null,
    route: planned?.route ?? null,
    facing: plannedFacing.facing,
    facingTile: plannedFacing.tile,
    canRotate: plannedMoveOrders(soldier, draft[soldier.id]?.[0]) > 0,
  };
}

/** Keep committed routes and facing wedges visible while orders execute. */
function syncExecutionOverlay(view: MatchView): void {
  const plans = executionMoves(view.state, humanSeat);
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

  const planned = plannedMoves(view.state, humanSeat, draft);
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

function syncAttackOverlay(view: MatchView, context: PlannerContext | null): void {
  if (view.screen !== 'planning') {
    board.setAttackReachOverlays([]);
    return;
  }
  board.setAttackReachOverlays(
    attackReachOverlaysFor(
      view.state,
      humanSeat,
      draft,
      context?.selectedSoldierId ?? null,
    ),
  );
}

/**
 * Show every planned Move destination as a translucent copy of the soldier
 * token. The selected soldier is painted last so its ghost stays on top when
 * several plans share a tile; the command ring anchors to that ghost.
 */
function syncPreviewTokens(view: MatchView): void {
  if (view.screen !== 'planning') {
    previewTokenByTile = new Map();
    board.setPreviewTokens([]);
    return;
  }
  const previews = plannedMoves(view.state, humanSeat, draft).flatMap((move) => {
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
  previewTokenByTile = new Map(previews.map((token) => [token.tile, token]));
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
    if (!soldier.alive || soldier.owner !== humanSeat) continue;
    const orders = draftOrderCount(draft[soldier.id]);
    if (orders >= orderCapacity(soldier)) continue;
    highlights.push({ tile: soldier.tile, orders });
  }
  return highlights;
}

function syncOrders(view: MatchView): void {
  if (view.screen !== 'planning') {
    planningProgress = null;
    draftKey = null;
    selectedSoldierId = null;
    soldierDrag = null;
    commandDock.hide();
    reactionControl.hide();
    orderRing.hide();
    board.setOrderHighlights([]);
    previewTokenByTile = new Map();
    board.setPreviewTokens([]);
    syncMoveOverlay(view, null);
    board.setAttackReachOverlays([]);
    renderGameStatus(view);
    return;
  }
  const key = `${view.matchId}:${view.round}:${humanSeat}`;
  if (key !== draftKey) {
    draftKey = key;
    draft = createPlanDraft(view.state, humanSeat);
    stanceDraft = createStanceDraft(view.state, humanSeat);
    selectedSoldierId = null;
    soldierDrag = null;
  }
  if (selectedSoldierId !== null) {
    const soldier = soldierById.get(selectedSoldierId);
    if (!soldier || !soldier.alive || soldier.owner !== humanSeat) {
      selectedSoldierId = null;
    }
  }
  board.setTokens(planningTokens(view.state, humanSeat, draft));
  const validation = validateDraft(view.state, humanSeat, draft, stanceDraft);
  planningProgress = planProgressFor(view.state, humanSeat, validation);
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
  renderGameStatus(view);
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
  const grapplePrompt = grapplePromptForView(view);
  const grappleTargets = grapplePrompt ? grappleTargetsFor(view.state, grapplePrompt) : [];
  board.setAttackTargets([
    ...attackTargets.map((target) => target.tile),
    ...grappleTargets.map((target) => target.tile),
  ]);
  const activationPrompt =
    view.screen === 'prompt' && view.prompt?.kind === 'activation' ? view.prompt : null;
  const lootPrompt = lootPromptForView(view);
  const givePrompt = givePromptForView(view);
  let decisionTargetTiles: TileId[] = [];
  if (activationPrompt) {
    decisionTargetTiles = activationTargetsFor(view.state, activationPrompt);
  } else if (lootPrompt) {
    decisionTargetTiles = lootTargetsFor(lootPrompt).map((target) => target.tile);
  } else if (givePrompt) {
    decisionTargetTiles = giveTargetsFor(view.state, givePrompt).map((target) => target.tile);
  } else if (view.screen === 'prompt' && view.prompt?.kind === 'receiveGive') {
    const receiverId = view.prompt.receiverId;
    const receiver = view.state.soldiers.find((soldier) => soldier.id === receiverId);
    if (receiver) decisionTargetTiles = [receiver.tile];
  }
  board.setActivationTargets(decisionTargetTiles);
  board.setAttackIndicator(attackIndicatorForView(view) ?? grappleIndicatorForView(view));
  inspector.setState(view.state);
  eventLog.render(view);
  syncOrders(view);

  choiceMenu.hide();
  let cardPrompt: Prompt | null = null;
  if (view.screen === 'prompt' && view.prompt) {
    if (
      view.prompt.kind === 'chooseOrder' ||
      view.prompt.kind === 'stopBleeding' ||
      view.prompt.kind === 'severedArm'
    ) {
      cardPrompt = view.prompt;
    }
  }
  if (cardPrompt) promptCard.show(view.state, cardPrompt);
  else promptCard.hide();
  if (view.screen === 'prompt' && view.prompt?.kind === 'receiveGive') {
    const prompt = view.prompt;
    const receiver = view.state.soldiers.find((soldier) => soldier.id === prompt.receiverId);
    choiceMenu.show(
      board.getTokenAnchorRect(prompt.receiverId) ??
        (receiver ? board.getTileClientRect(receiver.tile) : null),
      presentPrompt(view.state, prompt),
    );
  }
  if (view.screen === 'victory' && !replay) {
    victoryOverlay.show(view.state, {
      ...(view.result !== undefined ? { winner: view.result } : {}),
      ...(view.localSeat !== undefined ? { localSeat: view.localSeat } : {}),
      replay: !reducedMotion && presenter.replayTimeline() !== null,
    });
  } else if (!replay) {
    victoryOverlay.hide();
  }

  if (view.screen === 'planning') refreshHoverCallout();
  else callout.hide();
  renderStatus();
}

function describeZone(tile: TileId): string {
  const zone = board.geometry.byTile.get(tile)?.zone ?? null;
  return zone === null ? 'Open ground' : `Player ${zone + 1} deployment`;
}

/** Refresh the persistent state ribbon. Cheap to call often; writes are diffed. */
function renderGameStatus(view: MatchView): void {
  const context = planningProgress ? { planning: planningProgress } : undefined;
  gameRibbon.render(gameStatusFor(view, context));
}

/**
 * Bottom status line: contextual hover and selection details only. The state
 * ribbon above the board owns the phase, whose move it is and what is
 * expected; the prompt card and command dock own their own actions.
 */
function renderStatus(): void {
  const view = presenter.view;
  const seat = `Player ${humanSeat + 1} · Round ${view.round}`;
  if (view.screen === 'victory') {
    statusText.textContent = `${seat} · Battle concluded`;
    concedeButton.hidden = true;
    return;
  }
  concedeButton.hidden = replay !== null || !(onlineFlow?.inBattle && view.localSeat !== undefined);
  if (view.screen === 'presenting' || view.screen === 'waiting') {
    statusText.textContent = seat;
    return;
  }
  const hovered = board.getHoveredTile();
  const selected = board.getSelectedTile();
  const active = hovered ?? selected;
  if (active === null) {
    statusText.textContent =
      view.screen === 'planning'
        ? `${seat} · Hover a tile for details · Click a soldier to inspect`
        : seat;
    return;
  }
  const isSelected = selected === active;
  const token =
    (view.screen === 'planning' ? previewTokenByTile.get(active) : undefined) ??
    tokenByTile.get(active);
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

/** Reflect the local-side viewpoint in the near/far legend. */
function renderView(): void {
  const { homeEdge } = board.geometry;
  const localSeat = presenter.view.localSeat;
  legendSideP1.textContent = homeEdge[0] === 'bottom' ? 'near side' : 'far side';
  legendSideP2.textContent = homeEdge[1] === 'bottom' ? 'near side' : 'far side';
  if (localSeat === undefined) {
    legendLabelP1.textContent = 'Player 1';
    legendLabelP2.textContent = 'Player 2';
    modeSubtitle.textContent = 'Local vs AI arena';
  } else {
    legendLabelP1.textContent = localSeat === 0 ? 'You · Player 1' : 'Opponent · Player 1';
    legendLabelP2.textContent = localSeat === 1 ? 'You · Player 2' : 'Opponent · Player 2';
    modeSubtitle.textContent = 'Online peer-to-peer arena';
  }
}

toggleButton.addEventListener('click', () => {
  inspector.setOpen(!inspector.isOpen());
});

concedeButton.addEventListener('click', () => {
  if (!onlineFlow?.active || replay) return;
  if (!window.confirm('Concede this match? Your opponent will be declared the winner.')) return;
  void onlineFlow.concede();
});

replayExitButton.addEventListener('click', () => {
  returnToMainMenu();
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

attachPresenter(localPresenter);

async function boot(): Promise<void> {
  const resumed = await onlineFlow?.resumeFromLocation();
  if (resumed) return;
  const invitedCode = roomCodeFromLocation();
  if (invitedCode) {
    menu.show('2p');
    void onlineFlow?.joinRoom(formatRoomCode(invitedCode));
  } else {
    const rulebookTab = rulebookTabFromHash(location.hash);
    if (rulebookTab) openRulebook(rulebookTab);
    else menu.show('home');
  }
}
void boot();
