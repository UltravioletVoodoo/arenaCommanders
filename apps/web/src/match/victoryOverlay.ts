import type { GameState, PlayerId } from '@arena/engine';
import { buttonClass } from '../ui/button';
import './match.css';

export interface VictoryOverlayOptions {
  readonly onMainMenu: () => void;
  readonly onRematch?: () => void;
}

export interface VictoryDisplayOptions {
  readonly winner?: PlayerId | 'draw' | null;
  readonly localSeat?: PlayerId;
  readonly rematch?: boolean;
}

export interface VictoryOverlay {
  readonly element: HTMLElement;
  show(state: GameState, options?: VictoryDisplayOptions): void;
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
    } else if (target.closest('button[data-action="rematch"]')) {
      options.onRematch?.();
    }
  });

  return {
    element: root,
    show: (state, display = {}) => {
      const winner = display.winner !== undefined ? display.winner : state.winner;
      const title =
        winner === 'draw'
          ? 'Both armies are destroyed — Draw'
          : winner === null
            ? 'Battle concluded'
            : display.localSeat !== undefined
              ? winner === display.localSeat
                ? 'You win'
                : 'Opponent wins'
              : `Player ${winner + 1} wins`;
      const tone = winner === null || winner === 'draw' ? 'draw' : `seat-p${winner + 1}`;
      const defeated =
        winner === 'draw'
          ? 'No soldier remains standing on either side.'
          : display.localSeat !== undefined
            ? winner === display.localSeat
              ? 'The arena falls silent. Your commanders hold the field.'
              : 'Your army is broken. The field belongs to your opponent.'
            : 'The arena falls silent. The victors hold the field.';
      root.innerHTML = `<article class="victory-card ${tone}" role="dialog" aria-modal="true" aria-label="${title}">
        <p class="victory-kicker">Round ${state.round} · Battle concluded</p>
        <h2 class="victory-title">${title}</h2>
        <p class="victory-detail">${defeated}</p>
        <button type="button" class="${buttonClass()} victory-btn" data-action="main-menu">Main menu</button>
        ${display.rematch ? `<button type="button" class="${buttonClass({ variant: 'primary' })} victory-btn" data-action="rematch">Rematch</button>` : ''}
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
