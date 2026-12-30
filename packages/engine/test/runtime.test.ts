import { describe, expect, it, vi } from 'vitest';
import {
  NORTH,
  SOUTH,
  withEventObserver,
  rollValue,
  topTask,
  replaceTop,
  pushTask,
  emit,
  cleanupGrapples,
  killSoldier,
  placeReceivedItem,
  finishThrown,
  makeWeapon,
  makeTool,
  UNARMORED,
  wear,
  type GameEvent,
  type GameState,
  type Task,
} from '../src/index';
import { blankGame, newGame, place } from './helpers';

describe('engine runtime helpers', () => {
  it('rolls deterministic values and advances the RNG cursor', () => {
    const state = blankGame(123);
    const first = rollValue(state, 20);
    const cursorAfterFirst = state.cursor;
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(20);
    expect(cursorAfterFirst).toBe(1);
    const state2 = blankGame(123);
    expect(rollValue(state2, 20)).toBe(first);
  });

  it('observes events in order, restores observers when nested or throwing', () => {
    const state = blankGame(1);
    state.events = [];
    const outer: string[] = [];
    const inner: string[] = [];
    const outerObserver = (event: GameEvent) => outer.push(event.type);
    const innerObserver = (event: GameEvent) => inner.push(event.type);
    withEventObserver(outerObserver, () => {
      emit(state, { type: 'outerOne' });
      withEventObserver(innerObserver, () => {
        emit(state, { type: 'innerOne' });
      });
      emit(state, { type: 'outerTwo' });
      expect(() => {
        withEventObserver(
          () => {
            throw new Error('observer failed');
          },
          () => {
            emit(state, { type: 'nestedThrow' });
          },
        );
      }).toThrow('observer failed');
      emit(state, { type: 'outerThree' });
    });
    emit(state, { type: 'unobserved' });
    expect(outer).toEqual(['outerOne', 'outerTwo', 'outerThree']);
    expect(inner).toEqual(['innerOne']);
    expect(state.events.map((e) => e.type)).toEqual([
      'outerOne',
      'innerOne',
      'outerTwo',
      'nestedThrow',
      'outerThree',
      'unobserved',
    ]);
  });

  it('throws on an empty stack and supports top/replace/push helpers', () => {
    const state = blankGame();
    expect(() => topTask(state)).toThrow(/No active task/);
    const first: Task = { kind: 'activation', soldierId: 'p1-s1', stage: 'init', queue: [], idx: 0 };
    const second: Task = { kind: 'executeOrder', soldierId: 'p1-s1', order: { kind: 'attack' }, stage: 'init' };
    pushTask(state, first);
    expect(topTask(state)).toBe(first);
    replaceTop(state, second);
    expect(state.stack).toEqual([second]);
  });

  it('drops melee grapples whose grappler is dead or no longer adjacent', () => {
    const state = blankGame();
    const victim = place(state, 'p2-s1', 11, { grapple: { kind: 'melee', grapplerId: 'p1-s1' } });
    const grappler = place(state, 'p1-s1', 10);
    cleanupGrapples(state);
    expect(victim.grapple).not.toBeNull();

    // Bolas grapples are not adjacency-based.
    const bolasVictim = place(state, 'p2-s2', 12, {
      grapple: { kind: 'bolas', bolas: makeTool('b', 'bolas') },
    });
    cleanupGrapples(state);
    expect(bolasVictim.grapple).not.toBeNull();

    // Move the grappler away: the melee grapple ends and emits an event.
    grappler.tile = 1;
    cleanupGrapples(state);
    expect(victim.grapple).toBeNull();
    expect(state.events.some((e) => e.type === 'grappleEnded' && e.targetId === victim.id)).toBe(true);

    // A dead grappler also releases the victim.
    const victim2 = place(state, 'p2-s3', 11, { grapple: { kind: 'melee', grapplerId: 'p1-s2' } });
    const deadGrappler = place(state, 'p1-s2', 12);
    deadGrappler.alive = false;
    cleanupGrapples(state);
    expect(victim2.grapple).toBeNull();
  });

  it('kills soldiers, drops bolas, releases grapple victims, and ignores repeat deaths', () => {
    const state = newGame();
    const victim = state.soldiers.find((s) => s.id === 'p2-s1')!;
    victim.alive = true;
    victim.tile = 11;
    victim.bleedingFromRound = 1;
    victim.reactionAvailable = true;
    const sword = makeWeapon('v-sword', 'longsword');
    const shield = makeTool('v-shield', 'shield');
    victim.held = [sword];
    victim.stowed = [shield];
    victim.ammo = { arrow: 3, bullet: 2 };
    const bolas = makeTool('b', 'bolas');
    victim.grapple = { kind: 'bolas', bolas };
    const heldVictim = state.soldiers.find((s) => s.id === 'p2-s2')!;
    heldVictim.alive = true;
    heldVictim.grapple = { kind: 'melee', grapplerId: victim.id };
    const killer = state.soldiers.find((s) => s.id === 'p1-s1')!;
    killer.alive = true;

    killSoldier(state, victim, 'test');
    expect(victim.alive).toBe(false);
    expect(victim.bleedingFromRound).toBeNull();
    expect(victim.reactionAvailable).toBe(false);
    expect(victim.grapple).toBeNull();
    expect(victim.held).toEqual([]);
    expect(victim.stowed).toEqual([]);
    expect(victim.ammo).toEqual({ arrow: 0, bullet: 0 });
    expect(state.groundItems).toEqual(
      expect.arrayContaining([
        { tile: 11, item: bolas },
        { tile: 11, item: sword },
        { tile: 11, item: shield },
      ]),
    );
    expect(state.groundAmmo).toEqual(
      expect.arrayContaining([
        { tile: 11, ammo: 'arrow', count: 3 },
        { tile: 11, ammo: 'bullet', count: 2 },
      ]),
    );
    expect(heldVictim.grapple).toBeNull();
    expect(state.events.filter((e) => e.type === 'death')).toHaveLength(1);
    expect(state.events.some((e) => e.type === 'itemDropped')).toBe(true);
    expect(state.events.some((e) => e.type === 'grappleEnded' && e.targetId === heldVictim.id)).toBe(true);

    // Killing an already dead soldier is a no-op.
    killSoldier(state, victim);
    expect(state.events.filter((e) => e.type === 'death')).toHaveLength(1);

    // A melee grapple held by the victim is also ended.
    const victim3 = state.soldiers.find((s) => s.id === 'p2-s3')!;
    victim3.alive = true;
    victim3.grapple = { kind: 'melee', grapplerId: 'p1-s2' };
    const victim4 = state.soldiers.find((s) => s.id === 'p2-s4')!;
    victim4.alive = true;
    victim4.grapple = { kind: 'melee', grapplerId: victim3.id };
    killSoldier(state, victim3);
    expect(victim4.grapple).toBeNull();
  });

  it('places received items into hands when possible and stows otherwise', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, { held: [], stowed: [], armor: UNARMORED });
    const sword = makeWeapon('sw', 'longsword');
    expect(placeReceivedItem(state, soldier, sword, 'draw')).toBe('draw');
    expect(soldier.held).toEqual([sword]);

    const shield = makeTool('sh', 'shield');
    expect(placeReceivedItem(state, soldier, shield, 'stow')).toBe('stow');
    expect(soldier.stowed).toEqual([shield]);

    // With both hands full, a draw request falls back to stowing.
    const soldier2 = place(state, 'p1-s2', 5, {
      held: [makeWeapon('a', 'axe'), makeTool('b', 'shield')],
      stowed: [],
    });
    const dagger = makeWeapon('d', 'dagger');
    expect(placeReceivedItem(state, soldier2, dagger, 'draw')).toBe('stow');
    expect(soldier2.stowed).toEqual([dagger]);

    // A two-handed weapon cannot be drawn alongside a held item.
    const soldier3 = place(state, 'p1-s3', 10, { held: [makeWeapon('d2', 'dagger')], stowed: [] });
    const spear = makeWeapon('sp', 'spear');
    expect(placeReceivedItem(state, soldier3, spear, 'draw')).toBe('stow');
  });

  it('lands thrown weapons only when a landing tile is set', () => {
    const state = blankGame();
    const task = {
      kind: 'attackRoll' as const,
      attackerId: 'p1-s1',
      intendedTargetId: 'p2-s1',
      profile: ({} as unknown) as never,
      blockers: [],
      isFlurryAttack: false,
      stage: 'done' as const,
      actualTargetId: 'p2-s1',
      defense: 'none' as const,
      thrownItem: null,
      landingTile: null,
    };
    finishThrown(state, task);
    expect(state.groundItems).toHaveLength(0);

    const axe = makeWeapon('ax', 'axe');
    finishThrown(state, { ...task, thrownItem: axe, landingTile: null });
    expect(state.groundItems).toHaveLength(0);

    finishThrown(state, { ...task, thrownItem: axe, landingTile: 11 });
    expect(state.groundItems).toEqual([{ tile: 11, item: axe }]);
    expect(state.events.some((e) => e.type === 'weaponLanded')).toBe(true);
  });
});
