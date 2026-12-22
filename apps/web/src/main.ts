import './styles/app.css';
import type { PlayerId, TileId } from '@arena/engine';
import { createBoardView } from './board/board';
import type { BoardOrientation } from './board/geometry';
import { createHoverCallout } from './inspector/hoverCallout';
import { createInspectorPanel } from './inspector/inspector';
import { createDemoRoster, createDemoState, DEFAULT_SELECTED_TILE } from './tokens/demoRoster';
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
          <p>The arena board</p>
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
          title="In hotseat the board rotates to the player whose turn it is. Preview either side here."
        >
          <span class="view-label" aria-hidden="true">View</span>
          <button type="button" class="view-btn" data-orientation="p1-bottom" aria-pressed="true">Player 1</button>
          <button type="button" class="view-btn" data-orientation="p2-bottom" aria-pressed="false">Player 2</button>
        </div>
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
      <div class="stage">
        <div class="board-mount" id="board-mount"></div>
      </div>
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

const mount = app.querySelector<HTMLDivElement>('#board-mount')!;
const workspace = app.querySelector<HTMLElement>('.workspace')!;
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const legendSideP1 = app.querySelector<HTMLSpanElement>('#legend-side-p1')!;
const legendSideP2 = app.querySelector<HTMLSpanElement>('#legend-side-p2')!;
const toggleButton = app.querySelector<HTMLButtonElement>('#inspector-toggle')!;
const viewButtons = [...app.querySelectorAll<HTMLButtonElement>('.view-btn[data-orientation]')];
const tokenButtons = [...app.querySelectorAll<HTMLButtonElement>('.token-btn')];

const state = createDemoState();
const tokens = createDemoRoster(state);
const tokenByTile = new Map<TileId, TokenSoldier>(tokens.map((token) => [token.tile, token]));
const soldierById = new Map(state.soldiers.map((soldier) => [soldier.id, soldier]));
const defaultToken = tokenByTile.get(DEFAULT_SELECTED_TILE);

/** In the preview the viewpoint switch doubles as the viewer (hotseat seat). */
function viewerFor(orientation: BoardOrientation): PlayerId {
  return orientation === 'p1-bottom' ? 0 : 1;
}

const board = createBoardView(mount, {
  orientation: 'p1-bottom',
  tokens,
  tokenVariant: 'medallion',
  onSelect: handleBoardSelect,
  onHover: handleBoardHover,
  onContextSelect: handleBoardInspect,
});

const callout = createHoverCallout({
  anchorForTile: (tile) => board.getTileClientRect(tile),
});

// The inspector starts closed; it opens from the toolbar toggle or by
// right-clicking a soldier on the board.
const inspector = createInspectorPanel(workspace, {
  state,
  viewer: viewerFor(board.getOrientation()),
  selectedId: defaultToken?.id ?? null,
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

board.setSelectedTile(DEFAULT_SELECTED_TILE);
toggleButton.setAttribute('aria-pressed', String(inspector.isOpen()));

function soldierAt(tile: TileId | null): { token: TokenSoldier; soldier: (typeof state.soldiers)[number] } | null {
  if (tile === null) return null;
  const token = tokenByTile.get(tile);
  if (!token) return null;
  const soldier = soldierById.get(token.id);
  if (!soldier) return null;
  return { token, soldier };
}

/** Board selection drives the inspector's contents, but never opens it. */
function handleBoardSelect(tile: TileId | null): void {
  const active = soldierAt(tile);
  inspector.setSelectedId(active?.soldier.id ?? null);
  renderStatus();
  refreshHoverCallout();
}

/** Right-clicking a soldier selects it and opens the inspector. */
function handleBoardInspect(tile: TileId): void {
  const active = soldierAt(tile);
  if (!active) return;
  board.setSelectedTile(tile);
  inspector.setSelectedId(active.soldier.id);
  inspector.setOpen(true);
  renderStatus();
  refreshHoverCallout();
}

function handleBoardHover(tile: TileId | null): void {
  renderStatus();
  refreshHoverCallout();
}

/**
 * Show the compact hover peek for the hovered soldier, unless the full
 * inspector is already open on that same soldier.
 */
function refreshHoverCallout(): void {
  const hovered = soldierAt(board.getHoveredTile());
  if (!hovered) {
    callout.hide();
    return;
  }
  if (inspector.isOpen() && inspector.getSelectedId() === hovered.soldier.id) {
    callout.hide();
    return;
  }
  callout.request(hovered.token.tile, state, hovered.soldier);
}

function describeZone(tile: TileId): string {
  const zone = board.geometry.byTile.get(tile)?.zone ?? null;
  return zone === null ? 'Open ground' : `Player ${zone + 1} deployment`;
}

function renderStatus(): void {
  const hovered = board.getHoveredTile();
  const selected = board.getSelectedTile();
  const active = hovered ?? selected;
  if (active === null) {
    statusText.textContent = 'Hover a tile for its number · Click a soldier to inspect';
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
  statusText.textContent = parts.join(' · ');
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
    inspector.setViewer(viewerFor(orientation));
    renderView();
    renderStatus();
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

renderView();
renderStatus();
