import { describe, expect, it } from 'vitest';
import {
  createGame,
  type AttackOption,
  type GameState,
  type PlayerId,
  type Prompt,
  type SoldierState,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  gameStatusFor,
  planProgressFor,
  type GameStatus,
} from '../src/match/gameStatus';
import type { MatchView } from '../src/match/session';

function freshState(): GameState {
  return createGame(makeSetups('men-at-arms', 'archers'), 11);
}

function viewFor(state: GameState, overrides: Partial<MatchView> = {}): MatchView {
  return {
    state,
    screen: 'planning',
    prompt: null,
    logEntries: [],
    matchId: 1,
    round: state.round,
    config: {} as MatchView['config'],
    ...overrides,
  };
}

function living(state: GameState, owner: PlayerId): SoldierState[] {
  return state.soldiers.filter((soldier) => soldier.alive && soldier.owner === owner);
}

function attackOption(id: string, targets: string[]): AttackOption {
  return {
    id,
    label: id,
    weaponUid: 'w1',
    profile: {} as AttackOption['profile'],
    targets,
    blockerVariants: [],
  };
}

describe('game status derivation', () => {
  describe('planning', () => {
    it('asks for orders and reports progress without changing its announcement key', () => {
      const state = freshState();
      const first = gameStatusFor(viewFor(state), {
        planning: { ready: false, readySoldiers: 1, totalSoldiers: 4 },
      });
      expect(first).toMatchObject({
        tone: 'act',
        kind: 'planning',
        badge: 'Your move',
        kicker: 'Planning phase · Round 1',
        headline: 'Send orders to your soldiers',
        detail: '1 of 4 soldiers ready.',
      });
      expect(first.announcement).toBe(
        'Your move. Planning phase, Round 1. Send orders to your soldiers. 1 of 4 soldiers ready.',
      );

      const later = gameStatusFor(viewFor(state), {
        planning: { ready: false, readySoldiers: 2, totalSoldiers: 4 },
      });
      expect(later.detail).toBe('2 of 4 soldiers ready.');
      expect(later.key).toBe(first.key);

      const ready = gameStatusFor(viewFor(state), {
        planning: { ready: true, readySoldiers: 4, totalSoldiers: 4 },
      });
      expect(ready.tone).toBe('act');
      expect(ready.headline).toBe('Orders ready — lock them in');
      expect(ready.detail).toBe('All soldiers are ready. Lock Orders to start the round.');
      expect(ready.key).not.toBe(first.key);
    });

    it('falls back without progress and handles a single soldier', () => {
      const state = freshState();
      const fallback = gameStatusFor(viewFor(state, { round: 3 }));
      expect(fallback.kicker).toBe('Planning phase · Round 3');
      expect(fallback.headline).toBe('Send orders to your soldiers');
      expect(fallback.detail).toBe('Assign orders to every soldier, then lock them in.');

      const single = gameStatusFor(viewFor(state), {
        planning: { ready: false, readySoldiers: 0, totalSoldiers: 1 },
      });
      expect(single.detail).toBe('0 of 1 soldier ready.');
    });

    it('counts living soldiers with no validation errors as ready', () => {
      const state = freshState();
      const soldiers = living(state, 0);
      const errors: Record<string, readonly [string | null, string | null]> = {};
      for (const soldier of soldiers) errors[soldier.id] = ['Choose an order.', null];
      errors[soldiers[0]!.id] = [null, null];

      expect(planProgressFor(state, 0, { valid: false, errors })).toEqual({
        ready: false,
        readySoldiers: 1,
        totalSoldiers: soldiers.length,
      });
      expect(planProgressFor(state, 0, { valid: true, errors })).toMatchObject({ ready: true });
    });
  });

  describe('your decision', () => {
    it('presents every prompt kind with its action instruction', () => {
      const state = freshState();
      const [aldric, bryn] = living(state, 0) as [SoldierState, SoldierState];
      const [firstEnemy, secondEnemy] = living(state, 1) as [SoldierState, SoldierState];
      state.soldiers = state.soldiers.map((soldier) => {
        if (soldier.id === aldric.id) return { ...soldier, name: 'Aldric' };
        if (soldier.id === bryn.id) return { ...soldier, name: 'Bryn' };
        return soldier;
      });

      const cases: readonly { prompt: Prompt; headline: string; detail: string }[] = [
        {
          prompt: { kind: 'activation', chooser: 0, options: [aldric.id, bryn.id] },
          headline: 'Choose a soldier to activate',
          detail: 'Click a highlighted soldier that has not acted this round.',
        },
        {
          prompt: { kind: 'chooseOrder', chooser: 0, soldierId: aldric.id, options: [0, 1] },
          headline: 'Choose which order Aldric executes',
          detail: 'A Punctured Organ allows only one of this soldier’s two orders this activation.',
        },
        {
          prompt: { kind: 'stopBleeding', chooser: 0, soldierId: aldric.id },
          headline: 'Aldric is bleeding — stop it?',
          detail:
            'Stopping bleeding spends this soldier’s reaction. Otherwise they take a Bleeding card at the end of this activation.',
        },
        {
          prompt: {
            kind: 'attack',
            chooser: 0,
            soldierId: aldric.id,
            options: [attackOption('opt-1', [firstEnemy.id])],
          },
          headline: 'Choose an attack for Aldric',
          detail: 'Click or right-click a highlighted enemy on the board to choose the target and attack.',
        },
        {
          prompt: {
            kind: 'attack',
            chooser: 0,
            soldierId: aldric.id,
            options: [attackOption('opt-1', [firstEnemy.id]), attackOption('opt-2', [secondEnemy.id])],
          },
          headline: 'Choose an attack for Aldric',
          detail: 'Click or right-click a highlighted enemy on the board to choose the target and attack.',
        },
        {
          prompt: {
            kind: 'severedArm',
            chooser: 0,
            soldierId: aldric.id,
            options: [{ id: 'drop', label: 'Drop longsword', side: 'right', dropUid: null }],
          },
          headline: 'Aldric’s arm is severed — choose which arm is lost',
          detail: 'Choose which arm is lost; it drops what that arm holds, or releases its grapple.',
        },
        {
          prompt: { kind: 'grapple', chooser: 0, soldierId: aldric.id, options: [] },
          headline: 'Choose a grapple for Aldric',
          detail: 'Click a highlighted enemy on the board to grapple; pick melee or bolas if both apply.',
        },
        {
          prompt: { kind: 'loot', chooser: 0, soldierId: aldric.id, options: [] },
          headline: 'Choose what Aldric loots',
          detail: 'Click a highlighted adjacent tile to choose an item or ammunition pile.',
        },
        {
          prompt: { kind: 'give', chooser: 0, soldierId: aldric.id, options: [] },
          headline: 'Choose what Aldric gives',
          detail: 'Click a highlighted adjacent ally to choose what to give.',
        },
        {
          prompt: {
            kind: 'receiveGive',
            chooser: 0,
            receiverId: aldric.id,
            giverId: bryn.id,
            itemName: 'Longbow',
            options: ['stow', 'draw'],
          },
          headline: 'Aldric receives Longbow',
          detail: "Bryn is giving Longbow. Choose Draw or Stow on the receiver's token.",
        },
      ];

      for (const entry of cases) {
        const status = gameStatusFor(viewFor(state, { screen: 'prompt', prompt: entry.prompt }));
        expect(status.tone, entry.prompt.kind).toBe('act');
        expect(status.kind, entry.prompt.kind).toBe('decision');
        expect(status.badge, entry.prompt.kind).toBe('Your move');
        expect(status.kicker, entry.prompt.kind).toBe('Your decision · Round 1');
        expect(status.headline, entry.prompt.kind).toBe(entry.headline);
        expect(status.detail, entry.prompt.kind).toBe(entry.detail);
        expect(status.announcement, entry.prompt.kind).toContain(entry.headline);
      }
    });

    it('falls back to readable names when a soldier name is blank', () => {
      const state = freshState();
      const soldier = living(state, 0)[0]!;
      state.soldiers = state.soldiers.map((entry) =>
        entry.id === soldier.id ? { ...entry, name: '   ' } : entry,
      );
      const prompt: Prompt = { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [] };
      const status = gameStatusFor(viewFor(state, { screen: 'prompt', prompt }));
      expect(status.headline).toBe('Choose what Soldier loots');
    });
  });

  it('describes playback as resolving with no input needed', () => {
    const status = gameStatusFor(viewFor(freshState(), { screen: 'presenting', round: 2 }));
    expect(status).toMatchObject({
      tone: 'watch',
      kind: 'resolving',
      badge: 'Resolving',
      kicker: 'Resolving · Round 2',
      headline: 'Orders are resolving',
      detail: 'Watch the action — no input needed.',
    });
  });

  describe('online waiting', () => {
    it('names the opponent whose plan is pending by seat', () => {
      const state = freshState();
      const asP1: GameStatus = gameStatusFor(
        viewFor(state, { screen: 'waiting', waitKind: 'opponent-plan', localSeat: 0 }),
      );
      expect(asP1).toMatchObject({
        tone: 'wait',
        kind: 'opponent-plan',
        badge: 'Waiting',
        kicker: 'Planning phase · Round 1',
        headline: 'Waiting for Player 2 to lock their orders',
        detail: 'Your orders are locked. The round starts once both plans are in.',
      });

      const asP2 = gameStatusFor(
        viewFor(state, { screen: 'waiting', waitKind: 'opponent-plan', localSeat: 1 }),
      );
      expect(asP2.headline).toBe('Waiting for Player 1 to lock their orders');
    });

    it('describes an opponent decision generically, without exposing the prompt', () => {
      const state = freshState();
      const status = gameStatusFor(
        viewFor(state, {
          screen: 'waiting',
          waitKind: 'opponent-decision',
          localSeat: 0,
          round: 2,
        }),
      );
      expect(status).toMatchObject({
        tone: 'wait',
        kind: 'opponent-decision',
        badge: 'Waiting',
        kicker: 'Resolving · Round 2',
        headline: 'Waiting for Player 2 to make a decision',
        detail: 'No action needed — play resumes automatically.',
      });
      expect(status.announcement).not.toContain('attack');

      const asP2 = gameStatusFor(
        viewFor(state, {
          screen: 'waiting',
          waitKind: 'opponent-decision',
          localSeat: 1,
        }),
      );
      expect(asP2.headline).toBe('Waiting for Player 1 to make a decision');
    });

    it('uses the pause reason from the notice without repeating the prefix', () => {
      const state = freshState();
      const status = gameStatusFor(
        viewFor(state, {
          screen: 'waiting',
          waitKind: 'paused',
          notice: 'Match paused: Player 2 answered a prompt belonging to Player 1.',
        }),
      );
      expect(status).toMatchObject({
        tone: 'paused',
        kind: 'paused',
        badge: 'Paused',
        kicker: 'Match paused · Round 1',
        headline: 'Match paused',
        detail: 'Player 2 answered a prompt belonging to Player 1.',
      });
      expect(status.announcement).toBe('Paused. Player 2 answered a prompt belonging to Player 1.');

      const bare = gameStatusFor(viewFor(state, { screen: 'waiting', waitKind: 'paused' }));
      expect(bare.detail).toBe('The match cannot continue until this is resolved.');

      const otherNotice = gameStatusFor(
        viewFor(state, { screen: 'waiting', waitKind: 'paused', notice: 'Connection lost' }),
      );
      expect(otherNotice.detail).toBe('Connection lost');
    });

    it('falls back to a generic wait when no reason is known', () => {
      const state = freshState();
      const withNotice = gameStatusFor(
        viewFor(state, { screen: 'waiting', notice: 'Waiting for your opponent to reconnect.' }),
      );
      expect(withNotice).toMatchObject({
        tone: 'wait',
        kind: 'waiting',
        badge: 'Waiting',
        kicker: 'Waiting · Round 1',
        headline: 'Waiting for your opponent to reconnect.',
        detail: 'No action needed — play resumes automatically.',
      });

      const withoutNotice = gameStatusFor(viewFor(state, { screen: 'waiting' }));
      expect(withoutNotice.headline).toBe('Waiting for your opponent…');
    });
  });

  describe('battle over', () => {
    it('names the winner relative to the local seat and honours a concession result', () => {
      const state = freshState();
      state.winner = 0;
      expect(gameStatusFor(viewFor(state, { screen: 'victory' }))).toMatchObject({
        tone: 'over',
        kind: 'over',
        badge: 'Battle over',
        kicker: 'Battle over',
        headline: 'You win',
        detail: 'Return to the main menu to play again.',
      });
      expect(
        gameStatusFor(viewFor(state, { screen: 'victory', localSeat: 1 })).headline,
      ).toBe('Player 1 wins');

      state.winner = 'draw';
      expect(gameStatusFor(viewFor(state, { screen: 'victory' })).headline).toBe(
        'The battle is a draw',
      );

      state.winner = null;
      expect(gameStatusFor(viewFor(state, { screen: 'victory' })).headline).toBe('Battle concluded');

      state.winner = 1;
      expect(
        gameStatusFor(viewFor(state, { screen: 'victory', result: 0 })).headline,
      ).toBe('You win');
    });
  });
});
