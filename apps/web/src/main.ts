import './styles/app.css';
import { createBoardView } from './board/board';
import type { BoardOrientation } from './board/geometry';
import type { TileId } from '@arena/engine';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('#app mount point is missing');
}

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
const viewButtons = [
  ...app.querySelectorAll<HTMLButtonElement>('.view-btn'),
];

const board = createBoardView(mount, {
  orientation: 'p1-bottom',
  onSelect: renderStatus,
  onHover: renderStatus,
});

function describeZone(tile: TileId): string {
  const zone = board.geometry.byTile.get(tile)?.zone ?? null;
  return zone === null ? 'Open ground' : `Player ${zone + 1} deployment`;
}

function renderStatus(): void {
  const hovered = board.getHoveredTile();
  const selected = board.getSelectedTile();
  const active = hovered ?? selected;
  if (active === null) {
    statusText.textContent = 'Hover a tile for its number · Click to select';
    return;
  }
  const parts: string[] = [];
  if (hovered === null && selected === active) parts.push('Selected');
  parts.push(describeZone(active));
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

renderView();
renderStatus();
