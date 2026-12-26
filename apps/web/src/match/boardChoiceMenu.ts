import type { Decision } from '@arena/engine';
import { buttonClass } from '../ui/button';
import { escapeHtml } from './html';
import type { PromptChoice, PromptPresentation } from './prompts';
import './boardChoiceMenu.css';

export interface BoardChoiceMenuOptions {
  readonly onChoose: (decision: Decision) => void;
}

export interface BoardChoiceMenu {
  readonly element: HTMLElement;
  /** Show the menu anchored above a board token or tile. */
  show(anchor: DOMRect | null, presentation: PromptPresentation): void;
  hide(): void;
  destroy(): void;
}

/**
 * Compact option list anchored to a board token/tile. Used when a board
 * target still has more than one meaningful option (weapon mode, grapple
 * mode, loot item, give item/amount) so the modal decision dock stays free
 * for the three non-spatial prompts.
 */
export function createBoardChoiceMenu(
  mount: HTMLElement,
  options: BoardChoiceMenuOptions,
): BoardChoiceMenu {
  const root = document.createElement('div');
  root.className = 'board-choice-layer';
  root.hidden = true;
  mount.append(root);

  let choices: readonly PromptChoice[] = [];

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-choice-close]')) {
      hide();
      return;
    }
    const button = target.closest<HTMLButtonElement>('button[data-choice-index]');
    if (!button) return;
    const index = Number(button.dataset.choiceIndex);
    const choice = choices[index];
    if (!choice) return;
    if (choice.amountMax !== undefined && choice.decision.kind === 'give') {
      const input = root.querySelector<HTMLInputElement>(
        `input[data-choice-amount-index="${index}"]`,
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

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !root.hidden) {
      event.preventDefault();
      hide();
    }
  };
  document.addEventListener('keydown', onDocumentKeyDown);

  function hide(): void {
    root.hidden = true;
    choices = [];
    root.replaceChildren();
  }

  return {
    element: root,
    show: (anchor, presentation) => {
      if (presentation.choices.length === 0) {
        hide();
        return;
      }
      choices = presentation.choices;
      const buttons = presentation.choices
        .map((choice, index) => {
          const label = escapeHtml(choice.label);
          const className = buttonClass({ size: 'small' });
          if (choice.amountMax !== undefined) {
            return `<div class="board-choice-quantity-row">
              <input type="number" class="board-choice-amount" data-choice-amount-index="${index}" min="1" max="${choice.amountMax}" value="${choice.amountMax}" step="1" inputmode="numeric" aria-label="Amount (1 to ${choice.amountMax})" />
              <button type="button" class="${className} board-choice-btn" data-choice-index="${index}">${label}</button>
            </div>`;
          }
          return `<button type="button" class="${className} board-choice-btn" data-choice-index="${index}">${label}</button>`;
        })
        .join('');
      root.innerHTML = `<section class="board-choice-menu" role="dialog" aria-label="${escapeHtml(presentation.title)}">
        <header class="board-choice-head">
          <div>
            <p class="board-choice-kicker">Choice</p>
            <h2 class="board-choice-title">${escapeHtml(presentation.title)}</h2>
          </div>
          <button type="button" class="board-choice-close" data-choice-close aria-label="Close choices">×</button>
        </header>
        <p class="board-choice-detail">${escapeHtml(presentation.detail)}</p>
        <div class="board-choice-list">${buttons}</div>
      </section>`;
      root.hidden = false;
      const menu = root.querySelector<HTMLElement>('.board-choice-menu')!;
      const mountRect = mount.getBoundingClientRect();
      const width = mountRect.width || mount.clientWidth || 640;
      const height = mountRect.height || mount.clientHeight || 480;
      const anchorX = anchor
        ? anchor.left + anchor.width / 2 - mountRect.left
        : width / 2;
      const anchorY = anchor ? anchor.top - mountRect.top : height / 2;
      const halfMenu = 150;
      const x = Math.min(Math.max(anchorX, halfMenu), Math.max(halfMenu, width - halfMenu));
      const y = Math.min(Math.max(anchorY, 180), Math.max(180, height - 12));
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      root.querySelector<HTMLButtonElement>('.board-choice-btn')?.focus();
    },
    hide,
    destroy: () => {
      document.removeEventListener('keydown', onDocumentKeyDown);
      root.remove();
    },
  };
}
