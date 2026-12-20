import type { GameState, SoldierState, TileId } from '@arena/engine';
import { buildHoverSummary } from './viewModel';
import './hoverCallout.css';

const DEFAULT_DELAY_MS = 280;

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

export interface HoverCalloutOptions {
  /** Client-space box of the tile, used to anchor the callout above it. */
  readonly anchorForTile: (tile: TileId) => DOMRect | null;
  /** Hover-intent delay before showing. Default 280 ms. */
  readonly delayMs?: number;
}

export interface HoverCallout {
  /** Show after hover intent; a new request replaces any pending or visible one. */
  request(tile: TileId, state: GameState, soldier: SoldierState): void;
  hide(): void;
  destroy(): void;
}

/**
 * Compact hover peek: name, condition labels and held item names only.
 * Full detail lives in the inspector. The callout never captures the pointer
 * and is clamped to the viewport, flipping below the tile when there is no
 * room above.
 */
export function createHoverCallout(options: HoverCalloutOptions): HoverCallout {
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const el = document.createElement('div');
  el.className = 'hover-callout';
  el.setAttribute('role', 'tooltip');
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);

  let timer: number | null = null;
  let pending: { tile: TileId; state: GameState; soldier: SoldierState } | null = null;

  const clearTimer = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const hide = (): void => {
    clearTimer();
    pending = null;
    el.classList.remove('is-visible');
  };

  const render = (state: GameState, soldier: SoldierState): void => {
    const summary = buildHoverSummary(state, soldier);
    const conditions =
      summary.conditions.length > 0
        ? summary.conditions
            .map((label) => `<span class="callout-cond">${escapeHtml(label)}</span>`)
            .join('')
        : `<span class="callout-cond is-clear">No active conditions</span>`;
    el.innerHTML = `<div class="callout-head">
        <span class="callout-letter owner-p${summary.owner + 1}" aria-hidden="true">${escapeHtml(summary.letter)}</span>
        <div class="callout-id">
          <span class="callout-name">${escapeHtml(summary.name)}</span>
          <span class="callout-sub">${escapeHtml(summary.ownerLabel)}</span>
        </div>
      </div>
      <div class="callout-conditions">${conditions}</div>
      <p class="callout-held"><span class="callout-held-label">Held</span><span>${escapeHtml(summary.held)}</span></p>`;
  };

  const position = (tile: TileId): boolean => {
    const rect = options.anchorForTile(tile);
    if (!rect) return false;
    const margin = 8;
    const gap = 10;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    let x = rect.left + rect.width / 2 - width / 2;
    let y = rect.top - gap - height;
    if (y < margin) y = rect.bottom + gap;
    x = Math.max(margin, Math.min(x, window.innerWidth - width - margin));
    y = Math.max(margin, Math.min(y, window.innerHeight - height - margin));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    return true;
  };

  const onResize = (): void => hide();
  window.addEventListener('resize', onResize);

  return {
    request: (tile, state, soldier) => {
      hide();
      pending = { tile, state, soldier };
      timer = window.setTimeout(() => {
        timer = null;
        const current = pending;
        pending = null;
        if (!current) return;
        render(current.state, current.soldier);
        if (!position(current.tile)) return;
        el.classList.add('is-visible');
      }, delayMs);
    },
    hide,
    destroy: () => {
      hide();
      window.removeEventListener('resize', onResize);
      el.remove();
    },
  };
}
