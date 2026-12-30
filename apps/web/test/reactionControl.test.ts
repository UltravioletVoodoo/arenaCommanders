import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, type GameState, type SoldierState, type Stance } from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  createStanceDraft,
  setDraftStance,
  type StanceDraft,
} from '../src/match/planning';
import { createReactionControl } from '../src/match/reactionControl';

function game(): GameState {
  return createGame(makeSetups('men-at-arms', 'duelists'), 5);
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function selectedSoldier(state: GameState): SoldierState {
  return state.soldiers.find((soldier) => soldier.owner === 0)!;
}

describe('reaction control', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  function build() {
    const state = game();
    const soldier = selectedSoldier(state);
    let stances: StanceDraft = createStanceDraft(state, 0);
    let selectedSoldierId: string | null = null;
    const mount = document.createElement('div');
    document.body.append(mount);
    vi.spyOn(mount, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 600));
    const changes: { soldierId: string; stance: Stance }[] = [];
    const control = createReactionControl(mount, {
      anchorForSoldier: () => rect(300, 220, 80, 80),
      onSetStance: (soldierId, stance) => {
        changes.push({ soldierId, stance });
        stances = setDraftStance(stances, soldierId, stance);
        render();
      },
    });
    const render = () =>
      control.render({ state, selectedSoldierId, stances });
    return {
      state,
      soldier,
      mount,
      control,
      changes,
      render,
      select(id: string | null) {
        selectedSoldierId = id;
        render();
      },
      get stance(): Stance {
        return stances[soldier.id] ?? soldier.stance;
      },
    };
  }

  it('shows only the mode on a compact badge and opens the full card on demand', () => {
    const ctx = build();
    ctx.render();
    expect(ctx.control.element.hidden).toBe(true);

    ctx.select(ctx.soldier.id);
    expect(ctx.control.element.hidden).toBe(false);
    const badge = ctx.control.element.querySelector<HTMLButtonElement>('.reaction-badge')!;
    expect(badge.textContent?.trim()).toBe('Defensive');
    expect(badge.getAttribute('aria-expanded')).toBe('false');
    expect(ctx.control.element.querySelector('.reaction-card')).toBeNull();
    expect(badge.style.left).toBe('340px');
    expect(badge.style.top).toBe('318px');

    click(badge);
    const openedBadge =
      ctx.control.element.querySelector<HTMLButtonElement>('.reaction-badge')!;
    expect(openedBadge.getAttribute('aria-expanded')).toBe('true');
    const card = ctx.control.element.querySelector<HTMLElement>('.reaction-card')!;
    expect(card).not.toBeNull();
    expect(card.getAttribute('aria-label')).toContain(ctx.soldier.name);
    expect(document.activeElement).toBe(card);
    expect(card.textContent).toContain('Defence priority');
    expect(card.textContent).toContain('The first legal defence is used.');
    const modes = [...card.querySelectorAll<HTMLButtonElement>('.reaction-mode-btn')];
    expect(modes.map((button) => button.textContent?.trim())).toEqual([
      'Aggressive',
      'Defensive',
    ]);
    expect(modes[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(modes[1]!.getAttribute('aria-pressed')).toBe('true');
    const rows = [...card.querySelectorAll('.reaction-preference')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Parry with Shield');
    expect(rows[1]!.textContent).toContain('Dodge');
    ctx.control.destroy();
  });

  it('adds, reorders and removes defence preferences while keeping focus in the card', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    click(ctx.control.element.querySelector('.reaction-badge')!);
    const card = () =>
      ctx.control.element.querySelector<HTMLElement>('.reaction-card')!;
    const addSelect = () =>
      card().querySelector<HTMLSelectElement>('[data-role="reaction-add"]')!;
    expect(addSelect().options.length).toBeGreaterThan(1);

    const addValue = addSelect().options[1]!.value;
    addSelect().value = addValue;
    addSelect().dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.changes.at(-1)?.stance.defenses).toHaveLength(3);
    expect(ctx.changes.at(-1)?.stance.defenses[0]).toEqual({
      kind: 'parry',
      itemUid: ctx.soldier.held[1]!.uid,
    });
    expect(ctx.changes.at(-1)?.stance.defenses[1]).toEqual({ kind: 'dodge' });
    expect(ctx.changes.at(-1)?.stance.defenses[2]?.kind).toBe('parry');
    expect(card().querySelectorAll('.reaction-preference')).toHaveLength(3);
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe('remove-2');

    const secondLabel = card().querySelectorAll('.reaction-pref-label')[1]!.textContent;
    click(card().querySelector('[data-focus-key="move-up-1"]')!);
    const reordered = ctx.changes.at(-1)?.stance.defenses ?? [];
    expect(reordered[0]).toEqual({ kind: 'dodge' });
    expect(reordered[1]).toEqual({
      kind: 'parry',
      itemUid: ctx.soldier.held[1]!.uid,
    });
    expect(card().querySelectorAll('.reaction-pref-label')[0]!.textContent).toBe(secondLabel);
    // Moving an item to the top leaves focus on the now-enabled move-down button.
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe('move-down-0');

    click(card().querySelector('[data-focus-key="move-up-1"]')!);
    expect(ctx.changes.at(-1)?.stance.defenses[0]).toEqual({
      kind: 'parry',
      itemUid: ctx.soldier.held[1]!.uid,
    });

    click(card().querySelector('[data-focus-key="remove-0"]')!);
    expect(ctx.changes.at(-1)?.stance.defenses).toHaveLength(2);
    expect(card().querySelectorAll('.reaction-preference')).toHaveLength(2);

    click(card().querySelector('[data-focus-key="remove-0"]')!);
    expect(ctx.changes.at(-1)?.stance.defenses).toEqual([
      { kind: 'parry', itemUid: expect.any(String) },
    ]);
    expect(card().querySelectorAll('.reaction-preference')).toHaveLength(1);

    click(card().querySelector('[data-focus-key="remove-0"]')!);
    expect(ctx.changes.at(-1)?.stance.defenses).toEqual([]);
    expect(card().textContent).toContain('No defence — takes the hit.');
    expect(card().querySelector('.reaction-preference')).toBeNull();
    ctx.control.destroy();
  });

  it('switches modes, preserves each priority list and keeps the card open', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    click(ctx.control.element.querySelector('.reaction-badge')!);
    const card = () =>
      ctx.control.element.querySelector<HTMLElement>('.reaction-card')!;

    click(card().querySelector('[data-focus-key="mode-aggressive"]')!);
    const aggressive = ctx.changes.at(-1)!.stance;
    expect(aggressive.mode).toBe('aggressive');
    expect(aggressive.defenses).toEqual([
      { kind: 'parry', itemUid: ctx.soldier.held[1]!.uid },
      { kind: 'dodge' },
    ]);
    expect(aggressive.reactions.length).toBeGreaterThan(0);
    expect(ctx.control.element.querySelector('.reaction-badge')?.textContent?.trim()).toBe(
      'Aggressive',
    );
    expect(ctx.control.element.querySelector('.reaction-card')).not.toBeNull();
    expect(card().textContent).toContain('Attack priority');
    expect(card().querySelectorAll('.reaction-preference').length).toBe(
      aggressive.reactions.length,
    );
    expect(ctx.control.element.querySelector('.reaction-badge')?.classList.contains('reaction-badge--aggressive')).toBe(true);
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe('mode-aggressive');

    // Aggressive already includes every available reaction, so there is no add control.
    expect(card().querySelector('[data-role="reaction-add"]')).toBeNull();

    click(card().querySelector('[data-focus-key="mode-defensive"]')!);
    expect(ctx.changes.at(-1)?.stance.mode).toBe('defensive');
    expect(ctx.changes.at(-1)?.stance.defenses).toEqual([
      { kind: 'parry', itemUid: ctx.soldier.held[1]!.uid },
      { kind: 'dodge' },
    ]);
    expect(card().textContent).toContain('Defence priority');
    expect(ctx.control.element.querySelector('.reaction-badge')?.textContent?.trim()).toBe(
      'Defensive',
    );
    ctx.control.destroy();
  });

  it('closes on the close button, Escape, outside press or a selection change', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const badge = () =>
      ctx.control.element.querySelector<HTMLButtonElement>('.reaction-badge')!;
    const hasCard = () => ctx.control.element.querySelector('.reaction-card') !== null;

    click(badge());
    click(ctx.control.element.querySelector('[data-action="close"]')!);
    expect(hasCard()).toBe(false);
    expect(document.activeElement).toBe(badge());

    click(badge());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(hasCard()).toBe(false);
    expect(document.activeElement).toBe(badge());

    click(badge());
    ctx.mount.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(hasCard()).toBe(false);

    click(badge());
    ctx.control.element
      .querySelector('.reaction-card')!
      .dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(hasCard()).toBe(false);

    click(badge());
    ctx.select('someone-else');
    expect(hasCard()).toBe(false);

    // Re-selecting after a different id starts closed; hide clears everything.
    ctx.select(ctx.soldier.id);
    click(badge());
    expect(hasCard()).toBe(true);
    ctx.control.hide();
    expect(ctx.control.element.hidden).toBe(true);
    expect(ctx.control.element.children).toHaveLength(0);
    ctx.select(ctx.soldier.id);
    expect(hasCard()).toBe(false);
    click(badge());
    ctx.control.destroy();
    expect(document.body.contains(ctx.control.element)).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('resize'));
  });

  it('ignores no-op mode clicks, handles middle reorders and stray change/focus events', () => {
    const ctx = build();
    ctx.select(ctx.soldier.id);
    const root = ctx.control.element;
    click(root.querySelector('.reaction-badge')!);
    const card = () => root.querySelector<HTMLElement>('.reaction-card')!;

    // Clicking the already-active mode does not commit a change.
    const before = ctx.changes.length;
    click(card().querySelector('[data-focus-key="mode-defensive"]')!);
    expect(ctx.changes.length).toBe(before);

    // Stray change events are ignored until a soldier is selected.
    const addSelect = card().querySelector<HTMLSelectElement>('[data-role="reaction-add"]')!;
    addSelect.value = '';
    addSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.changes.length).toBe(before);
    const nonSelect = document.createElement('div');
    card().append(nonSelect);
    nonSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.changes.length).toBe(before);

    // Focus moving within the card keeps it open.
    card().dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: card() }),
    );
    expect(root.querySelector('.reaction-card')).not.toBeNull();
    // Pointerdown inside the card keeps it open.
    card().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(root.querySelector('.reaction-card')).not.toBeNull();

    // Switch to aggressive with three or more preferences and reorder the middle entry.
    click(card().querySelector('[data-focus-key="mode-aggressive"]')!);
    const list = () => card().querySelectorAll('.reaction-preference');
    const count = list().length;
    expect(count).toBeGreaterThanOrEqual(3);
    const middleUp = card().querySelector<HTMLButtonElement>(
      `[data-focus-key="move-up-${count - 1}"]`,
    )!;
    expect(middleUp.disabled).toBe(false);
    click(middleUp);
    expect(ctx.changes.at(-1)?.stance.reactions.length).toBe(count);
    // Moving up from the middle keeps focus on the same button, now at index count-2.
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe(`move-up-${count - 2}`);
    // Moving the same item back down from the middle again keeps the same-direction key.
    const down = root.querySelector<HTMLButtonElement>(
      `[data-focus-key="move-down-${count - 2}"]`,
    )!;
    expect(down.disabled).toBe(false);
    click(down);
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe(`move-up-${count - 1}`);

    // Clicking the card background is ignored.
    card().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    ctx.control.destroy();
  });

  it('uses a narrow-screen layout that stays inside the board', () => {
    const state = game();
    const soldier = selectedSoldier(state);
    const stances = createStanceDraft(state, 0);
    const mount = document.createElement('div');
    document.body.append(mount);
    vi.spyOn(mount, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 360, 520));
    const control = createReactionControl(mount, {
      anchorForSoldier: () => rect(140, 400, 60, 60),
      onSetStance: vi.fn(),
    });
    control.render({ state, selectedSoldierId: soldier.id, stances });
    click(control.element.querySelector('.reaction-badge')!);
    const card = control.element.querySelector<HTMLElement>('.reaction-card')!;
    // The badge is clamped inside the board, and the card above it stays on-screen.
    expect(parseFloat(card.style.left)).toBeGreaterThanOrEqual(12);
    expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(12);
    control.destroy();
  });
});
