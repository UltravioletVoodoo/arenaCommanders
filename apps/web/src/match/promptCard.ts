import type { Decision, GameState, Prompt } from '@arena/engine';
import { buttonClass } from '../ui/button';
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

/** Compact decision bar docked to the bottom of the board, without a backdrop. */
export function createPromptCard(options: PromptCardOptions): PromptCard {
  const root = document.createElement('div');
  root.className = 'prompt-dock';
  root.hidden = true;

  let choices: readonly PromptChoice[] = [];

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-choice-index]');
    if (!button) return;
    const index = Number(button.dataset.choiceIndex);
    const choice = choices[index];
    if (!choice) return;
    if (choice.amountMax !== undefined && choice.decision.kind === 'give') {
      const input = root.querySelector<HTMLInputElement>(
        `input[data-amount-index="${index}"]`,
      );
      const amount = Number(input?.value);
      if (!Number.isInteger(amount) || amount < 1 || amount > choice.amountMax) {
        input?.focus();
        input?.reportValidity();
        return;
      }
      options.onChoose({ ...choice.decision, amount });
      return;
    }
    options.onChoose(choice.decision);
  });

  const hide = (): void => {
    root.hidden = true;
    choices = [];
    root.replaceChildren();
  };

  return {
    element: root,
    show: (state, prompt) => {
      // Activation and spatial prompts are answered directly on the board.
      const dockKinds: readonly Prompt['kind'][] = ['chooseOrder', 'stopBleeding', 'severedArm'];
      if (!dockKinds.includes(prompt.kind)) {
        hide();
        return;
      }
      const presentation = presentPrompt(state, prompt);
      if (presentation.choices.length === 0) {
        hide();
        return;
      }
      choices = presentation.choices;
      const buttons = presentation.choices
        .map((choice, index) => {
          const label = escapeHtml(choice.label);
          const buttonClassNames = buttonClass({ size: 'small' });
          if (choice.amountMax !== undefined) {
            return `<div class="choice-quantity-row">
              <input type="number" class="choice-amount-input" data-amount-index="${index}" min="1" max="${choice.amountMax}" value="${choice.amountMax}" step="1" inputmode="numeric" aria-label="Amount (1 to ${choice.amountMax})" />
              <button type="button" class="${buttonClassNames} choice-btn" data-choice-index="${index}">${label}</button>
            </div>`;
          }
          return `<button type="button" class="${buttonClassNames} choice-btn" data-choice-index="${index}">${label}</button>`;
        })
        .join('');
      root.innerHTML = `<section class="prompt-card" role="region" aria-label="${escapeHtml(presentation.title)}">
        <header class="prompt-card-head">
          <p class="modal-kicker">Decision</p>
          <h2 class="modal-title">${escapeHtml(presentation.title)}</h2>
          <p class="modal-detail">${escapeHtml(presentation.detail)}</p>
        </header>
        <div class="choice-list">${buttons}</div>
      </section>`;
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
