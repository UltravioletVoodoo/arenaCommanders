import { describe, expect, it } from 'vitest';
import type { Decision, GameState, Order, OrderPlan, PlayerId } from '@arena/engine';
import {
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

/** Lock P1 and P2 with idle orders, arriving at execution for whichever seat holds it. */
function lockBothIdle(session: MatchSession): void {
  session.lockOrders(idlePlanFor(session.view.state, 0));
  if (session.view.screen === 'pass') session.confirmPass();
  session.lockOrders(idlePlanFor(session.view.state, 1));
}

function answerPrompt(session: MatchSession, preferredSoldierId?: string): void {
  const prompt = session.view.prompt;
  if (!prompt) throw new Error('No prompt to answer');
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
    default:
      throw new Error(`Unexpected prompt kind ${prompt.kind}`);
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
    if (view.screen === 'pass') {
      session.confirmPass();
    } else if (view.screen === 'prompt') {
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
  it('boots into Player 1 planning and exposes defaults', () => {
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
    expect(view.viewer).toBe(0);
    expect(view.round).toBe(1);
    expect(view.matchId).toBe(1);
    expect(view.pass).toBeNull();
    expect(view.prompt).toBeNull();
    expect(view.notable).toEqual([]);
    expect(view.config).toEqual({ p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 42 });
    expect(view.logEntries.length).toBeGreaterThan(0);
    expect(view.logEntries[0]?.round).toBe(1);
  });

  it('passes the device after P1 locks orders and only switches viewer on confirm', () => {
    const session = newSession();
    const seen: MatchView[] = [];
    const unsubscribe = session.subscribe((view) => seen.push(view));

    session.lockOrders(idlePlanFor(session.view.state, 0));
    let view = session.view;
    expect(seen).toHaveLength(1);
    expect(view.screen).toBe('pass');
    expect(view.viewer).toBe(0);
    expect(view.pass).toMatchObject({
      from: 0,
      to: 1,
      reason: 'planning',
      round: 1,
      title: 'Pass to Player 2',
    });
    expect(view.pass?.detail).toContain('Round 1 planning');
    expect(view.state.locked).toEqual([true, false]);
    expect(view.logEntries.some((entry) => entry.type === 'planLocked')).toBe(true);

    // Guards fire on the wrong screen.
    expect(() => session.answer({ kind: 'beforeOrder', choice: 'continue' })).toThrow(/prompt/);
    expect(() => session.acknowledgeNotable()).toThrow(/notable/);
    expect(() => session.lockOrders({})).toThrow(/planning/);

    session.confirmPass();
    view = session.view;
    expect(seen).toHaveLength(2);
    expect(view.screen).toBe('planning');
    expect(view.viewer).toBe(1);
    expect(view.pass).toBeNull();
    expect(() => session.confirmPass()).toThrow(/pass/);

    unsubscribe();
    session.lockOrders(idlePlanFor(session.view.state, 1));
    expect(seen).toHaveLength(2);
  });

  it('rejects invalid or incomplete plans before mutating engine state', () => {
    const session = newSession();
    const state = session.view.state;
    const first = state.soldiers[0]!;
    const beforeEvents = state.events.length;
    const invalid: Record<string, readonly [Order, Order]> = {};
    for (const soldier of state.soldiers) {
      if (soldier.alive && soldier.owner === 0) {
        invalid[soldier.id] =
          soldier.id === first.id ? [{ kind: 'move', tile: 0 }, IDLE] : [IDLE, IDLE];
      }
    }
    expect(() => session.lockOrders(invalid)).toThrow(/Move destination 0/);
    expect(state.locked).toEqual([false, false]);
    expect(state.events).toHaveLength(beforeEvents);

    const incomplete: Record<string, readonly [Order, Order]> = { ...invalid };
    delete incomplete[first.id];
    incomplete[first.id] = [IDLE, IDLE];
    expect(() => session.lockOrders({ ...incomplete, ghost: [IDLE, IDLE] })).toThrow(
      /Unknown or dead soldier/,
    );
    const missing = { ...incomplete };
    delete missing[first.id];
    expect(() => session.lockOrders(missing)).toThrow(/Missing orders/);
    expect(session.view.screen).toBe('planning');
  });

  it('runs a full idle round and returns to fresh planning for Player 1', () => {
    const session = newSession(42);
    lockBothIdle(session);

    // The first activation prompt may belong to either player; the session
    // either pauses for handover or shows the prompt directly.
    const atExecution = session.view;
    if (atExecution.screen === 'pass') {
      expect(atExecution.pass).toMatchObject({ from: 1, to: 0, reason: 'prompt', round: 1 });
      expect(atExecution.pass?.detail).toContain('decision');
      expect(atExecution.viewer).toBe(1);
      expect(atExecution.prompt).toBeNull();
    } else {
      expect(atExecution.screen).toBe('prompt');
      expect(atExecution.viewer).toBe(1);
      expect(atExecution.prompt?.kind).toBe('activation');
    }

    const settled = driveUntil(
      session,
      (view) => view.screen === 'planning' && view.round === 2,
    );
    expect(settled.viewer).toBe(0);
    expect(settled.state.phase).toBe('planning');
    expect(settled.state.locked).toEqual([false, false]);
    expect(settled.state.soldiers.every((soldier) => soldier.orders === null)).toBe(true);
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

  it('covers both prompt handover and direct prompt screens across seeds', () => {
    let sawPromptPass = false;
    let sawDirectPrompt = false;
    for (let seed = 1; seed <= 30 && !(sawPromptPass && sawDirectPrompt); seed += 1) {
      const session = newSession(seed);
      lockBothIdle(session);
      const view = session.view;
      if (view.screen === 'pass' && view.pass?.reason === 'prompt') {
        sawPromptPass = true;
        session.confirmPass();
        expect(session.view.viewer).toBe(view.pass.to);
        expect(session.view.screen).toBe('prompt');
        expect(session.view.prompt?.kind).toBe('activation');
      } else if (view.screen === 'prompt') {
        sawDirectPrompt = true;
        expect(session.view.viewer).toBe(view.state.pending?.chooser);
        expect(session.view.prompt?.kind).toBe('activation');
      }
    }
    expect(sawPromptPass).toBe(true);
    expect(sawDirectPrompt).toBe(true);
  });

  it('pauses on notable events, batches them into one card, and resumes', () => {
    const session = newSession(42);
    session.lockOrders(idlePlanFor(session.view.state, 0));
    if (session.view.screen === 'pass') session.confirmPass();

    const state = session.view.state;
    const dazed = state.soldiers.find((soldier) => soldier.owner === 1)!;
    dazed.injuries.push({ uid: 'dazed-1', kind: 'dazed' });
    session.lockOrders(idlePlanFor(state, 1));

    let notableView: MatchView | null = null;
    for (let step = 0; step < 200 && notableView === null; step += 1) {
      const view = session.view;
      if (view.screen === 'pass') {
        session.confirmPass();
      } else if (view.screen === 'prompt') {
        answerPrompt(session, dazed.id);
      } else if (view.screen === 'notable') {
        notableView = view;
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

  it('shows victory when the opponent is wiped out and excludes gameOver from notable', () => {
    const session = newSession(5);
    const state = session.view.state;
    for (const soldier of state.soldiers) {
      if (soldier.owner === 1) soldier.alive = false;
      else soldier.actedThisRound = true;
    }
    session.lockOrders(idlePlanFor(state, 0));
    expect(session.view.screen).toBe('pass');
    expect(session.view.pass?.reason).toBe('planning');
    session.confirmPass();
    session.lockOrders(idlePlanFor(state, 1));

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
    expect(session.view.screen).toBe('pass');
    session.confirmPass();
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
    expect(resetView.viewer).toBe(0);
    expect(resetView.round).toBe(1);
    expect(resetView.pass).toBeNull();
    expect(resetView.prompt).toBeNull();
    expect(resetView.notable).toEqual([]);
    expect(resetView.state.phase).toBe('planning');
    expect(resetView.state.locked).toEqual([false, false]);
    expect(resetView.state.soldiers.every((soldier) => soldier.alive)).toBe(true);
    expect(resetView.logEntries.some((entry) => entry.type === 'gameOver')).toBe(false);
  });
});
