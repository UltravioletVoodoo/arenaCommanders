import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommandDock } from '../src/match/commandDock';
import type { PlanValidation } from '../src/match/planning';

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('command dock', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('disables Lock Orders with an issue count until the plan is valid', () => {
    const onLock = vi.fn();
    const dock = createCommandDock({ onLock });
    document.body.append(dock.element);
    expect(dock.element.hidden).toBe(true);

    const invalid: PlanValidation = {
      valid: false,
      errors: {
        a: ['Choose an order.', null],
        b: ['Choose an order.', 'Switch Equipment must stow or draw at least one item'],
      },
    };
    dock.render(invalid);
    expect(dock.element.hidden).toBe(false);
    const status = dock.element.querySelector<HTMLElement>('[data-role="readiness"]')!;
    const lock = dock.element.querySelector<HTMLButtonElement>('[data-action="lock"]')!;
    expect(status.textContent).toBe('3 issues to resolve');
    expect(lock.textContent).toBe('Lock Orders');
    expect(lock.disabled).toBe(true);
    click(lock);
    expect(onLock).not.toHaveBeenCalled();

    dock.render({
      valid: false,
      errors: { a: ['Choose an order.', null] },
    });
    expect(dock.element.querySelector<HTMLElement>('[data-role="readiness"]')?.textContent).toBe(
      '1 issue to resolve',
    );

    dock.render({ valid: true, errors: {} });
    const readyStatus = dock.element.querySelector<HTMLElement>('[data-role="readiness"]')!;
    const readyLock = dock.element.querySelector<HTMLButtonElement>('[data-action="lock"]')!;
    expect(dock.element.classList.contains('is-ready')).toBe(true);
    expect(readyStatus.textContent).toBe('Orders ready');
    expect(readyLock.disabled).toBe(false);
    click(readyLock);
    expect(onLock).toHaveBeenCalledTimes(1);

    // Non-button clicks are ignored.
    click(readyStatus);
    expect(onLock).toHaveBeenCalledTimes(1);

    dock.hide();
    expect(dock.element.hidden).toBe(true);
    expect(dock.element.childElementCount).toBe(0);
    dock.destroy();
    expect(document.body.contains(dock.element)).toBe(false);
  });
});
