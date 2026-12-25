import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEventLog } from '../src/match/eventLog';
import { escapeHtml } from '../src/match/html';
import { createNewMatchPopover } from '../src/match/newMatchPopover';
import { createPromptCard } from '../src/match/promptCard';
import { createMatchSession, type LogEntry, type MatchView } from '../src/match/session';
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
  const session = createMatchSession({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 42 });
  return { session, view: session.view };
}

describe('prompt card', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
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

  it('builds a config, validates input and closes on outside clicks', () => {
    const starts: unknown[] = [];
    const popover = createNewMatchPopover({
      initialConfig: { p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 7 },
      onStart: (config) => starts.push(config),
    });
    document.body.append(popover.element);

    const toggle = must<HTMLButtonElement>(popover.element, '#new-match-toggle');
    const form = must<HTMLFormElement>(popover.element, '.new-match-popover');
    const p1 = must<HTMLSelectElement>(popover.element, '#new-match-p1');
    const p2 = must<HTMLSelectElement>(popover.element, '#new-match-p2');
    const seed = must<HTMLInputElement>(popover.element, '#new-match-seed');
    const error = must<HTMLParagraphElement>(popover.element, '.new-match-error');

    expect(popover.isOpen()).toBe(false);
    expect(form.hidden).toBe(true);
    expect(p1.value).toBe('men-at-arms');
    expect(p2.value).toBe('archers');
    expect(seed.value).toBe('7');

    click(toggle);
    expect(popover.isOpen()).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    popover.setConfig({ p1Preset: 'levy', p2Preset: 'duelists', seed: 9 });
    expect(p1.value).toBe('levy');
    expect(p2.value).toBe('duelists');
    expect(seed.value).toBe('9');

    // Invalid seed reports an error and does not start.
    seed.value = 'abc';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('non-negative whole number');
    expect(starts).toEqual([]);

    // Missing preset is rejected.
    seed.value = '12';
    p1.value = '';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(error.textContent).toContain('Choose an army');
    expect(starts).toEqual([]);

    // Valid explicit seed starts a match and closes the popover.
    p1.value = 'archers';
    p2.value = 'levy';
    seed.value = '42';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(starts).toEqual([{ p1Preset: 'archers', p2Preset: 'levy', seed: 42 }]);
    expect(error.hidden).toBe(true);
    expect(popover.isOpen()).toBe(false);

    // Blank seed picks a random integer seed.
    click(toggle);
    seed.value = '   ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(starts).toHaveLength(2);
    const randomConfig = starts[1] as { seed: number };
    expect(Number.isInteger(randomConfig.seed)).toBe(true);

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
