import type { GameStatus, StatusTone } from './gameStatus';
import './gameStateRibbon.css';

export interface GameStateRibbon {
  readonly element: HTMLElement;
  render(status: GameStatus): void;
  hide(): void;
  destroy(): void;
}

const SVG_OPEN =
  '<svg class="game-status-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';

const TONE_ICONS: Readonly<Record<StatusTone, string>> = {
  act: `${SVG_OPEN}<path d="M12 2.4 14.3 9.7 21.6 12 14.3 14.3 12 21.6 9.7 14.3 2.4 12 9.7 9.7Z" fill="currentColor" stroke="none"/></svg>`,
  wait: `${SVG_OPEN}<path d="M6 3h12M6 21h12M7.2 3v3c0 2.5 4.8 4.5 4.8 6s-4.8 3.5-4.8 6v3M16.8 3v3c0 2.5-4.8 4.5-4.8 6s4.8 3.5 4.8 6v3"/></svg>`,
  watch: `${SVG_OPEN}<circle cx="12" cy="12" r="8.5"/><path d="M10.2 8.4 15.8 12l-5.6 3.6Z" fill="currentColor" stroke="none"/></svg>`,
  paused: `${SVG_OPEN}<rect x="6" y="4.5" width="4.2" height="15" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" fill="currentColor" stroke="none"/></svg>`,
  over: `${SVG_OPEN}<path d="M6 21V3.8M6 4.5h11.2l-2.4 4 2.4 4H6"/></svg>`,
};

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Persistent game-state ribbon: phase, whose move it is and what is expected.
 * It sits above the board for the whole battle and never covers board content.
 * Text is written with textContent because soldier names are player-authored.
 */
export function createGameStateRibbon(): GameStateRibbon {
  const root = document.createElement('section');
  root.className = 'game-status';
  root.setAttribute('aria-label', 'Current game state');
  root.hidden = true;

  const icon = document.createElement('span');
  icon.className = 'game-status-icon';
  icon.dataset.role = 'icon';
  icon.setAttribute('aria-hidden', 'true');

  const copy = document.createElement('div');
  copy.className = 'game-status-copy';

  const kicker = document.createElement('p');
  kicker.className = 'game-status-kicker';
  kicker.dataset.role = 'kicker';

  const headline = document.createElement('p');
  headline.className = 'game-status-headline';
  headline.dataset.role = 'headline';

  const detail = document.createElement('p');
  detail.className = 'game-status-detail';
  detail.dataset.role = 'detail';

  copy.append(kicker, headline, detail);

  const badge = document.createElement('span');
  badge.className = 'game-status-badge';
  badge.dataset.role = 'badge';

  // Spoken state changes only; visible progress (e.g. order counts) stays quiet.
  const live = document.createElement('p');
  live.className = 'game-status-live';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');

  root.append(icon, copy, badge, live);

  let tone: StatusTone | null = null;
  let lastKey: string | null = null;

  const render = (status: GameStatus): void => {
    root.hidden = false;
    if (tone !== status.tone) {
      tone = status.tone;
      root.dataset.tone = status.tone;
      icon.innerHTML = TONE_ICONS[status.tone];
    }
    root.dataset.kind = status.kind;
    setText(kicker, status.kicker);
    setText(headline, status.headline);
    setText(detail, status.detail);
    setText(badge, status.badge);
    if (lastKey !== status.key) {
      lastKey = status.key;
      live.textContent = status.announcement;
    }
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
