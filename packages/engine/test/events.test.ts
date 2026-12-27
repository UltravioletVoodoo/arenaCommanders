import { describe, expect, it } from 'vitest';
import {
  DEATH_THRESHOLDS,
  stepInjury,
  withEventObserver,
  type GameEvent,
} from '../src/index';
import { autoResolve, lockBoth, newGame } from './helpers';

describe('event observation', () => {
  it('reports every emitted event in order with the live state at that moment', () => {
    const state = newGame([], [], 7);
    const seen: Array<{ event: GameEvent; eventCount: number; living: number }> = [];
    withEventObserver((event, live) => {
      seen.push({
        event,
        eventCount: live.events.length,
        living: live.soldiers.filter((soldier) => soldier.alive).length,
      });
    }, () => {
      lockBoth(state);
      autoResolve(state);
    });

    // gameStart was emitted when the game was created, before observation.
    const emitted = state.events.slice(1);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.map((entry) => entry.event)).toEqual(emitted);
    for (const [index, entry] of seen.entries()) {
      expect(entry.eventCount).toBe(index + 2);
      expect(entry.living).toBe(8);
    }
  });

  it('does not change rules, RNG, or the event stream', () => {
    const observed = newGame([], [], 11);
    const quiet = newGame([], [], 11);
    withEventObserver(() => {}, () => {
      lockBoth(observed);
      autoResolve(observed);
    });
    lockBoth(quiet);
    autoResolve(quiet);

    expect(observed.events.map((event) => event.type)).toEqual(
      quiet.events.map((event) => event.type),
    );
    expect(observed.cursor).toBe(quiet.cursor);
    expect(observed.round).toBe(quiet.round);
    expect(observed.soldiers.map((soldier) => [soldier.id, soldier.tile, soldier.alive])).toEqual(
      quiet.soldiers.map((soldier) => [soldier.id, soldier.tile, soldier.alive]),
    );
  });

  it('marks a lethal injury event so sound can leave the death event to voice it', () => {
    const state = newGame([], [], 3);
    const target = state.soldiers.find((soldier) => soldier.id === 'p2-s1')!;
    target.injuries = Array.from({ length: DEATH_THRESHOLDS.minor - 1 }, (_, i) => ({
      uid: `inj-fill-${i}`,
      kind: 'fleshWound' as const,
    }));
    const seen: GameEvent[] = [];
    withEventObserver(
      (event) => {
        if (event.type === 'injury' || event.type === 'death') seen.push(event);
      },
      () => {
        stepInjury(state, {
          kind: 'injury',
          targetId: target.id,
          damageType: 'slashing',
          severity: 1,
          stage: 'apply',
        });
      },
    );
    expect(seen.map((event) => event.type)).toEqual(['injury', 'death']);
    expect(seen[0]?.lethal).toBe(true);
    expect(seen[1]).toMatchObject({ type: 'death', soldierId: target.id, cause: 'injury' });
    expect(target.alive).toBe(false);
  });

  it('restores the previous observer after a nested scope', () => {
    const state = newGame([], [], 5);
    const outer: string[] = [];
    const inner: string[] = [];
    withEventObserver((event) => outer.push(event.type), () => {
      withEventObserver((event) => inner.push(event.type), () => {
        lockBoth(state);
      });
      autoResolve(state);
    });
    expect(inner.length).toBeGreaterThan(0);
    expect(outer.length).toBeGreaterThan(0);
    expect(inner).not.toEqual(outer);
    expect(outer).not.toContain('ordersSet');
  });
});
