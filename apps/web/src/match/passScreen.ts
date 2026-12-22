import type { MatchPass } from './session';
import { escapeHtml } from './html';
import './match.css';

export interface PassScreenOptions {
  readonly onConfirm: () => void;
}

export interface PassScreen {
  readonly element: HTMLElement;
  show(pass: MatchPass): void;
  hide(): void;
  destroy(): void;
}

/** Full-screen handover curtain shown whenever the device must change hands. */
export function createPassScreen(options: PassScreenOptions): PassScreen {
  const root = document.createElement('div');
  root.className = 'pass-screen';
  root.hidden = true;

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button[data-action="confirm-pass"]')) {
      options.onConfirm();
    }
  });

  return {
    element: root,
    show: (pass) => {
      root.className = `pass-screen pass-screen--p${pass.to + 1}`;
      root.innerHTML = `<div class="pass-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(pass.title)}">
        <p class="pass-kicker">Round ${pass.round} · Hotseat handover</p>
        <h2 class="pass-title">${escapeHtml(pass.title)}</h2>
        <p class="pass-detail">${escapeHtml(pass.detail)}</p>
        <p class="pass-from">Player ${pass.from + 1} → Player ${pass.to + 1}</p>
        <button type="button" class="pass-btn seat-p${pass.to + 1}" data-action="confirm-pass">I am Player ${pass.to + 1} — Continue</button>
      </div>`;
      root.hidden = false;
      root.querySelector<HTMLButtonElement>('.pass-btn')?.focus();
    },
    hide: () => {
      root.hidden = true;
    },
    destroy: () => {
      root.remove();
    },
  };
}
