import { describe, expect, it } from 'vitest';
import { createGame, movementSpeed, type GameState, type SoldierState } from '@arena/engine';
import { moveRegions, moveRoutes } from '../src/match/movePlanning';
import {
  DO_NOTHING_DRAFT,
  applyMovePlan,
  createPlanDraft,
  draftToOrder,
  setOrderKind,
  validateDraft,
} from '../src/match/planning';
import { makeSetups } from '../src/match/presets';

/** Open board with one speed-2 subject (heavy armour) at tile 12. */
function openBoard(): { state: GameState; subject: SoldierState } {
  const state = createGame(makeSetups('men-at-arms', 'archers'), 1);
  const subject = state.soldiers[0]!;
  for (const other of state.soldiers) {
    if (other.id !== subject.id) other.alive = false;
  }
  subject.alive = true;
  subject.tile = 12;
  subject.facing = 3;
  subject.held = [];
  subject.stowed = [];
  subject.ammo = { arrow: 0, bullet: 0 };
  subject.armor = [{ id: 'fullPlate', damage: 0 }];
  subject.injuries = [];
  subject.grapple = null;
  return { state, subject };
}

describe('move regions', () => {
  it('separates tiles reachable in one Move from those needing two Moves', () => {
    const { state, subject } = openBoard();
    expect(movementSpeed(subject)).toBe(2);

    const regions = moveRegions(state, subject);
    expect(regions.speed).toBe(2);
    expect(regions.oneMove).toContain(11);
    expect(regions.oneMove).toContain(10);
    expect(regions.twoMoves).toContain(9);
    expect(regions.byTile.get(11)).toBe(1);
    expect(regions.byTile.get(10)).toBe(1);
    expect(regions.byTile.get(9)).toBe(2);
    expect(regions.byTile.get(12)).toBeUndefined();
    expect(regions.oneMove.filter((tile) => regions.twoMoves.includes(tile))).toEqual([]);
  });

  it('treats every living soldier as blocking and recomputes reach', () => {
    const { state, subject } = openBoard();
    const blocker = state.soldiers.find((soldier) => soldier.id !== subject.id)!;
    blocker.alive = true;
    blocker.tile = 11;

    const regions = moveRegions(state, subject);
    expect(regions.oneMove).not.toContain(11);
    expect(regions.oneMove).not.toContain(10);
    expect(regions.byTile.get(10)).toBe(2);
  });

  it('offers no movement while grappled or with zero speed', () => {
    const { state, subject } = openBoard();
    subject.grapple = { kind: 'melee', grapplerId: 'someone' };
    const grappled = moveRegions(state, subject);
    expect(grappled.oneMove).toEqual([]);
    expect(grappled.twoMoves).toEqual([]);

    subject.grapple = null;
    subject.injuries = [
      { uid: 'leg-1', kind: 'brokenLeg' },
      { uid: 'leg-2', kind: 'brokenLeg' },
    ];
    const immobile = moveRegions(state, subject);
    expect(immobile.speed).toBe(0);
    expect(immobile.byTile.size).toBe(0);

    subject.alive = false;
    const dead = moveRegions(state, subject);
    expect(dead.speed).toBe(0);
    expect(dead.oneMove).toEqual([]);
    expect(dead.twoMoves).toEqual([]);
  });
});

describe('move routes', () => {
  it('enumerates alternative single-Move paths with the shortest first', () => {
    const { state, subject } = openBoard();
    const routes = moveRoutes(state, subject, 11);
    expect(routes.map((route) => [...route.legs[0]!])).toEqual([[11], [6, 11], [17, 11]]);
    expect(routes.every((route) => route.moves === 1)).toBe(true);
    expect(routes.every((route) => route.legs.length === 1)).toBe(true);
    expect(routes[0]?.tiles).toEqual([12, 11]);
  });

  it('splits a two-Move path into legal legs ending on the chosen tile', () => {
    const { state, subject } = openBoard();
    const routes = moveRoutes(state, subject, 9);
    expect(routes.length).toBeGreaterThan(1);
    const lengths: number[] = [];
    for (const route of routes) {
      expect(route.moves).toBe(2);
      expect(route.legs).toHaveLength(2);
      const first = route.legs[0]!;
      const second = route.legs[1]!;
      expect(first.length).toBeGreaterThan(0);
      expect(second.length).toBeGreaterThan(0);
      expect(first.length).toBeLessThanOrEqual(2);
      expect(second.length).toBeLessThanOrEqual(2);
      expect(route.origin).toBe(12);
      expect(route.destination).toBe(9);
      expect(route.tiles[0]).toBe(12);
      expect(route.tiles[route.tiles.length - 1]).toBe(9);
      const walk = [12, ...first, ...second];
      expect(new Set(walk).size).toBe(walk.length);
      lengths.push(route.tiles.length - 1);
    }
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  });

  it('returns no routes for occupied, own, or out-of-range tiles', () => {
    const { state, subject } = openBoard();
    expect(moveRoutes(state, subject, 12)).toEqual([]);
    expect(moveRoutes(state, subject, 11)).toHaveLength(3);
    expect(moveRoutes(state, subject, 11, 0)).toEqual([]);
    expect(moveRoutes(state, subject, 9, 1)).toHaveLength(1);
    const blocker = state.soldiers.find((soldier) => soldier.id !== subject.id)!;
    blocker.alive = true;
    blocker.tile = 11;
    expect(moveRoutes(state, subject, 11)).toEqual([]);
  });
});

describe('applying move plans to the draft', () => {
  it('sets one Move order while preserving a non-Move order', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    expect(applyMovePlan(draft, subject.id, [])).toBe(draft);
    draft = setOrderKind(draft, subject.id, 1, 'attack');
    draft = applyMovePlan(draft, subject.id, [{ destination: 11, path: [11] }]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 11, path: [11] });
    expect(draft[subject.id]?.[1]).toEqual({ kind: 'attack' });

    // Updating the destination keeps the other slot intact.
    draft = applyMovePlan(draft, subject.id, [{ destination: 10, path: [11, 10] }]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 10, path: [11, 10] });
    expect(draft[subject.id]?.[1]).toEqual({ kind: 'attack' });

    // A second Move slot can be updated when the first slot is not a Move.
    let other = createPlanDraft(state, 0);
    other = applyMovePlan(other, subject.id, [{ destination: 11, path: [11] }]);
    other = setOrderKind(other, subject.id, 1, 'attack');
    other = setOrderKind(other, subject.id, 0, 'loot');
    other = setOrderKind(other, subject.id, 1, 'move');
    other = applyMovePlan(other, subject.id, [{ destination: 10, path: [11, 10] }]);
    expect(other[subject.id]?.[0]).toEqual({ kind: 'loot' });
    expect(other[subject.id]?.[1]).toEqual({ kind: 'move', tile: 10, path: [11, 10] });
  });

  it('clears a stale second Move when a single Move is chosen', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8] },
      { destination: 9, path: [9] },
    ]);
    expect(draft[subject.id]?.[0]?.kind).toBe('move');
    expect(draft[subject.id]?.[1]?.kind).toBe('move');

    draft = applyMovePlan(draft, subject.id, [{ destination: 11, path: [11] }]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 11, path: [11] });
    expect(draft[subject.id]?.[1]).toBe(DO_NOTHING_DRAFT);
    expect(validateDraft(state, 0, draft).valid).toBe(true);
  });

  it('writes two Move orders for a two-Move route and previews paths separately', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8] },
      { destination: 9, path: [9] },
    ]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 8, path: [7, 8] });
    expect(draft[subject.id]?.[1]).toEqual({ kind: 'move', tile: 9, path: [9] });
    expect(validateDraft(state, 0, draft).valid).toBe(true);

    // Engine orders still carry only the destination (D10, D44, D48).
    expect(draftToOrder(draft[subject.id]![0])).toEqual({ kind: 'move', tile: 8 });
    expect(draftToOrder(draft[subject.id]![1])).toEqual({ kind: 'move', tile: 9 });
  });
});
