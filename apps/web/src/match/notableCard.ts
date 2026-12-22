import { escapeHtml } from './html';
import type { LogEntry } from './session';
import './match.css';

export interface NotableCardOptions {
  readonly onContinue: () => void;
}

export interface NotableCard {
  readonly element: HTMLElement;
  show(entries: readonly LogEntry[]): void;
  hide(): void;
  destroy(): void;
}

/** Pause card batching every notable event from one action. */
export function createNotableCard(options: NotableCardOptions): NotableCard {
  const root = document.createElement('div');
  root.className = 'modal-scrim notable-scrim';
  root.hidden = true;

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button[data-action="ack-notable"]')) {
      options.onContinue();
    }
  });

  return {
    element: root,
    show: (entries) => {
      if (entries.length === 0) {
        root.hidden = true;
        return;
      }
      const items = entries
        .map(
          (entry) =>
            `<li class="notable-item" data-event-type="${escapeHtml(entry.type)}">${escapeHtml(entry.text)}</li>`,
        )
        .join('');
      root.innerHTML = `<article class="modal-card notable-card" role="dialog" aria-modal="true" aria-label="Notable events">
        <p class="modal-kicker">Round ${entries[0]!.round} · Notable events</p>
        <h2 class="modal-title">Something happened</h2>
        <ul class="notable-list">${items}</ul>
        <button type="button" class="choice-btn notable-continue" data-action="ack-notable">Continue</button>
      </article>`;
      root.hidden = false;
      root.querySelector<HTMLButtonElement>('.notable-continue')?.focus();
    },
    hide: () => {
      root.hidden = true;
      root.replaceChildren();
    },
    destroy: () => {
      root.remove();
    },
  };
}
