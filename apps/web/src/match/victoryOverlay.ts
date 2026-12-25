import type { GameState } from '@arena/engine';
import './match.css';

export interface VictoryOverlayOptions {
  readonly onMainMenu: () => void;
}

export interface VictoryOverlay {
  readonly element: HTMLElement;
  show(state: GameState): void;
  hide(): void;
  destroy(): void;
}

/** Final result overlay: a winner or a mutual-destruction draw (D18). */
export function createVictoryOverlay(options: VictoryOverlayOptions): VictoryOverlay {
  const root = document.createElement('div');
  root.className = 'victory-screen';
  root.hidden = true;

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button[data-action="main-menu"]')) {
      options.onMainMenu();
    }
  });

  return {
    element: root,
    show: (state) => {
      const winner = state.winner;
      const title =
        winner === 'draw'
          ? 'Both armies are destroyed — Draw'
          : winner === null
            ? 'Battle concluded'
            : `Player ${winner + 1} wins`;
      const tone = winner === null || winner === 'draw' ? 'draw' : `seat-p${winner + 1}`;
      root.innerHTML = `<article class="victory-card ${tone}" role="dialog" aria-modal="true" aria-label="${title}">
        <p class="victory-kicker">Round ${state.round} · Battle concluded</p>
        <h2 class="victory-title">${title}</h2>
        <p class="victory-detail">${
          winner === 'draw'
            ? 'No soldier remains standing on either side.'
            : 'The arena falls silent. The victors hold the field.'
        }</p>
        <button type="button" class="victory-btn" data-action="main-menu">Main menu</button>
      </article>`;
      root.hidden = false;
    },
    hide: () => {
      root.hidden = true;
    },
    destroy: () => {
      root.remove();
    },
  };
}
