import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '@arena/engine';
import { createEventLog } from '../src/match/eventLog';
import { escapeHtml } from '../src/match/html';
import { createNewMatchPopover } from '../src/match/newMatchPopover';
import type { MoveCount, MoveRegions, MoveRoute } from '../src/match/movePlanning';
import {
  createOrdersPanel,
  type OrdersPanelAction,
} from '../src/match/ordersPanel';
import {
  createPlanDraft,
  createStanceDraft,
  setDraftStance,
  setMoveDestination,
  setOrderKind,
  validateDraft,
} from '../src/match/planning';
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

function change(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function fixtureView() {
  const session = createMatchSession({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 42 });
  return { session, view: session.view };
}

/** Fill both slots of every living P1 soldier with Attack orders. */
function attackDraft(view: MatchView) {
  let draft = createPlanDraft(view.state, 0);
  for (const soldier of view.state.soldiers) {
    if (soldier.alive && soldier.owner === 0) {
      draft = setOrderKind(draft, soldier.id, 0, 'attack');
      draft = setOrderKind(draft, soldier.id, 1, 'attack');
    }
  }
  return draft;
}

describe('html escaping', () => {
  it('escapes markup characters', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });
});

describe('orders panel', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders living soldiers and emits draft actions', () => {
    const { view } = fixtureView();
    const soldier = view.state.soldiers[0]!;
    const actions: OrdersPanelAction[] = [];
    const panel = createOrdersPanel({ onAction: (action) => actions.push(action) });
    document.body.append(panel.element);
    expect(panel.element.hidden).toBe(true);

    let draft = createPlanDraft(view.state, 0);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    expect(panel.element.hidden).toBe(false);
    expect(panel.element.querySelectorAll('.order-soldier')).toHaveLength(4);
    expect(panel.element.textContent).toContain('Player 1');
    expect(panel.element.textContent).toContain('Round 1');
    expect(panel.element.textContent).toContain('Lock orders');

    const kindSelect = (index: 0 | 1) =>
      must<HTMLSelectElement>(
        panel.element,
        `select[data-role="order-kind"][data-soldier-id="${soldier.id}"][data-index="${index}"]`,
      );
    change(kindSelect(0), 'attack');
    expect(actions.at(-1)).toEqual({
      type: 'setKind',
      soldierId: soldier.id,
      index: 0,
      kind: 'attack',
    });

    // Non-select change events are ignored.
    panel.element.dispatchEvent(new Event('change', { bubbles: true }));

    // Pick destination toggles through the panel callback.
    draft = setOrderKind(draft, soldier.id, 0, 'move');
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    const pickButton = () =>
      must<HTMLButtonElement>(
        panel.element,
        `button[data-action="pick-destination"][data-soldier-id="${soldier.id}"][data-index="0"]`,
      );
    expect(pickButton().textContent).toContain('Choose destination');
    click(pickButton());
    expect(actions.at(-1)).toEqual({
      type: 'pickDestination',
      soldierId: soldier.id,
      index: 0,
    });
    panel.render(view, draft, validateDraft(view.state, 0, draft), {
      soldierId: soldier.id,
      index: 0,
    });
    expect(pickButton().textContent).toContain('Click a board tile');
    expect(pickButton().classList.contains('is-picking')).toBe(true);
    expect(pickButton().getAttribute('aria-pressed')).toBe('true');

    draft = setMoveDestination(draft, soldier.id, 0, 12);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    expect(pickButton().textContent).toContain('Destination chosen');

    // Switch order shows stow and draw selects sourced from held/stowed gear.
    draft = setOrderKind(draft, soldier.id, 0, 'switch');
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    const stow = must<HTMLSelectElement>(
      panel.element,
      `select[data-role="switch-field"][data-field="stow"][data-soldier-id="${soldier.id}"][data-index="0"]`,
    );
    const draw = must<HTMLSelectElement>(
      panel.element,
      `select[data-role="switch-field"][data-field="draw"][data-soldier-id="${soldier.id}"][data-index="0"]`,
    );
    expect(stow.options).toHaveLength(soldier.held.length + 1);
    expect(draw.options).toHaveLength(soldier.stowed.length + 1);
    change(stow, soldier.held[0]!.uid);
    expect(actions.at(-1)).toEqual({
      type: 'setSwitch',
      soldierId: soldier.id,
      index: 0,
      field: 'stow',
      uid: soldier.held[0]!.uid,
    });
    change(draw, soldier.stowed[0]!.uid);
    expect(actions.at(-1)).toEqual({
      type: 'setSwitch',
      soldierId: soldier.id,
      index: 0,
      field: 'draw',
      uid: soldier.stowed[0]!.uid,
    });
    change(stow, '');
    expect(actions.at(-1)).toEqual({
      type: 'setSwitch',
      soldierId: soldier.id,
      index: 0,
      field: 'stow',
      uid: undefined,
    });

    // Clear emits its action; a fresh draft with empty slots cannot lock.
    draft = createPlanDraft(view.state, 0);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    click(must(panel.element, 'button[data-action="clear"]'));
    expect(actions.at(-1)).toEqual({ type: 'clear' });
    const emptyLock = must<HTMLButtonElement>(panel.element, 'button[data-action="lock"]');
    expect(emptyLock.disabled).toBe(true);
    expect(must<HTMLSelectElement>(panel.element, 'select[data-role="order-kind"]').value).toBe(
      'unselected',
    );

    // Lock becomes available once every slot has an order.
    draft = attackDraft(view);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    click(must(panel.element, 'button[data-action="lock"]'));
    expect(actions.at(-1)).toEqual({ type: 'lock' });

    panel.hide();
    expect(panel.element.hidden).toBe(true);
    panel.destroy();
    expect(document.body.contains(panel.element)).toBe(false);
  });

  it('shows the reaction stance and edits its ordered preference list', () => {
    const { view } = fixtureView();
    const soldier = view.state.soldiers[0]!; // longsword + shield, dagger stowed
    const actions: OrdersPanelAction[] = [];
    const panel = createOrdersPanel({ onAction: (action) => actions.push(action) });
    document.body.append(panel.element);
    const draft = createPlanDraft(view.state, 0);
    let stances = createStanceDraft(view.state, 0);
    const render = () =>
      panel.render(
        view,
        draft,
        validateDraft(view.state, 0, draft, stances),
        null,
        null,
        stances,
      );
    render();

    const card = () => panel.element.querySelectorAll<HTMLElement>('.order-soldier')[0]!;
    const stanceButton = (mode: 'aggressive' | 'defensive') =>
      must<HTMLButtonElement>(
        card(),
        `button[data-action="set-stance-mode"][data-soldier-id="${soldier.id}"][data-mode="${mode}"]`,
      );

    // Default: defensive with Dodge as the only preference.
    expect(stanceButton('defensive').classList.contains('is-active')).toBe(true);
    expect(stanceButton('aggressive').getAttribute('aria-pressed')).toBe('false');
    expect(card().querySelectorAll('.stance-pref')).toHaveLength(1);
    expect(card().querySelector('.stance-pref')?.textContent).toContain('Dodge');

    // Add the first remaining defense preference (Parry with the longsword).
    const add = must<HTMLSelectElement>(
      card(),
      `select[data-role="stance-add"][data-soldier-id="${soldier.id}"]`,
    );
    expect(add.options[0]?.textContent).toBe('—');
    change(add, '0');
    const added = actions.at(-1);
    expect(added?.type).toBe('setStance');
    if (added?.type !== 'setStance') throw new Error('Expected setStance');
    expect(added.stance.mode).toBe('defensive');
    expect(added.stance.defenses).toEqual([
      { kind: 'dodge' },
      { kind: 'parry', itemUid: soldier.held[0]!.uid },
    ]);

    // Re-render with the new stance, then move the parry above Dodge.
    stances = setDraftStance(stances, soldier.id, added.stance);
    render();
    expect(card().querySelectorAll('.stance-pref')).toHaveLength(2);
    const moveUp = must<HTMLButtonElement>(
      card(),
      `button[data-action="stance-move"][data-soldier-id="${soldier.id}"][data-index="1"][data-dir="-1"]`,
    );
    click(moveUp);
    const moved = actions.at(-1);
    if (moved?.type !== 'setStance') throw new Error('Expected setStance');
    expect(moved.stance.defenses).toEqual([
      { kind: 'parry', itemUid: soldier.held[0]!.uid },
      { kind: 'dodge' },
    ]);

    // Switching to Aggressive preserves the defensive list and seeds attacks.
    click(stanceButton('aggressive'));
    const switched = actions.at(-1);
    if (switched?.type !== 'setStance') throw new Error('Expected setStance');
    expect(switched.stance.mode).toBe('aggressive');
    expect(switched.stance.defenses).toHaveLength(2);
    expect(switched.stance.reactions.length).toBeGreaterThan(0);
    expect(switched.stance.reactions[0]).toMatchObject({
      weaponUid: soldier.held[0]!.uid,
      mode: 'melee',
    });

    stances = setDraftStance(stances, soldier.id, switched.stance);
    render();
    expect(stanceButton('aggressive').classList.contains('is-active')).toBe(true);
    expect(card().querySelector('.stance-pref')?.textContent).toContain('Longsword (slashing)');

    // Removing a preference emits the shortened list.
    const remove = must<HTMLButtonElement>(
      card(),
      `button[data-action="stance-remove"][data-soldier-id="${soldier.id}"][data-index="0"]`,
    );
    click(remove);
    const removed = actions.at(-1);
    if (removed?.type !== 'setStance') throw new Error('Expected setStance');
    expect(removed.stance.reactions).toHaveLength(switched.stance.reactions.length - 1);
    panel.destroy();
  });

  it('disables locking on invalid drafts and handles empty or unarmed rosters', () => {
    const { view } = fixtureView();
    const soldier = view.state.soldiers[0]!;
    const actions: OrdersPanelAction[] = [];
    const panel = createOrdersPanel({ onAction: (action) => actions.push(action) });
    document.body.append(panel.element);

    // An untouched draft reports empty-slot errors for every soldier.
    const emptyDraft = createPlanDraft(view.state, 0);
    panel.render(view, emptyDraft, validateDraft(view.state, 0, emptyDraft), null);
    expect(panel.element.querySelectorAll('.order-error')).toHaveLength(8);
    expect(must<HTMLButtonElement>(panel.element, 'button[data-action="lock"]').disabled).toBe(
      true,
    );

    let invalidDraft = attackDraft(view);
    invalidDraft = setOrderKind(invalidDraft, soldier.id, 0, 'move');
    panel.render(view, invalidDraft, validateDraft(view.state, 0, invalidDraft), null);
    expect(panel.element.querySelectorAll('.order-error')).toHaveLength(1);
    expect(panel.element.querySelector('.orders-hint--error')).not.toBeNull();
    const lock = must<HTMLButtonElement>(panel.element, 'button[data-action="lock"]');
    expect(lock.disabled).toBe(true);
    click(lock);
    expect(actions).toEqual([]);

    // Clicking without a data-action button is ignored.
    click(must(panel.element, '.orders-title'));

    const unarmedState: GameState = {
      ...view.state,
      soldiers: view.state.soldiers.map((entry) =>
        entry.id === soldier.id ? { ...entry, held: [] } : entry,
      ),
    };
    const unarmedView: MatchView = { ...view, state: unarmedState };
    panel.render(unarmedView, invalidDraft, { valid: true, errors: {} }, null);
    expect(panel.element.textContent).toContain('unarmed');

    const emptyState: GameState = {
      ...view.state,
      soldiers: view.state.soldiers.map((entry) =>
        entry.owner === 0 ? { ...entry, alive: false } : entry,
      ),
    };
    const emptyView: MatchView = { ...view, state: emptyState };
    panel.render(emptyView, {}, { valid: true, errors: {} }, null);
    expect(panel.element.textContent).toContain('No living soldiers remain');
    panel.destroy();
  });

  it('renders the contextual move planner and emits selection actions', () => {
    const { view } = fixtureView();
    const soldier = view.state.soldiers[0]!;
    const other = view.state.soldiers[1]!;
    const actions: OrdersPanelAction[] = [];
    const panel = createOrdersPanel({ onAction: (action) => actions.push(action) });
    document.body.append(panel.element);

    const draft = createPlanDraft(view.state, 0);
    const validation = validateDraft(view.state, 0, draft);
    const region: MoveRegions = {
      speed: 2,
      oneMove: [11],
      twoMoves: [9],
      byTile: new Map<number, MoveCount>([
        [11, 1],
        [9, 2],
      ]),
    };
    const route: MoveRoute = {
      id: 'route-0',
      moves: 2,
      origin: 12,
      destination: 9,
      tiles: [12, 13, 14, 9],
      legs: [
        [13, 14],
        [9],
      ],
    };
    const planner = {
      selectedSoldierId: soldier.id,
      region,
      destination: 9,
      route,
      facing: 3 as const,
      facingTile: 9,
      canRotate: true,
    };

    panel.render(view, draft, validation, null, planner);
    expect(panel.element.querySelectorAll('.order-soldier')).toHaveLength(4);
    expect(panel.element.querySelectorAll('.order-soldier.is-selected')).toHaveLength(1);
    expect(panel.element.querySelectorAll('.move-planner')).toHaveLength(1);

    const selectedButton = must<HTMLButtonElement>(
      panel.element,
      `button[data-action="select-soldier"][data-soldier-id="${soldier.id}"]`,
    );
    const otherButton = must<HTMLButtonElement>(
      panel.element,
      `button[data-action="select-soldier"][data-soldier-id="${other.id}"]`,
    );
    expect(selectedButton.getAttribute('aria-pressed')).toBe('true');
    expect(otherButton.getAttribute('aria-pressed')).toBe('false');
    click(otherButton);
    expect(actions.at(-1)).toEqual({ type: 'selectSoldier', soldierId: other.id });

    const plannerEl = must<HTMLElement>(panel.element, '.move-planner');
    expect(plannerEl.textContent).toContain('Move range');
    expect(plannerEl.textContent).toContain('Speed 2');
    expect(plannerEl.textContent).toContain('1 Move');
    expect(plannerEl.textContent).toContain('2 Moves');
    expect(plannerEl.textContent).toContain('Drag the soldier to a highlighted tile on the board');
    expect(plannerEl.textContent).toContain('Planned path');
    expect(plannerEl.textContent).toContain('3 steps · 2 Moves · ◇ first Move ends');
    expect(panel.element.querySelector('.move-route-card')).not.toBeNull();
    expect(panel.element.querySelectorAll('.move-route-swatch')).toHaveLength(1);
    expect(panel.element.querySelectorAll('button.move-route-btn')).toHaveLength(0);
    expect(panel.element.querySelectorAll('[data-action="select-route"]')).toHaveLength(0);
    expect(plannerEl.textContent).toContain('Final facing');
    expect(plannerEl.textContent).toContain('South');
    const ccw = must<HTMLButtonElement>(
      panel.element,
      'button[data-action="rotate"][data-delta="-1"]',
    );
    const cw = must<HTMLButtonElement>(
      panel.element,
      'button[data-action="rotate"][data-delta="1"]',
    );
    expect(ccw.disabled).toBe(false);
    expect(cw.disabled).toBe(false);
    click(ccw);
    expect(actions.at(-1)).toEqual({ type: 'rotate', soldierId: soldier.id, delta: -1 });
    click(cw);
    expect(actions.at(-1)).toEqual({ type: 'rotate', soldierId: soldier.id, delta: 1 });

    const singleMoveRoute: MoveRoute = {
      id: 'route-one',
      moves: 1,
      origin: 12,
      destination: 11,
      tiles: [12, 11],
      legs: [[11]],
    };
    panel.render(view, draft, validation, null, {
      ...planner,
      destination: 11,
      route: singleMoveRoute,
    });
    expect(panel.element.textContent).toContain('Planned path');
    expect(panel.element.textContent).toContain('1 step · 1 Move');
    expect(panel.element.textContent).not.toContain('◇ first Move ends');

    panel.render(view, draft, validation, null, {
      ...planner,
      destination: null,
      route: null,
    });
    expect(panel.element.querySelector('.move-routes')).toBeNull();
    expect(panel.element.textContent).toContain('Drag the soldier to a highlighted tile on the board');

    panel.render(view, draft, validation, null, {
      ...planner,
      destination: null,
      route: null,
      region: { speed: 0, oneMove: [], twoMoves: [], byTile: new Map<number, MoveCount>() },
    });
    expect(panel.element.textContent).toContain('This soldier cannot change tiles (speed 0)');

    panel.render(view, draft, validation, null, {
      ...planner,
      destination: null,
      route: null,
      region: { speed: 2, oneMove: [], twoMoves: [], byTile: new Map<number, MoveCount>() },
    });
    expect(panel.element.textContent).toContain('No tile is reachable.');

    panel.render(view, draft, validation, null, {
      ...planner,
      destination: null,
      route: null,
      facing: 0,
      facingTile: 12,
      canRotate: false,
    });
    expect(panel.element.textContent).toContain('North');
    expect(panel.element.textContent).toContain('Grappled: this soldier cannot move or turn.');
    const disabledCcw = must<HTMLButtonElement>(
      panel.element,
      'button[data-action="rotate"][data-delta="-1"]',
    );
    const disabledCw = must<HTMLButtonElement>(
      panel.element,
      'button[data-action="rotate"][data-delta="1"]',
    );
    expect(disabledCcw.disabled).toBe(true);
    expect(disabledCw.disabled).toBe(true);
    panel.destroy();
  });

  it('summarises planned Attack reach and reports hovered or focused order rows', () => {
    const { view } = fixtureView();
    const soldier = view.state.soldiers.find((candidate) => candidate.owner === 0)!;
    const draft = attackDraft(view);
    const onFocusOrder = vi.fn();
    const panel = createOrdersPanel({ onAction: vi.fn(), onFocusOrder });
    document.body.append(panel.element);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);

    const row = (index: 0 | 1) =>
      must<HTMLElement>(
        panel.element,
        `.order-row[data-soldier-id="${soldier.id}"][data-index="${index}"]`,
      );
    const note = row(0).querySelector('.order-attack-note');
    expect(note?.textContent).toContain('Melee 1');
    expect(note?.textContent).not.toContain('Ranged');
    expect(note?.querySelector('.order-attack-mode--melee')).not.toBeNull();
    expect(note?.querySelector('.order-attack-mode--ranged')).toBeNull();
    expect(note?.textContent).toContain('Targets chosen at execution');
    expect(row(0).classList.contains('order-row--attack')).toBe(true);

    const firstSelect = must<HTMLSelectElement>(row(0), 'select');
    firstSelect.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(onFocusOrder).toHaveBeenLastCalledWith({ soldierId: soldier.id, index: 0 });
    firstSelect.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(onFocusOrder).toHaveBeenCalledTimes(1);

    panel.element.dispatchEvent(new Event('pointerleave'));
    expect(onFocusOrder).toHaveBeenLastCalledWith(null);

    const secondSelect = must<HTMLSelectElement>(row(1), 'select');
    secondSelect.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(onFocusOrder).toHaveBeenLastCalledWith({ soldierId: soldier.id, index: 1 });
    secondSelect.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    );
    expect(onFocusOrder).toHaveBeenLastCalledWith(null);

    // A row rebuild drops stale hover state.
    firstSelect.dispatchEvent(new Event('pointerover', { bubbles: true }));
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);
    expect(onFocusOrder).toHaveBeenLastCalledWith(null);

    // Changing the order away from Attack removes its reach summary.
    const moved = setOrderKind(draft, soldier.id, 0, 'move');
    panel.render(view, moved, validateDraft(view.state, 0, moved), null);
    expect(row(0).querySelector('.order-attack-note')).toBeNull();
    expect(row(0).classList.contains('order-row--attack')).toBe(false);
    panel.destroy();
  });

  it('shows separate melee and ranged reach chips for a longbow soldier', () => {
    const session = createMatchSession({ p1Preset: 'archers', p2Preset: 'levy', seed: 42 });
    const view = session.view;
    const soldier = view.state.soldiers.find((candidate) => candidate.owner === 0)!;
    const draft = attackDraft(view);
    const panel = createOrdersPanel({ onAction: vi.fn() });
    document.body.append(panel.element);
    panel.render(view, draft, validateDraft(view.state, 0, draft), null);

    const note = must<HTMLElement>(
      panel.element,
      `.order-row[data-soldier-id="${soldier.id}"][data-index="0"] .order-attack-note`,
    );
    expect(note.querySelector('.order-attack-mode--melee')?.textContent).toBe('Melee 1');
    expect(note.querySelector('.order-attack-mode--ranged')?.textContent).toBe(
      'Ranged up to 5',
    );
    panel.destroy();
  });
});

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

  it('shows winner, draw and fallback victory states', () => {
    const restart = vi.fn();
    const overlay = createVictoryOverlay({ onRestart: restart });
    document.body.append(overlay.element);
    const { view } = fixtureView();

    overlay.show({ ...view.state, winner: 0, round: 4 });
    expect(overlay.element.hidden).toBe(false);
    expect(overlay.element.textContent).toContain('Player 1 wins');
    expect(overlay.element.querySelector('.seat-p1')).not.toBeNull();
    click(must(overlay.element, '.victory-card'));
    expect(restart).not.toHaveBeenCalled();
    click(must(overlay.element, 'button[data-action="new-match"]'));
    expect(restart).toHaveBeenCalledTimes(1);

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
