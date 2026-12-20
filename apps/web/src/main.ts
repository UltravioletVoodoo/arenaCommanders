import './styles/app.css';
import { createBoardView } from './board/board';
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
      <label class="switch" title="Tile numbers are hidden from players by default (D1)">
        <input type="checkbox" id="toggle-numbers" />
        <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
        <span class="switch-text">Tile numbers</span>
      </label>
    </header>

    <main class="stage">
      <div class="board-mount" id="board-mount"></div>
    </main>

    <footer class="statusbar">
      <div class="legend" aria-label="Deployment zones">
        <span class="legend-item legend-p1"><i></i>Player 1<span class="legend-side">near side</span></span>
        <span class="legend-item legend-p2"><i></i>Player 2<span class="legend-side">far side</span></span>
      </div>
      <p class="status-text" id="status-text" aria-live="polite"></p>
    </footer>
  </div>
`;

const mount = app.querySelector<HTMLDivElement>('#board-mount')!;
const statusText = app.querySelector<HTMLParagraphElement>('#status-text')!;
const numbersToggle = app.querySelector<HTMLInputElement>('#toggle-numbers')!;

const board = createBoardView(mount, {
  orientation: 'p1-bottom',
  showTileNumbers: false,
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
    statusText.textContent = 'Click a tile to select';
    return;
  }
  const parts: string[] = [];
  if (hovered === null && selected === active) parts.push('Selected');
  if (board.isShowingTileNumbers()) parts.push(`Tile ${active}`);
  parts.push(describeZone(active));
  statusText.textContent = parts.join(' · ');
}

numbersToggle.addEventListener('change', () => {
  board.setShowTileNumbers(numbersToggle.checked);
  renderStatus();
});

renderStatus();
