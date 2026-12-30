import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEventLog } from '../src/match/eventLog';
import { escapeHtml } from '../src/match/html';
import { createNewMatchPopover } from '../src/match/newMatchPopover';
import { createPromptCard } from '../src/match/promptCard';
import {
  createMatchSession,
  presetMatchConfig,
  type LogEntry,
  type MatchView,
} from '../src/match/session';
import { createVictoryOverlay } from '../src/match/victoryOverlay';


function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function fixtureView() {
  const session = createMatchSession(presetMatchConfig('men-at-arms', 'archers', 42));
  return { session, view: session.view };
}

describe('prompt card', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the decision dock for the three retained prompts only', () => {
    const { view } = fixtureView();
    const card = createPromptCard({ onChoose: () => undefined });
    document.body.append(card.element);
    const soldier = view.state.soldiers[0]!;

    const hidden: readonly unknown[] = [
      { kind: 'activation', chooser: 0, options: [soldier.id] },
      {
        kind: 'grapple',
        chooser: 0,
        soldierId: soldier.id,
        options: [
          {
            id: 'g1',
            label: 'Grapple',
            mode: 'melee',
            targetId: view.state.soldiers[1]!.id,
            blockerVariants: [],
          },
        ],
      },
      {
        kind: 'loot',
        chooser: 0,
        soldierId: soldier.id,
        options: [
          {
            id: 'l1',
            label: 'Loot',
            targetTile: 13,
            source: { kind: 'groundItem', itemUid: 'u' },
            place: 'stow',
          },
        ],
      },
      {
        kind: 'give',
        chooser: 0,
        soldierId: soldier.id,
        options: [
          {
            id: 'v1',
            label: 'Give',
            targetId: view.state.soldiers[1]!.id,
            itemUid: 'u',
            ammo: null,
          },
        ],
      },
      {
        kind: 'receiveGive',
        chooser: 0,
        receiverId: soldier.id,
        giverId: view.state.soldiers[1]!.id,
        itemName: 'Axe',
        options: ['stow', 'draw'],
      },
      {
        kind: 'attack',
        chooser: 0,
        soldierId: soldier.id,
        options: [],
      },
    ];
    for (const prompt of hidden) {
      card.show(view.state, prompt as never);
      expect(card.element.hidden, String((prompt as { kind: string }).kind)).toBe(true);
    }
    card.show(view.state, { kind: 'stopBleeding', chooser: 0, soldierId: soldier.id });
    expect(card.element.hidden).toBe(false);
    card.show(view.state, {
      kind: 'severedArm',
      chooser: 0,
      soldierId: soldier.id,
      options: [{ id: 's', label: 'Drop', side: 'left', dropUid: null }],
    });
    expect(card.element.hidden).toBe(false);
    card.show(view.state, {
      kind: 'chooseOrder',
      chooser: 0,
      soldierId: soldier.id,
      options: [0, 1],
    });
    expect(card.element.hidden).toBe(false);
    card.destroy();
  });

  it('leaves activation choices to the board and shows all other choices', () => {
    const { view } = fixtureView();
    const chosen: unknown[] = [];
    const card = createPromptCard({ onChoose: (decision) => chosen.push(decision) });
    document.body.append(card.element);
    expect(card.element.hidden).toBe(true);

    const soldier = view.state.soldiers[0]!;
    card.show(view.state, {
      kind: 'activation',
      chooser: 0,
      options: [soldier.id, view.state.soldiers[1]!.id],
    });
    expect(card.element.hidden).toBe(true);
    expect(card.element.childElementCount).toBe(0);

    card.show(view.state, {
      kind: 'attack',
      chooser: 0,
      soldierId: soldier.id,
      options: [],
    });
    expect(card.element.hidden).toBe(true);
    expect(card.element.childElementCount).toBe(0);

    card.show(view.state, {
      kind: 'stopBleeding',
      chooser: 0,
      soldierId: soldier.id,
    });
    expect(card.element.hidden).toBe(false);
    expect(card.element.classList.contains('prompt-dock')).toBe(true);
    expect(card.element.querySelector('.modal-scrim')).toBeNull();
    expect(card.element.textContent).toContain('Stop bleeding?');
    const buttons = card.element.querySelectorAll<HTMLButtonElement>('.choice-btn');
    expect(buttons).toHaveLength(2);
    expect(document.activeElement).toBe(buttons[0]);
    click(buttons[1]!);
    expect(chosen).toEqual([{ kind: 'stopBleeding', use: false }]);

    // Non-choice clicks and out-of-range indices are ignored.
    click(card.element);
    const stale = document.createElement('button');
    stale.dataset.choiceIndex = '99';
    card.element.append(stale);
    click(stale);
    expect(chosen).toHaveLength(1);

    card.hide();
    expect(card.element.hidden).toBe(true);
    expect(card.element.childElementCount).toBe(0);
    card.destroy();
    expect(document.body.contains(card.element)).toBe(false);
  });
});

describe('victory overlay', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('shows winner, draw and fallback victory states and returns to menu', () => {
    const mainMenu = vi.fn();
    const overlay = createVictoryOverlay({ onMainMenu: mainMenu });
    document.body.append(overlay.element);
    const { view } = fixtureView();

    overlay.show({ ...view.state, winner: 0, round: 4 });
    expect(overlay.element.hidden).toBe(false);
    expect(overlay.element.textContent).toContain('Player 1 wins');
    expect(overlay.element.querySelector('.seat-p1')).not.toBeNull();
    click(must(overlay.element, '.victory-card'));
    expect(mainMenu).not.toHaveBeenCalled();
    click(must(overlay.element, 'button[data-action="main-menu"]'));
    expect(mainMenu).toHaveBeenCalledTimes(1);

    overlay.show({ ...view.state, winner: 1 });
    expect(overlay.element.textContent).toContain('Player 2 wins');

    overlay.show({ ...view.state, winner: 'draw' });
    expect(overlay.element.textContent).toContain('Both armies are destroyed — Draw');
    expect(overlay.element.querySelector('.draw')).not.toBeNull();

    overlay.show({ ...view.state, winner: null });
    expect(overlay.element.textContent).toContain('Battle concluded');
    expect(overlay.element.querySelector('.draw')).not.toBeNull();

    overlay.hide();
    expect(overlay.element.hidden).toBe(true);
    overlay.destroy();
    expect(document.body.contains(overlay.element)).toBe(false);
  });
});

describe('event log', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders entries, notable highlights and the empty state', () => {
    const { view } = fixtureView();
    const log = createEventLog();
    document.body.append(log.element);
    log.render(view);
    expect(log.element.textContent).toContain('Event log');
    expect(log.element.textContent).toContain('Round 1 · Player 1');
    expect(log.element.querySelectorAll('.event-log-entry').length).toBeGreaterThan(0);

    const custom: MatchView = {
      ...view,
      round: 3,
      logEntries: [
        { id: 1, type: 'hit', text: 'A <hits> B', notable: true, round: 2 },
        { id: 2, type: 'note', text: 'Plain event', notable: false, round: 3 },
      ],
    };
    log.render(custom);
    const entries = log.element.querySelectorAll('.event-log-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.classList.contains('is-notable')).toBe(true);
    expect(entries[0]?.textContent).toContain('A <hits> B');
    expect(entries[1]?.textContent).toContain('Plain event');
    expect(log.element.textContent).toContain('Round 3 · Player 1');
    expect(log.element.querySelector('.event-log-kicker')?.textContent).toBe('Round 3 · Player 1');
    expect(
      [...log.element.querySelectorAll('.event-log-divider')].map((node) => node.textContent),
    ).toEqual(['Round 2', 'Round 3']);
    expect(entries[0]?.textContent).not.toContain('R2');

    log.render({ ...view, logEntries: [] });
    expect(log.element.querySelectorAll('.event-log-entry')).toHaveLength(0);
    expect(log.element.textContent).toContain('No events yet');

    log.destroy();
    expect(document.body.contains(log.element)).toBe(false);
  });
});

describe('new match popover', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('takes a seed, validates input and closes on outside clicks', () => {
    const starts: number[] = [];
    const popover = createNewMatchPopover({
      initialSeed: 7,
      onStart: (seed) => starts.push(seed),
    });
    document.body.append(popover.element);

    const toggle = must<HTMLButtonElement>(popover.element, '#new-match-toggle');
    const form = must<HTMLFormElement>(popover.element, '.new-match-popover');
    const seed = must<HTMLInputElement>(popover.element, '#new-match-seed');
    const error = must<HTMLParagraphElement>(popover.element, '.new-match-error');

    expect(popover.isOpen()).toBe(false);
    expect(form.hidden).toBe(true);
    expect(seed.value).toBe('7');

    click(toggle);
    expect(popover.isOpen()).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    popover.setSeed(9);
    expect(seed.value).toBe('9');

    // Invalid seed reports an error and does not start.
    seed.value = 'abc';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('non-negative whole number');
    expect(starts).toEqual([]);

    // Valid explicit seed starts mustering and closes the popover.
    seed.value = '42';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(starts).toEqual([42]);
    expect(error.hidden).toBe(true);
    expect(popover.isOpen()).toBe(false);

    // Blank seed picks a random integer seed.
    click(toggle);
    seed.value = '   ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(starts).toHaveLength(2);
    expect(Number.isInteger(starts[1])).toBe(true);

    // Outside pointerdown closes, inside pointerdown does not.
    click(toggle);
    popover.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(popover.isOpen()).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(popover.isOpen()).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    popover.open();
    expect(popover.isOpen()).toBe(true);
    popover.close();
    expect(popover.isOpen()).toBe(false);
    popover.toggle();
    expect(popover.isOpen()).toBe(true);

    popover.destroy();
    expect(document.body.contains(popover.element)).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });
});
