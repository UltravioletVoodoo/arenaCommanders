import {
  NORTH,
  SOUTH,
  START_TILES,
  makeTool,
  makeWeapon,
  type PlayerId,
  type TileId,
} from '@arena/engine';
import { createBoardView } from '../board/board';
import { escapeHtml } from '../match/html';
import { renderMusterFigureSvg } from '../tokens/render';
import type { TokenSoldier } from '../tokens/model';
import { buttonClass } from '../ui/button';
import {
  armorName,
  itemName,
  soldierDisplayName,
  type DeploymentCheck,
  type MusterItem,
  type MusterRoster,
  type MusterSoldier,
} from './roster';
import './deploymentView.css';

export interface DeploymentViewOptions {
  readonly onPlace: (soldierIndex: number, tile: TileId) => void;
  readonly onUnplace: (soldierIndex: number) => void;
  readonly onBack: () => void;
  readonly onStart: () => void;
}

export interface DeploymentViewState {
  readonly player: PlayerId;
  readonly roster: MusterRoster;
  readonly check: DeploymentCheck;
  /** False while the loadout itself is not ready or soldiers remain unplaced. */
  readonly canStart: boolean;
  /** A loadout error that blocks the battle before deployment matters. */
  readonly rosterError?: string | null;
}

export interface DeploymentView {
  readonly element: HTMLElement;
  render(state: DeploymentViewState): void;
  focus(): void;
  reset(): void;
}

function tokenItem(item: MusterItem, uid: string) {
  return item.kind === 'weapon' ? makeWeapon(uid, item.id) : makeTool(uid, item.id);
}

function tokenFor(
  soldier: MusterSoldier,
  index: number,
  player: PlayerId,
  tile: TileId,
): TokenSoldier {
  const id = `deploy-${player}-${index}`;
  const held = soldier.held.map((item, itemIndex) =>
    tokenItem(item, `${id}-h${itemIndex + 1}`),
  );
  return {
    id,
    owner: player,
    index,
    name: soldierDisplayName(soldier, index, player),
    tile,
    facing: player === 0 ? SOUTH : NORTH,
    held,
    armor: [...soldier.armor],
  };
}

function kitSummary(soldier: MusterSoldier): string {
  const parts = [...soldier.held, ...soldier.stowed].map(itemName);
  if (soldier.armor.length > 0) parts.push(soldier.armor.map(armorName).join(' + '));
  if (soldier.arrows > 0) parts.push(`${soldier.arrows} arrows`);
  if (soldier.bullets > 0) parts.push(`${soldier.bullets} bullets`);
  return parts.length > 0 ? parts.join(' · ') : 'No weapons or tools';
}

/**
 * The final muster stage: place every soldier on one of the player's four
 * starting tiles. The board is the real arena board; unplaced soldiers wait in
 * the list beside it. Pointer drag, HTML drag from the list and click/tap
 * selection all feed the same pure placement edits owned by the roster draft.
 */
export function createDeploymentView(options: DeploymentViewOptions): DeploymentView {
  const root = document.createElement('section');
  root.className = 'deployment-screen';
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute('aria-label', 'Deploy your soldiers');

  root.innerHTML = `
    <header class="deployment-header">
      <div class="deployment-heading">
        <p class="muster-kicker" data-deploy-kicker>Muster · Deployment</p>
        <h1 class="muster-title">Deploy your soldiers</h1>
        <p class="deployment-hint">Drag each soldier onto a highlighted starting tile, or select a soldier and then a tile. All four must be placed. Soldiers face the enemy.</p>
      </div>
      <div class="deployment-progress" data-deploy-progress aria-live="polite">0 of 4 placed</div>
    </header>
    <div class="deployment-body">
      <div class="deployment-board">
        <div class="deployment-board-mount" data-deployment-board></div>
      </div>
      <aside class="deployment-tray" aria-label="Your soldiers">
        <div class="deployment-tray-head">
          <h2 class="deployment-tray-title">Your soldiers</h2>
        </div>
        <p class="deployment-tray-hint">Drag a soldier onto a highlighted tile. Drop onto an occupied tile to swap; use ↩ to return a deployed soldier to the tray.</p>
        <ul class="deployment-roster" data-deploy-roster></ul>
        <p class="deployment-status" id="deployment-status" aria-live="polite"></p>
      </aside>
    </div>
    <footer class="deployment-footer">
      <button type="button" class="${buttonClass()}" data-deploy-action="back" data-focus-key="deploy-back">← Back to armory</button>
      <div class="deployment-footer-actions">
        <span class="deployment-error" id="deployment-error" role="alert"></span>
        <button type="button" class="${buttonClass({ variant: 'primary' })}" data-deploy-action="start" data-focus-key="deploy-start" disabled>Start battle</button>
      </div>
    </footer>`;

  const boardMount = root.querySelector<HTMLElement>('[data-deployment-board]')!;
  const kickerEl = root.querySelector<HTMLElement>('[data-deploy-kicker]')!;
  const progressEl = root.querySelector<HTMLElement>('[data-deploy-progress]')!;
  const rosterEl = root.querySelector<HTMLElement>('[data-deploy-roster]')!;
  const statusEl = root.querySelector<HTMLElement>('#deployment-status')!;
  const errorEl = root.querySelector<HTMLElement>('#deployment-error')!;
  const startButton = root.querySelector<HTMLButtonElement>('[data-deploy-action="start"]')!;

  let state: DeploymentViewState | null = null;
  let selected: number | null = null;
  let hoverTile: TileId | null = null;
  let htmlDragSoldier: number | null = null;
  let boardDrag: { readonly soldierIndex: number; readonly originTile: TileId } | null = null;
  let tokenIndexById = new Map<string, number>();

  const zoneTiles = (): readonly TileId[] => START_TILES[state?.player ?? 0]!;

  const tileNode = (tile: TileId): SVGGElement | null =>
    boardMount.querySelector<SVGGElement>(`.tile[data-tile="${tile}"]`);

  const setHoverTile = (tile: TileId | null): void => {
    if (tile === hoverTile) return;
    if (hoverTile !== null) tileNode(hoverTile)?.classList.remove('is-deploy-hover');
    hoverTile = tile;
    if (tile !== null) tileNode(tile)?.classList.add('is-deploy-hover');
  };

  const clearHover = (): void => setHoverTile(null);

  const tileFromTarget = (target: EventTarget | null): TileId | null => {
    if (!(target instanceof Element)) return null;
    const node = target.closest<SVGElement>('.tile[data-tile]');
    if (!node || !boardMount.contains(node)) return null;
    const tile = Number(node.getAttribute('data-tile'));
    return Number.isInteger(tile) ? (tile as TileId) : null;
  };

  const focusByKey = (key: string): boolean => {
    const nodes = [...root.querySelectorAll<HTMLElement>('[data-focus-key]')];
    const target = nodes.find((node) => node.dataset.focusKey === key);
    if (!target || ('disabled' in target && (target as HTMLButtonElement).disabled)) return false;
    target.focus({ preventScroll: true });
    return true;
  };

  const board = createBoardView(boardMount, {
    orientation: 'p1-bottom',
    tokens: [],
    markers: [],
    onTileActivate: (tile) => handleTileActivate(tile),
    onSoldierDragStart: (soldierId) => handleBoardDragStart(soldierId),
    onSoldierDragMove: (_soldierId, tile) => {
      if (!boardDrag) return;
      setHoverTile(zoneTiles().includes(tile) ? tile : null);
    },
    onSoldierDragEnd: (soldierId, tile) => {
      const drag = boardDrag;
      boardDrag = null;
      clearHover();
      if (!drag || tokenIndexById.get(soldierId) !== drag.soldierIndex) return;
      if (state === null || tile === null || !zoneTiles().includes(tile)) return;
      options.onPlace(drag.soldierIndex, tile);
    },
    onSoldierDragCancel: () => {
      boardDrag = null;
      clearHover();
    },
  });

  function handleBoardDragStart(soldierId: string): boolean {
    const current = state;
    if (!current) return false;
    const index = tokenIndexById.get(soldierId);
    if (index === undefined) return false;
    const soldier = current.roster.soldiers[index];
    if (!soldier || soldier.tile === null) return false;
    selected = null;
    applySelection();
    boardDrag = { soldierIndex: index, originTile: soldier.tile };
    return true;
  }

  function handleTileActivate(tile: TileId): void {
    const current = state;
    if (!current) return;
    if (!zoneTiles().includes(tile)) {
      // Enemy and neutral tiles are not placement targets.
      applySelection();
      return;
    }
    if (selected !== null) {
      const soldier = current.roster.soldiers[selected];
      if (!soldier) {
        selectSoldier(null);
        return;
      }
      if (soldier.tile === tile) {
        // Clicking the selected soldier's own tile drops the selection.
        selectSoldier(null);
        return;
      }
      const index = selected;
      selectSoldier(null);
      options.onPlace(index, tile);
      return;
    }
    const occupant = current.roster.soldiers.findIndex((soldier) => soldier.tile === tile);
    if (occupant >= 0) {
      selectSoldier(occupant);
      return;
    }
    // An unselected click on an empty zone tile does not keep a board selection.
    applySelection();
  }

  function applySelection(): void {
    const current = state;
    if (!current) return;
    for (const node of root.querySelectorAll<HTMLElement>('[data-deploy-soldier]')) {
      const index = Number(node.dataset.deploySoldier);
      const isSelected = selected === index;
      node.classList.toggle('is-selected', isSelected);
      node.setAttribute('aria-pressed', String(isSelected));
    }
    const tile = selected !== null ? (current.roster.soldiers[selected]?.tile ?? null) : null;
    board.setSelectedTile(tile);
    updateStatus();
  }

  function selectSoldier(index: number | null): void {
    if (index !== null && !state?.roster.soldiers[index]) return;
    selected = selected === index ? null : index;
    applySelection();
  }

  function updateStatus(): void {
    const current = state;
    if (!current) return;
    if (current.rosterError) {
      statusEl.textContent = current.rosterError;
      return;
    }
    const errors = current.check.errors;
    if (errors.length > 0) {
      statusEl.textContent = errors[0] ?? '';
      return;
    }
    if (selected !== null) {
      const soldier = current.roster.soldiers[selected];
      if (soldier) {
        const name = soldierDisplayName(soldier, selected, current.player);
        statusEl.textContent =
          soldier.tile === null
            ? `Placing ${name}: choose a highlighted starting tile.`
            : `Moving ${name}: choose another highlighted tile to move or swap, or use ↩ to return to the tray.`;
        return;
      }
    }
    if (current.check.unplaced.length > 0) {
      statusEl.textContent = `${current.check.placed} of 4 placed. Drag or select a soldier, then choose a highlighted starting tile.`;
      return;
    }
    statusEl.textContent = 'All four soldiers are deployed and facing the enemy.';
  }

  function soldierRowHtml(soldier: MusterSoldier, index: number): string {
    const current = state!;
    const name = soldierDisplayName(soldier, index, current.player);
    const placed = soldier.tile !== null;
    const kit = kitSummary(soldier);
    const selectedAttr = selected === index ? ' is-selected' : '';
    const stateLabel = placed ? 'Deployed' : 'In tray';
    return `<li class="deployment-row${placed ? ' is-placed' : ' is-unplaced'}">
      <button type="button" class="deployment-soldier${selectedAttr}" draggable="true" data-deploy-soldier="${index}" data-focus-key="deploy-soldier-${index}" aria-pressed="${selected === index}" title="${escapeHtml(`${name}: ${kit}. ${stateLabel}.`)}">
        <span class="deployment-figure" aria-hidden="true">${renderMusterFigureSvg(soldier.armor, soldier.held)}</span>
        <span class="deployment-soldier-copy">
          <strong>${escapeHtml(name)}</strong>
          <span class="deployment-soldier-kit">${escapeHtml(kit)}</span>
        </span>
        <span class="deployment-soldier-state">${stateLabel}</span>
      </button>
      ${placed ? `<button type="button" class="deployment-recall" data-deploy-action="recall" data-soldier="${index}" data-focus-key="deploy-recall-${index}" aria-label="${escapeHtml(`Return ${name} to the tray`)}" title="Return to tray">↩</button>` : ''}
    </li>`;
  }

  function syncBoard(): void {
    const current = state;
    if (!current) return;
    tokenIndexById = new Map();
    const tokens: TokenSoldier[] = [];
    current.roster.soldiers.forEach((soldier, index) => {
      if (soldier.tile === null) return;
      const token = tokenFor(soldier, index, current.player, soldier.tile);
      tokenIndexById.set(token.id, index);
      tokens.push(token);
    });
    board.setTokens(tokens);
    board.setActivationTargets(zoneTiles());
  }

  function restoreFocus(key: string | undefined): void {
    if (!key) return;
    if (focusByKey(key)) return;
    if (key.startsWith('deploy-recall-')) {
      const index = key.slice('deploy-recall-'.length);
      focusByKey(`deploy-soldier-${index}`);
    }
  }

  function render(next: DeploymentViewState): void {
    const previous = state;
    state = next;
    if (selected !== null && !next.roster.soldiers[selected]) selected = null;
    const active = document.activeElement;
    const focusKey =
      active instanceof HTMLElement && root.contains(active) ? active.dataset.focusKey : undefined;

    if (!previous || previous.player !== next.player) {
      board.setOrientation(next.player === 0 ? 'p1-bottom' : 'p2-bottom');
    }

    kickerEl.textContent = `Muster · Player ${next.player + 1} · Deployment`;
    progressEl.textContent = `${next.check.placed} of 4 placed`;
    rosterEl.innerHTML = next.roster.soldiers
      .map((soldier, index) => soldierRowHtml(soldier, index))
      .join('');
    errorEl.textContent = next.rosterError ?? next.check.errors[0] ?? '';
    startButton.disabled = !next.canStart;
    startButton.title = next.canStart
      ? 'Begin the battle with this deployment.'
      : next.rosterError
        ? next.rosterError
        : next.check.unplaced.length > 0
          ? 'Place all four soldiers on starting tiles first.'
          : 'Fix the roster before starting.';

    syncBoard();
    applySelection();
    restoreFocus(focusKey);
  }

  function endHtmlDrag(): void {
    htmlDragSoldier = null;
    clearHover();
    root.classList.remove('is-dragging-soldier');
  }

  /* ------------------------------------------------------------------ */
  /* Events inside the deployment stage                                  */
  /* ------------------------------------------------------------------ */

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const action = target.closest<HTMLElement>('[data-deploy-action]');
    if (action && root.contains(action)) {
      if (action.hasAttribute('disabled')) return;
      const kind = action.dataset.deployAction;
      if (kind === 'back') {
        selectSoldier(null);
        options.onBack();
        return;
      }
      if (kind === 'start') {
        options.onStart();
        return;
      }
      if (kind === 'recall') {
        const index = Number(action.dataset.soldier);
        if (!Number.isInteger(index)) return;
        if (selected === index) selected = null;
        options.onUnplace(index);
        return;
      }
    }
    const soldierButton = target.closest<HTMLElement>('[data-deploy-soldier]');
    if (!soldierButton || !root.contains(soldierButton)) return;
    const index = Number(soldierButton.dataset.deploySoldier);
    if (Number.isInteger(index)) selectSoldier(index);
  });

  root.addEventListener('dragstart', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const soldierButton = target.closest<HTMLElement>('[data-deploy-soldier]');
    if (!soldierButton || !root.contains(soldierButton)) return;
    const index = Number(soldierButton.dataset.deploySoldier);
    if (!Number.isInteger(index) || !state?.roster.soldiers[index]) return;
    htmlDragSoldier = index;
    root.classList.add('is-dragging-soldier');
    setHoverTile(null);
    const dragEvent = event as DragEvent;
    if (dragEvent.dataTransfer) {
      dragEvent.dataTransfer.effectAllowed = 'move';
      dragEvent.dataTransfer.setData('text/plain', soldierDisplayName(state.roster.soldiers[index]!, index, state.player));
    }
  });

  root.addEventListener('dragend', () => {
    if (htmlDragSoldier !== null) endHtmlDrag();
  });

  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || selected === null) return;
    event.preventDefault();
    selectSoldier(null);
  });

  boardMount.addEventListener('dragover', (event) => {
    if (htmlDragSoldier === null) return;
    const tile = tileFromTarget(event.target);
    if (tile === null || !zoneTiles().includes(tile)) {
      setHoverTile(null);
      return;
    }
    event.preventDefault();
    const dragEvent = event as DragEvent;
    if (dragEvent.dataTransfer) dragEvent.dataTransfer.dropEffect = 'move';
    setHoverTile(tile);
  });

  boardMount.addEventListener('dragleave', (event) => {
    const related = (event as DragEvent).relatedTarget;
    if (!(related instanceof Node) || !boardMount.contains(related)) clearHover();
  });

  boardMount.addEventListener('drop', (event) => {
    if (htmlDragSoldier === null) return;
    const tile = tileFromTarget(event.target);
    if (tile === null || !zoneTiles().includes(tile)) {
      endHtmlDrag();
      return;
    }
    event.preventDefault();
    const index = htmlDragSoldier;
    endHtmlDrag();
    if (selected !== null) {
      selected = null;
      applySelection();
    }
    options.onPlace(index, tile);
  });

  return {
    element: root,
    render,
    focus: () => {
      const first = root.querySelector<HTMLElement>('[data-deploy-soldier]');
      if (first) first.focus({ preventScroll: true });
      else root.focus({ preventScroll: true });
    },
    reset: () => {
      selected = null;
      boardDrag = null;
      clearHover();
      endHtmlDrag();
    },
  };
}
