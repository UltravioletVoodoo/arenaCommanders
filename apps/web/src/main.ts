import './styles/app.css';
import { createBoardView } from './board/board';
import type { BoardOrientation } from './board/geometry';
import type { TileId } from '@arena/engine';
import { createDemoRoster, DEFAULT_SELECTED_TILE } from './tokens/demoRoster';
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
      </div>
    </header>

    <main class="stage">
      <div class="board-mount" id="board-mount"></div>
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
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const legendSideP1 = app.querySelector<HTMLSpanElement>('#legend-side-p1')!;
const legendSideP2 = app.querySelector<HTMLSpanElement>('#legend-side-p2')!;
const viewButtons = [...app.querySelectorAll<HTMLButtonElement>('.view-btn[data-orientation]')];
const tokenButtons = [...app.querySelectorAll<HTMLButtonElement>('.token-btn')];

const tokens = createDemoRoster();
const tokenByTile = new Map<TileId, TokenSoldier>(tokens.map((token) => [token.tile, token]));

const board = createBoardView(mount, {
  orientation: 'p1-bottom',
  tokens,
  tokenVariant: 'medallion',
  onSelect: renderStatus,
  onHover: renderStatus,
});
board.setSelectedTile(DEFAULT_SELECTED_TILE);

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
    renderStatus();
  });
}

renderView();
renderStatus();
