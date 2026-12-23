import { describe, expect, it } from 'vitest';
import type { Decision, GameState, Order, OrderPlan, PlayerId } from '@arena/engine';
import {
  AI_SEAT,
  HUMAN_SEAT,
  createMatchSession,
  defaultMatchConfig,
  randomSeed,
  type MatchSession,
  type MatchView,
} from '../src/match/session';

const IDLE: Order = { kind: 'doNothing' };

function idlePlanFor(state: GameState, player: PlayerId): OrderPlan {
  const plan: Record<string, readonly [Order, Order]> = {};
  for (const soldier of state.soldiers) {
    if (soldier.alive && soldier.owner === player) plan[soldier.id] = [IDLE, IDLE];
  }
  return plan;
}

function newSession(seed = 42): MatchSession {
  return createMatchSession({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed });
}

/** Lock the human's plan with idle orders; the AI plans and acts on its own. */
function lockHumanIdle(session: MatchSession): void {
  session.lockOrders(idlePlanFor(session.view.state, HUMAN_SEAT));
}

function answerPrompt(session: MatchSession, preferredSoldierId?: string): void {
  const prompt = session.view.prompt;
  if (!prompt) throw new Error('No prompt to answer');
  expect(prompt.chooser).toBe(HUMAN_SEAT);
  let decision: Decision;
  switch (prompt.kind) {
    case 'activation': {
      const soldierId =
        preferredSoldierId && prompt.options.includes(preferredSoldierId)
          ? preferredSoldierId
          : prompt.options[0]!;
      decision = { kind: 'activation', soldierId };
      break;
    }
    case 'beforeOrder':
      decision = { kind: 'beforeOrder', choice: 'continue' };
      break;
    case 'stopBleeding':
      decision = { kind: 'stopBleeding', use: false };
      break;
    case 'chooseOrder':
      decision = { kind: 'chooseOrder', orderIndex: prompt.options[0]! };
      break;
    case 'defense':
      decision = { kind: 'defense', reaction: 'none' };
      break;
    case 'attack':
      decision = { kind: 'attack', optionId: prompt.options[0]!.id };
      break;
    case 'severedArm':
      decision = { kind: 'severedArm', optionId: prompt.options[0]!.id };
      break;
    case 'reaction': {
      const decline = prompt.options.find((option) => option.decline) ?? prompt.options[0];
      if (!decline) throw new Error('No reaction choice offered');
      decision = { kind: 'reaction', optionId: decline.id };
      break;
    }
    case 'grapple':
      decision = { kind: 'grapple', optionId: prompt.options[0]!.id };
      break;
    case 'loot':
      decision = { kind: 'loot', optionId: prompt.options[0]!.id };
      break;
    case 'give': {
      const option = prompt.options[0]!;
      decision = option.ammo
        ? { kind: 'give', optionId: option.id, amount: 1 }
        : { kind: 'give', optionId: option.id };
      break;
    }
    case 'receiveGive':
      decision = { kind: 'receiveGive', choice: prompt.options[0]! };
      break;
  }
  session.answer(decision);
}

function driveUntil(
  session: MatchSession,
  stop: (view: MatchView) => boolean,
  preferredSoldierId?: string,
): MatchView {
  for (let step = 0; step < 2000; step += 1) {
    const view = session.view;
    if (stop(view)) return view;
    if (view.screen === 'prompt') {
      answerPrompt(session, preferredSoldierId);
    } else if (view.screen === 'notable') {
      session.acknowledgeNotable();
    } else {
      throw new Error(`Unexpected screen ${view.screen} at round ${view.round}`);
    }
  }
  throw new Error('Match did not settle');
}

describe('match session', () => {
  it('boots into human planning and keeps the AI plan out of the live state', () => {
    expect(randomSeed()).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(randomSeed())).toBe(true);
    expect(defaultMatchConfig(77)).toEqual({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 77 });
    const auto = defaultMatchConfig();
    expect(auto.p1Preset).toBe('men-at-arms');
    expect(auto.p2Preset).toBe('archers');
    expect(Number.isInteger(auto.seed)).toBe(true);

    const session = newSession();
    const view = session.view;
    expect(view.screen).toBe('planning');
    expect(view.round).toBe(1);
    expect(view.matchId).toBe(1);
    expect(view.prompt).toBeNull();
    expect(view.notable).toEqual([]);
    expect(view.config).toEqual({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 42 });
    expect(view.logEntries.length).toBeGreaterThan(0);
    expect(view.logEntries[0]?.round).toBe(1);
    expect(view.state.phase).toBe('planning');
    expect(view.state.locked).toEqual([false, false]);
    // The AI plan is held in the session until the human locks, so nothing
    // leaks into state that the UI or inspector could read during planning.
    const aiSoldiers = view.state.soldiers.filter((soldier) => soldier.owner === AI_SEAT);
    expect(aiSoldiers.length).toBeGreaterThan(0);
    expect(aiSoldiers.every((soldier) => soldier.orders === null)).toBe(true);
    expect(view).not.toHaveProperty('pass');
    expect(view).not.toHaveProperty('viewer');
  });

  it('rejects decisions before the human is asked', () => {
    const session = newSession();
    expect(() => session.answer({ kind: 'beforeOrder', choice: 'continue' })).toThrow(/prompt/);
    expect(() => session.acknowledgeNotable()).toThrow(/notable/);
    expect(() => session.lockOrders({})).toThrow(/Missing orders/);
    expect(session.view.screen).toBe('planning');
  });

  it('locking the human plan submits the AI plan and auto-resolves AI prompts', () => {
    const session = newSession(42);
    const seen: MatchView[] = [];
    session.subscribe((view) => seen.push(view));

    lockHumanIdle(session);
    let view = session.view;
    expect(seen).toHaveLength(1);
    expect(view.state.phase).toBe('execution');
    expect(view.matchId).toBe(1);
    expect(view.round).toBe(1);
    expect(view.logEntries.filter((entry) => entry.type === 'ordersSet')).toHaveLength(2);
    expect(view.logEntries.filter((entry) => entry.type === 'planLocked')).toHaveLength(2);
    expect(view.logEntries.some((entry) => entry.type === 'seedRevealed')).toBe(true);
    // Every published prompt belongs to the human; the AI's decisions never surface.
    for (const published of seen) {
      if (published.prompt) expect(published.prompt.chooser).toBe(HUMAN_SEAT);
    }
    expect(() => session.lockOrders({})).toThrow(/planning/);

    const settled = driveUntil(
      session,
      (candidate) => candidate.screen === 'planning' && candidate.round === 2,
    );
    expect(settled.state.phase).toBe('planning');
    expect(settled.state.locked).toEqual([false, false]);
    expect(settled.state.soldiers.every((soldier) => soldier.orders === null)).toBe(true);
    expect(settled.prompt).toBeNull();
    expect(settled.round).toBe(2);

    const seedEntry = settled.logEntries.find((entry) => entry.type === 'seedRevealed');
    expect(seedEntry?.text).toContain('(seed 42)');
    expect(seedEntry?.round).toBe(1);
    expect(settled.logEntries.some((entry) => entry.type === 'ordersRevealed')).toBe(true);
    expect(settled.logEntries.some((entry) => entry.type === 'roundStart')).toBe(true);
    expect(settled.logEntries.map((entry) => entry.id)).toEqual(
      settled.logEntries.map((_, index) => index),
    );
    for (const entry of settled.logEntries) {
      expect(entry.text).not.toMatch(/tile\s+\d+/i);
    }
  });

  it('rejects invalid or incomplete plans before mutating engine state', () => {
    const session = newSession();
    const state = session.view.state;
    const first = state.soldiers[0]!;
    const beforeEvents = state.events.length;
    const invalid: Record<string, readonly [Order, Order]> = {};
    for (const soldier of state.soldiers) {
      if (soldier.alive && soldier.owner === HUMAN_SEAT) {
        invalid[soldier.id] =
          soldier.id === first.id ? [{ kind: 'move', tile: 0 }, IDLE] : [IDLE, IDLE];
      }
    }
    expect(() => session.lockOrders(invalid)).toThrow(/Move destination 0/);
    expect(state.locked).toEqual([false, false]);
    expect(state.events).toHaveLength(beforeEvents);

    const incomplete: Record<string, readonly [Order, Order]> = { ...invalid };
    incomplete[first.id] = [IDLE, IDLE];
    expect(() => session.lockOrders({ ...incomplete, ghost: [IDLE, IDLE] })).toThrow(
      /Unknown or dead soldier/,
    );
    const missing = { ...incomplete };
    delete missing[first.id];
    expect(() => session.lockOrders(missing)).toThrow(/Missing orders/);
    expect(session.view.screen).toBe('planning');
  });

  it('never surfaces an AI prompt as the human prompt across seeds', () => {
    let sawHumanPrompt = false;
    for (let seed = 1; seed <= 40; seed += 1) {
      const session = newSession(seed);
      // Capture the live pending chooser at publish time; state is mutated as
      // the drive continues, so a historical view holds the final state object.
      const views: Array<{ view: MatchView; pendingChooser: PlayerId | undefined }> = [];
      session.subscribe((view) =>
        views.push({ view, pendingChooser: view.state.pending?.chooser }),
      );
      lockHumanIdle(session);
      const settled = driveUntil(
        session,
        (view) => view.screen === 'planning' && view.round === 2,
      );
      expect(settled.state.phase).toBe('planning');
      for (const { view, pendingChooser } of views) {
        expect(['planning', 'prompt', 'notable', 'victory']).toContain(view.screen);
        if (view.screen === 'prompt') {
          sawHumanPrompt = true;
          expect(view.prompt?.chooser).toBe(HUMAN_SEAT);
          expect(pendingChooser).toBe(HUMAN_SEAT);
        }
      }
    }
    expect(sawHumanPrompt).toBe(true);
  });

  it('pauses on notable events, batches them into one card, and resumes', () => {
    const session = newSession(42);
    const state = session.view.state;
    const dazed = state.soldiers.find((soldier) => soldier.owner === AI_SEAT)!;
    dazed.injuries.push({ uid: 'dazed-1', kind: 'dazed' });
    lockHumanIdle(session);

    let notableView: MatchView | null = null;
    for (let step = 0; step < 200 && notableView === null; step += 1) {
      const view = session.view;
      if (view.screen === 'notable') {
        if (view.notable.some((entry) => entry.type === 'dazedSwapped')) {
          notableView = view;
        } else {
          // Earlier notable events pause first; acknowledge and keep going
          // until the Dazed soldier's activation is surfaced.
          session.acknowledgeNotable();
        }
      } else if (view.screen === 'prompt') {
        answerPrompt(session, dazed.id);
      } else if (view.screen === 'planning' && view.round === 2) {
        break;
      } else {
        throw new Error(`Unexpected screen ${view.screen}`);
      }
    }
    expect(notableView).not.toBeNull();
    const notableEntries = notableView!.notable;
    expect(notableEntries.length).toBeGreaterThan(0);
    expect(notableEntries.every((entry) => entry.notable)).toBe(true);
    expect(notableEntries.some((entry) => entry.type === 'dazedSwapped')).toBe(true);
    expect(notableView!.logEntries.some((entry) => entry.type === 'dazedSwapped')).toBe(true);
    expect(session.view.screen).toBe('notable');

    session.acknowledgeNotable();
    expect(session.view.screen).not.toBe('notable');
    expect(session.view.notable).toEqual([]);

    const settled = driveUntil(session, (view) => view.screen === 'planning' && view.round === 2);
    expect(settled.state.phase).toBe('planning');
  });

  it('shows victory when the AI side is wiped out and excludes gameOver from notable', () => {
    const session = newSession(5);
    const state = session.view.state;
    for (const soldier of state.soldiers) {
      if (soldier.owner === AI_SEAT) soldier.alive = false;
      else soldier.actedThisRound = true;
    }
    lockHumanIdle(session);

    const view = session.view;
    expect(view.screen).toBe('victory');
    expect(view.state.phase).toBe('finished');
    expect(view.state.winner).toBe(0);
    expect(view.notable).toEqual([]);
    expect(view.logEntries.some((entry) => entry.type === 'gameOver' && entry.notable)).toBe(true);
    expect(view.logEntries.find((entry) => entry.type === 'gameOver')?.text).toBe('Player 1 wins');
    expect(() => session.lockOrders({})).toThrow(/planning/);
  });

  it('shows a draw overlay on mutual destruction and resets cleanly', () => {
    const session = newSession(9);
    const state = session.view.state;
    for (const soldier of state.soldiers) soldier.alive = false;

    session.lockOrders({});

    expect(session.view.screen).toBe('victory');
    expect(session.view.state.winner).toBe('draw');
    expect(session.view.notable).toEqual([]);
    expect(session.view.state.phase).toBe('finished');
    expect(session.view.logEntries.find((entry) => entry.type === 'gameOver')?.text).toBe(
      'Both armies are destroyed: draw',
    );

    const beforeReset = session.view.matchId;
    session.reset({ p1Preset: 'levy', p2Preset: 'duelists', seed: 123 });
    const resetView = session.view;
    expect(resetView.matchId).toBe(beforeReset + 1);
    expect(resetView.config).toEqual({ p1Preset: 'levy', p2Preset: 'duelists', seed: 123 });
    expect(resetView.screen).toBe('planning');
    expect(resetView.round).toBe(1);
    expect(resetView.prompt).toBeNull();
    expect(resetView.notable).toEqual([]);
    expect(resetView.state.phase).toBe('planning');
    expect(resetView.state.locked).toEqual([false, false]);
    expect(resetView.state.soldiers.every((soldier) => soldier.alive)).toBe(true);
    expect(resetView.logEntries.some((entry) => entry.type === 'gameOver')).toBe(false);
    // A fresh AI plan is prepared for the new match, still hidden in the state.
    expect(
      resetView.state.soldiers
        .filter((soldier) => soldier.owner === AI_SEAT)
        .every((soldier) => soldier.orders === null),
    ).toBe(true);
  });
});
