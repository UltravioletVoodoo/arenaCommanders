import { beforeEach, describe, expect, it } from 'vitest';
import { createGameStateRibbon } from '../src/match/gameStateRibbon';
import type { GameStatus } from '../src/match/gameStatus';

function status(overrides: Partial<GameStatus> = {}): GameStatus {
  return {
    tone: 'act',
    kind: 'planning',
    badge: 'Your move',
    kicker: 'Planning phase · Round 1',
    headline: 'Send orders to your soldiers',
    detail: '1 of 4 soldiers ready.',
    announcement:
      'Your move. Planning phase, Round 1. Send orders to your soldiers. 1 of 4 soldiers ready.',
    key: 'planning|1|Send orders to your soldiers',
    ...overrides,
  };
}

function part(root: HTMLElement, role: string): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-role="${role}"]`)!;
}

describe('game state ribbon', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the state, tone icon and live announcement', () => {
    const ribbon = createGameStateRibbon();
    expect(ribbon.element.hidden).toBe(true);
    document.body.append(ribbon.element);

    ribbon.render(status());
    const root = ribbon.element;
    expect(root.hidden).toBe(false);
    expect(root.getAttribute('aria-label')).toBe('Current game state');
    expect(root.dataset.tone).toBe('act');
    expect(root.dataset.kind).toBe('planning');
    expect(part(root, 'badge').textContent).toBe('Your move');
    expect(part(root, 'kicker').textContent).toBe('Planning phase · Round 1');
    expect(part(root, 'headline').textContent).toBe('Send orders to your soldiers');
    expect(part(root, 'detail').textContent).toBe('1 of 4 soldiers ready.');

    const icon = part(root, 'icon');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(icon.innerHTML.length).toBeGreaterThan(0);

    const live = root.querySelector<HTMLElement>('[role="status"]')!;
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.getAttribute('aria-atomic')).toBe('true');
    expect(live.textContent).toBe(status().announcement);
  });

  it('changes the icon with the tone and announces new states only', () => {
    const ribbon = createGameStateRibbon();
    document.body.append(ribbon.element);
    ribbon.render(status());
    const icon = part(ribbon.element, 'icon');
    const actIcon = icon.innerHTML;
    const live = ribbon.element.querySelector<HTMLElement>('[role="status"]')!;
    const firstAnnouncement = live.textContent;
    const headlineNode = part(ribbon.element, 'headline');

    // Same meaningful state, updated progress: visible copy changes quietly.
    ribbon.render(
      status({
        detail: '2 of 4 soldiers ready.',
        announcement: 'Your move. Planning phase, Round 1. Send orders to your soldiers. 2 of 4 soldiers ready.',
      }),
    );
    expect(part(ribbon.element, 'detail').textContent).toBe('2 of 4 soldiers ready.');
    expect(live.textContent).toBe(firstAnnouncement);
    expect(part(ribbon.element, 'headline')).toBe(headlineNode);

    const waiting = status({
      tone: 'wait',
      kind: 'opponent-decision',
      badge: 'Waiting',
      kicker: 'Resolving · Round 1',
      headline: 'Waiting for Player 2 to make a decision',
      detail: 'No action needed — play resumes automatically.',
      announcement:
        'Waiting. Resolving, Round 1. Waiting for Player 2 to make a decision. No action needed — play resumes automatically.',
      key: 'opponent-decision|1|Waiting for Player 2 to make a decision',
    });
    ribbon.render(waiting);
    expect(ribbon.element.dataset.tone).toBe('wait');
    expect(ribbon.element.dataset.kind).toBe('opponent-decision');
    expect(icon.innerHTML).not.toBe(actIcon);
    expect(part(ribbon.element, 'badge').textContent).toBe('Waiting');
    expect(live.textContent).toBe(waiting.announcement);
  });

  it('keeps player-authored names as plain text', () => {
    const ribbon = createGameStateRibbon();
    document.body.append(ribbon.element);
    ribbon.render(
      status({
        kind: 'decision',
        kicker: 'Your decision · Round 1',
        headline: '<img src=x onerror="boom()"> is bleeding — stop it?',
        detail: '<b>Choose</b> what drops',
        announcement: 'Your move. Your decision, Round 1. Someone is bleeding.',
        key: 'decision|1|x',
      }),
    );
    const headline = part(ribbon.element, 'headline');
    expect(headline.textContent).toBe('<img src=x onerror="boom()"> is bleeding — stop it?');
    expect(headline.querySelector('img')).toBeNull();
    expect(part(ribbon.element, 'detail').querySelector('b')).toBeNull();
  });

  it('hides and destroys', () => {
    const ribbon = createGameStateRibbon();
    document.body.append(ribbon.element);
    ribbon.render(status());
    ribbon.hide();
    expect(ribbon.element.hidden).toBe(true);
    ribbon.destroy();
    expect(document.body.contains(ribbon.element)).toBe(false);
  });
});
