import type { GameState, SoldierState, TileId } from '@arena/engine';
import { buildTileHoverSummary } from './viewModel';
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
  request(tile: TileId, state: GameState, soldier: SoldierState | null): void;
  hide(): void;
  destroy(): void;
}

/**
 * Compact hover peek for a tile: an optional soldier's name, condition labels
 * and held item names, plus any loose equipment or ammunition on the tile.
 * Full soldier detail lives in the inspector. The callout never captures the
 * pointer and is clamped to the viewport, flipping below the tile when there
 * is no room above.
 */
export function createHoverCallout(options: HoverCalloutOptions): HoverCallout {
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const el = document.createElement('div');
  el.className = 'hover-callout';
  el.setAttribute('role', 'tooltip');
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);

  let timer: number | null = null;
  let pending: { tile: TileId; state: GameState; soldier: SoldierState | null } | null = null;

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

  const render = (
    tile: TileId,
    state: GameState,
    soldier: SoldierState | null,
  ): boolean => {
    const summary = buildTileHoverSummary(state, tile, soldier);
    if (summary.soldier === null && summary.items.length === 0) {
      el.innerHTML = '';
      return false;
    }
    const ground =
      summary.items.length > 0
        ? `<p class="callout-held callout-ground"><span class="callout-held-label">On tile</span><span>${escapeHtml(summary.items.join(', '))}</span></p>`
        : '';
    if (summary.soldier === null) {
      el.innerHTML = `<p class="callout-held callout-ground callout-ground--only"><span class="callout-held-label">Loose equipment</span><span>${escapeHtml(summary.items.join(', '))}</span></p>`;
      return true;
    }
    const soldierSummary = summary.soldier;
    const conditions =
      soldierSummary.conditions.length > 0
        ? soldierSummary.conditions
            .map((label) => `<span class="callout-cond">${escapeHtml(label)}</span>`)
            .join('')
        : `<span class="callout-cond is-clear">No active conditions</span>`;
    el.innerHTML = `<div class="callout-head">
        <span class="callout-letter owner-p${soldierSummary.owner + 1}" aria-hidden="true">${escapeHtml(soldierSummary.letter)}</span>
        <div class="callout-id">
          <span class="callout-name">${escapeHtml(soldierSummary.name)}</span>
          <span class="callout-sub">${escapeHtml(soldierSummary.ownerLabel)}</span>
        </div>
      </div>
      <div class="callout-conditions">${conditions}</div>
      <p class="callout-held"><span class="callout-held-label">Held</span><span>${escapeHtml(soldierSummary.held)}</span></p>
      ${ground}`;
    return true;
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
        if (!render(current.tile, current.state, current.soldier)) return;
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
