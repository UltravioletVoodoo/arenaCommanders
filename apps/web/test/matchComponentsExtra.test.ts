import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPromptCard } from '../src/match/promptCard';
import { createVictoryOverlay } from '../src/match/victoryOverlay';
import { createMatchSession, presetMatchConfig } from '../src/match/session';

function fixtureState() {
  return createMatchSession(presetMatchConfig('men-at-arms', 'archers', 42)).view.state;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('prompt card amount input', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('validates give-ammunition amounts and submits the chosen quantity', () => {
    const state = fixtureState();
    const chosen: unknown[] = [];
    const card = createPromptCard({ onChoose: (decision) => chosen.push(decision) });
    document.body.append(card.element);
    const giver = state.soldiers[0]!;
    const receiver = state.soldiers[1]!;
    card.show(state, {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'give-arrows',
          label: 'Give arrows',
          targetId: receiver.id,
          itemUid: null,
          ammo: { type: 'arrow', max: 5 },
        },
        {
          id: 'give-shield',
          label: 'Give shield',
          targetId: receiver.id,
          itemUid: 'shield',
          ammo: null,
        },
      ],
    });
    expect(card.element.hidden).toBe(false);
    const input = card.element.querySelector<HTMLInputElement>('.choice-amount-input')!;
    expect(input.value).toBe('5');
    expect(input.max).toBe('5');
    const amountButton = card.element.querySelector<HTMLButtonElement>(
      'button[data-choice-index="0"]',
    )!;
    const plainButton = card.element.querySelector<HTMLButtonElement>(
      'button[data-choice-index="1"]',
    )!;

    // Out-of-range, fractional, and empty values are rejected without choosing.
    for (const bad of ['0', '6', '2.5', '']) {
      input.value = bad;
      click(amountButton);
      expect(chosen).toEqual([]);
      expect(document.activeElement).toBe(input);
    }

    input.value = '3';
    click(amountButton);
    expect(chosen).toEqual([{ kind: 'give', optionId: 'give-arrows', amount: 3 }]);

    // A non-ammunition option submits directly.
    click(plainButton);
    expect(chosen.at(-1)).toEqual({ kind: 'give', optionId: 'give-shield' });

    // Clicks on non-button targets and missing values are ignored cleanly.
    click(card.element.querySelector('.modal-title')!);
    card.hide();
    expect(card.element.hidden).toBe(true);
  });
});

describe('victory overlay extra states', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders local-seat win/loss, rematch and display overrides', () => {
    const state = fixtureState();
    const mainMenu = vi.fn();
    const rematch = vi.fn();
    const overlay = createVictoryOverlay({ onMainMenu: mainMenu, onRematch: rematch });
    document.body.append(overlay.element);

    overlay.show(
      { ...state, round: 4, winner: 0 },
      { winner: 0, localSeat: 0, rematch: true },
    );
    expect(overlay.element.textContent).toContain('You win');
    expect(overlay.element.textContent).toContain('Your commanders hold the field');
    expect(overlay.element.textContent).toContain('Rematch');
    expect(overlay.element.querySelector('.seat-p1')).not.toBeNull();
    click(overlay.element.querySelector('button[data-action="rematch"]')!);
    expect(rematch).toHaveBeenCalledTimes(1);

    overlay.show(
      { ...state, round: 4, winner: 0 },
      { winner: 0, localSeat: 1, rematch: false },
    );
    expect(overlay.element.textContent).toContain('Opponent wins');
    expect(overlay.element.textContent).toContain('Your army is broken');
    expect(overlay.element.querySelector('button[data-action="rematch"]')).toBeNull();

    overlay.show(
      { ...state, round: 4, winner: 1 },
      { winner: 'draw', localSeat: 0 },
    );
    expect(overlay.element.textContent).toContain('Both armies are destroyed');
    expect(overlay.element.textContent).toContain('No soldier remains standing');
    expect(overlay.element.querySelector('.draw')).not.toBeNull();

    overlay.show({ ...state, round: 4, winner: 'draw' }, { winner: null });
    expect(overlay.element.textContent).toContain('Battle concluded');
    expect(overlay.element.querySelector('.draw')).not.toBeNull();

    overlay.show({ ...state, round: 4, winner: 1 }, { winner: 3 as never });
    expect(overlay.element.textContent).toContain('Player 4 wins');

    // Clicking the card background or a rematch button without a handler is harmless.
    click(overlay.element.querySelector('.victory-card')!);
    expect(mainMenu).not.toHaveBeenCalled();
    const noRematch = createVictoryOverlay({ onMainMenu: mainMenu });
    document.body.append(noRematch.element);
    noRematch.show({ ...state, round: 1, winner: 0 }, { rematch: true });
    click(noRematch.element.querySelector('button[data-action="rematch"]')!);
    expect(mainMenu).not.toHaveBeenCalled();
    noRematch.destroy();
    overlay.destroy();
  });
});
