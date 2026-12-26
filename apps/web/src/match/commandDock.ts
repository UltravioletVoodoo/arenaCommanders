import { buttonClass } from '../ui/button';
import type { PlanValidation } from './planning';
import './commandDock.css';

export interface CommandDockOptions {
  onLock: () => void;
}

export interface CommandDock {
  readonly element: HTMLElement;
  render(validation: PlanValidation): void;
  hide(): void;
  destroy(): void;
}

function issueCount(validation: PlanValidation): number {
  let count = 0;
  for (const errors of Object.values(validation.errors)) {
    if (errors[0] !== null) count += 1;
    if (errors[1] !== null) count += 1;
  }
  return count;
}

/** Persistent planning action: the single Lock Orders control plus readiness. */
export function createCommandDock(options: CommandDockOptions): CommandDock {
  const root = document.createElement('section');
  root.className = 'command-dock';
  root.setAttribute('aria-label', 'Order readiness');
  root.hidden = true;

  let valid = false;

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-action="lock"]');
    if (!button || button.disabled || !valid) return;
    options.onLock();
  });

  const render = (validation: PlanValidation): void => {
    valid = validation.valid;
    const issues = issueCount(validation);
    const status = valid
      ? 'Orders ready'
      : `${issues} ${issues === 1 ? 'issue' : 'issues'} to resolve`;
    root.hidden = false;
    root.classList.toggle('is-ready', valid);
    root.innerHTML = `
      <p class="command-dock-status" data-role="readiness" aria-live="polite">${status}</p>
      <button type="button" class="${buttonClass({ variant: 'primary' })} command-dock-lock" data-action="lock"${valid ? '' : ' disabled'}>Lock Orders</button>`;
  };

  return {
    element: root,
    render,
    hide: () => {
      valid = false;
      root.hidden = true;
      root.replaceChildren();
    },
    destroy: () => {
      root.remove();
    },
  };
}
