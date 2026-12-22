import type { Decision, GameState, Prompt } from '@arena/engine';
import { escapeHtml } from './html';
import { presentPrompt, type PromptChoice } from './prompts';
import './match.css';

export interface PromptCardOptions {
  readonly onChoose: (decision: Decision) => void;
}

export interface PromptCard {
  readonly element: HTMLElement;
  show(state: GameState, prompt: Prompt): void;
  hide(): void;
  destroy(): void;
}

/** Generic modal card for every engine prompt kind. */
export function createPromptCard(options: PromptCardOptions): PromptCard {
  const root = document.createElement('div');
  root.className = 'modal-scrim prompt-scrim';
  root.hidden = true;

  let choices: readonly PromptChoice[] = [];

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-choice-index]');
    if (!button) return;
    const index = Number(button.dataset.choiceIndex);
    const choice = choices[index];
    if (choice) options.onChoose(choice.decision);
  });

  const hide = (): void => {
    root.hidden = true;
    choices = [];
    root.replaceChildren();
  };

  return {
    element: root,
    show: (state, prompt) => {
      // Activation is chosen directly on the board by clicking a soldier and
      // Attack targets are chosen by right-clicking a highlighted enemy, so
      // neither may cover the board with a modal decision card.
      if (prompt.kind === 'activation' || prompt.kind === 'attack') {
        hide();
        return;
      }
      const presentation = presentPrompt(state, prompt);
      choices = presentation.choices;
      const buttons = presentation.choices
        .map(
          (choice, index) =>
            `<button type="button" class="choice-btn" data-choice-index="${index}">${escapeHtml(choice.label)}</button>`,
        )
        .join('');
      root.innerHTML = `<article class="modal-card prompt-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(presentation.title)}">
        <p class="modal-kicker">Decision</p>
        <h2 class="modal-title">${escapeHtml(presentation.title)}</h2>
        <p class="modal-detail">${escapeHtml(presentation.detail)}</p>
        <div class="choice-list">${buttons}</div>
      </article>`;
      root.hidden = false;
      const first = root.querySelector<HTMLButtonElement>('.choice-btn');
      first?.focus();
    },
    hide,
    destroy: () => {
      root.remove();
    },
  };
}
