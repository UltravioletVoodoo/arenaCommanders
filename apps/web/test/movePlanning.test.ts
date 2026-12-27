import { describe, expect, it } from 'vitest';
import { createGame, movementSpeed, type GameState, type SoldierState } from '@arena/engine';
import {
  executionMoves,
  extendMovePath,
  moveRegions,
  moveRouteFromPath,
  moveRoutes,
  plannedMoveFor,
  shortestMoveRoute,
} from '../src/match/movePlanning';
import {
  DEFAULT_ORDER_DRAFT,
  applyMovePlan,
  createPlanDraft,
  draftToOrder,
  plannedDestinationOf,
  plannedMoveDestinations,
  setMoveDestination,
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

  it('limits a Punctured Organ soldier to one Move order', () => {
    const { state, subject } = openBoard();
    subject.injuries = [{ uid: 'po', kind: 'puncturedOrgan' }];

    const regions = moveRegions(state, subject);
    expect(regions.byTile.get(11)).toBe(1);
    expect(regions.byTile.get(9)).toBeUndefined();
    expect(regions.twoMoves).toEqual([]);
    expect(moveRouteFromPath(subject, [7, 8, 9])).toBeNull();
    expect(shortestMoveRoute(state, subject, 11)?.moves).toBe(1);

    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [{ destination: 11, path: [11] }], 1);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 11, path: [11] });
    expect(draft[subject.id]?.[1]).toBe(DEFAULT_ORDER_DRAFT);
    expect(validateDraft(state, 0, draft).valid).toBe(true);
  });

  it('ignores living soldiers as blockers during planning', () => {
    const { state, subject } = openBoard();
    const blocker = state.soldiers.find((soldier) => soldier.id !== subject.id)!;
    blocker.alive = true;
    blocker.tile = 11;

    const regions = moveRegions(state, subject);
    expect(regions.oneMove).toContain(11);
    expect(regions.oneMove).toContain(10);
    expect(regions.byTile.get(10)).toBe(1);
    expect(regions.twoMoves).toContain(9);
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

  it('offers one Move after a first Break Free while grappled', () => {
    const { state, subject } = openBoard();
    subject.grapple = { kind: 'melee', grapplerId: 'someone' };
    let draft = createPlanDraft(state, 0);
    expect(moveRegions(state, subject, draft).oneMove).toEqual([]);

    draft = setOrderKind(draft, subject.id, 0, 'breakFree');
    const freed = moveRegions(state, subject, draft);
    expect(freed.oneMove).toContain(11);
    expect(freed.oneMove).toContain(10);
    expect(freed.byTile.get(11)).toBe(1);
    // Break Free spends the first order, so only one Move's speed is reachable.
    expect(freed.twoMoves).toEqual([]);
    expect(freed.byTile.get(9)).toBeUndefined();
    expect(shortestMoveRoute(state, subject, 10, draft)?.moves).toBe(1);
    expect(shortestMoveRoute(state, subject, 9, draft)).toBeNull();
  });
});

describe('move routes', () => {
  it('computes only the single shortest single-Move path', () => {
    const { state, subject } = openBoard();
    const routes = moveRoutes(state, subject, 11);
    expect(routes).toHaveLength(1);
    expect(routes[0]).toEqual({
      id: 'route-0',
      moves: 1,
      origin: 12,
      destination: 11,
      tiles: [12, 11],
      legs: [[11]],
    });
  });

  it('splits a two-Move path into legal legs ending on the chosen tile', () => {
    const { state, subject } = openBoard();
    const route = shortestMoveRoute(state, subject, 9);
    expect(route).not.toBeNull();
    expect(route!.moves).toBe(2);
    expect(route!.legs).toHaveLength(2);
    const first = route!.legs[0]!;
    const second = route!.legs[1]!;
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(2);
    expect(second.length).toBeLessThanOrEqual(2);
    expect(route!.origin).toBe(12);
    expect(route!.destination).toBe(9);
    expect(route!.tiles).toEqual([12, ...first, ...second]);
    expect(route!.tiles[route!.tiles.length - 1]).toBe(9);
    const walk = [12, ...first, ...second];
    expect(new Set(walk).size).toBe(walk.length);
    expect(first).toEqual([7, 8]);
    expect(second).toEqual([9]);
    expect(moveRoutes(state, subject, 9)).toEqual([route]);
  });

  it('returns no routes for own or out-of-range tiles, but allows occupied tiles', () => {
    const { state, subject } = openBoard();
    expect(moveRoutes(state, subject, 12)).toEqual([]);
    expect(moveRoutes(state, subject, 11)).toHaveLength(1);
    expect(moveRoutes(state, subject, 11, 0)).toEqual([]);
    expect(moveRoutes(state, subject, 9, 1)).toHaveLength(1);
    const blocker = state.soldiers.find((soldier) => soldier.id !== subject.id)!;
    blocker.alive = true;
    blocker.tile = 11;
    const routes = moveRoutes(state, subject, 11);
    expect(routes).toHaveLength(1);
    expect(routes[0]!.tiles).toEqual([12, 11]);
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

  it('keeps drag previews through another destination and tracks only final destinations (D63)', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    draft = setMoveDestination(draft, 'other', 0, 7, [7]);

    // The path passes through 7 without ending there, so it is legal.
    const accepted = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8] },
      { destination: 9, path: [9] },
    ]);
    expect(accepted[subject.id]?.[0]).toMatchObject({ kind: 'move', tile: 8 });
    expect(accepted[subject.id]?.[1]).toMatchObject({ kind: 'move', tile: 9 });
    expect(plannedDestinationOf(accepted[subject.id])?.tile).toBe(9);
    expect(plannedMoveDestinations(accepted, subject.id).has(7)).toBe(true);
    expect(plannedMoveDestinations(accepted, 'other').has(9)).toBe(true);

    // A preview that ends on another planned destination is still built while
    // dragging; the drop handler uses the final destination to reject it.
    draft = setMoveDestination(draft, 'other', 0, 9, [9]);
    const preview = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8] },
      { destination: 9, path: [9] },
    ]);
    expect(plannedDestinationOf(preview[subject.id])).toEqual({ index: 1, tile: 9 });
    expect(plannedMoveDestinations(draft, subject.id).has(9)).toBe(true);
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
    expect(draft[subject.id]?.[1]).toBe(DEFAULT_ORDER_DRAFT);
    expect(validateDraft(state, 0, draft).errors[subject.id]).toEqual([null, 'Choose an order.']);

    // The vacated slot needs a fresh choice before the plan can lock.
    draft = setOrderKind(draft, subject.id, 1, 'attack');
    expect(validateDraft(state, 0, draft).valid).toBe(true);
  });

  it('writes two Move orders for a two-Move route and sends both paths', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8] },
      { destination: 9, path: [9] },
    ]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'move', tile: 8, path: [7, 8] });
    expect(draft[subject.id]?.[1]).toEqual({ kind: 'move', tile: 9, path: [9] });
    expect(validateDraft(state, 0, draft).valid).toBe(true);

    // Move orders commit their planned path (D52).
    expect(draftToOrder(draft[subject.id]![0])).toEqual({
      kind: 'move',
      tile: 8,
      path: [7, 8],
    });
    expect(draftToOrder(draft[subject.id]![1])).toEqual({
      kind: 'move',
      tile: 9,
      path: [9],
    });
  });

  it('carries each leg’s committed facing into the Move orders', () => {
    const { state, subject } = openBoard();
    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [
      { destination: 8, path: [7, 8], facing: 2 },
      { destination: 9, path: [9], facing: 3 },
    ]);
    expect(draft[subject.id]?.[0]).toEqual({
      kind: 'move',
      tile: 8,
      path: [7, 8],
      facing: 2,
    });
    expect(draftToOrder(draft[subject.id]![1])).toEqual({
      kind: 'move',
      tile: 9,
      path: [9],
      facing: 3,
    });
  });
});

describe('dragged move paths', () => {
  it('extends a dragged path tile by tile, caps it, and bridges pointer jumps', () => {
    const path = extendMovePath(12, [], 11, 4);
    expect(path).toEqual([11]);
    expect(extendMovePath(12, path, 11, 4)).toBe(path);

    const undone = extendMovePath(12, path, 12, 4);
    expect(undone).toEqual([]);

    const bridged = extendMovePath(12, [], 9, 4);
    expect(bridged).toEqual([7, 8, 9]);
    const capped = extendMovePath(12, [], 9, 2);
    expect(capped).toEqual([7, 8]);
    expect(extendMovePath(12, capped, 9, 2)).toBe(capped);
    expect(extendMovePath(12, [], 11, 0)).toEqual([]);
    expect(extendMovePath(12, [], 12, 4)).toEqual([]);
  });

  it('undoes dragged path segments when the drag travels backwards', () => {
    // Up then down over the origin leaves no move.
    let path = extendMovePath(12, [], 11, 4);
    expect(path).toEqual([11]);
    path = extendMovePath(12, path, 12, 4);
    expect(path).toEqual([]);

    // Backtracking one tile at a time peels the path back.
    path = extendMovePath(12, [], 9, 4);
    expect(path).toEqual([7, 8, 9]);
    expect(extendMovePath(12, path, 8, 4)).toEqual([7, 8]);
    expect(extendMovePath(12, [7, 8], 7, 4)).toEqual([7]);
    expect(extendMovePath(12, [7], 12, 4)).toEqual([]);

    // A fast pointer jump backwards undoes every segment it crosses.
    expect(extendMovePath(12, [7, 8, 9], 7, 4)).toEqual([7]);
    expect(extendMovePath(12, [7, 8, 9], 12, 4)).toEqual([]);

    // A full path can still be shortened, and branching after undoing works.
    const capped = extendMovePath(12, [], 9, 2);
    expect(extendMovePath(12, capped, 7, 2)).toEqual([7]);
    expect(extendMovePath(12, [11], 12, 4)).toEqual([]);
    expect(extendMovePath(12, [], 13, 4)).toEqual([13]);
  });

  it('builds one- and two-Move routes from the exact dragged path', () => {
    const { subject } = openBoard();
    expect(moveRouteFromPath(subject, [11, 10])).toEqual({
      id: 'route-0',
      moves: 1,
      origin: 12,
      destination: 10,
      tiles: [12, 11, 10],
      legs: [[11, 10]],
    });
    expect(moveRouteFromPath(subject, [7, 8, 9])).toEqual({
      id: 'route-0',
      moves: 2,
      origin: 12,
      destination: 9,
      tiles: [12, 7, 8, 9],
      legs: [[7, 8], [9]],
    });
    expect(moveRouteFromPath(subject, [])).toBeNull();
    expect(moveRouteFromPath(subject, [7, 8, 9, 14, 13])).toBeNull();

    subject.grapple = { kind: 'melee', grapplerId: 'someone' };
    expect(moveRouteFromPath(subject, [11])).toBeNull();
  });

  it('plans a dragged Move and shortest route after a first Break Free', () => {
    const { state, subject } = openBoard();
    subject.grapple = { kind: 'melee', grapplerId: 'someone' };
    let draft = setOrderKind(createPlanDraft(state, 0), subject.id, 0, 'breakFree');

    const route = moveRouteFromPath(subject, [11, 10], draft);
    expect(route).toEqual({
      id: 'route-0',
      moves: 1,
      origin: 12,
      destination: 10,
      tiles: [12, 11, 10],
      legs: [[11, 10]],
    });
    // Only one Move order remains after Break Free, so longer paths are rejected.
    expect(moveRouteFromPath(subject, [7, 8, 9], draft)).toBeNull();

    draft = applyMovePlan(draft, subject.id, [{ destination: 10, path: [11, 10] }]);
    expect(draft[subject.id]?.[0]).toEqual({ kind: 'breakFree' });
    expect(draft[subject.id]?.[1]).toEqual({ kind: 'move', tile: 10, path: [11, 10] });
    expect(validateDraft(state, 0, draft).valid).toBe(true);

    const planned = plannedMoveFor(state, subject, draft);
    expect(planned?.destination).toBe(10);
    expect(planned?.route?.tiles).toEqual([12, 11, 10]);

    // Without a first Break Free a grappled Move stays a no-op preview.
    let stale = setOrderKind(createPlanDraft(state, 0), subject.id, 0, 'loot');
    stale = setMoveDestination(stale, subject.id, 1, 11, [11]);
    expect(plannedMoveFor(state, subject, stale)).toBeNull();
  });

  it('keeps a circuitous dragged path instead of falling back to the shortest route', () => {
    const { state, subject } = openBoard();
    const dragged = [11, 12, 13, 14];
    const route = moveRouteFromPath(subject, dragged)!;
    expect(route.tiles).toEqual([12, ...dragged]);

    let draft = createPlanDraft(state, 0);
    draft = applyMovePlan(draft, subject.id, [
      { destination: route.destination, path: dragged, facing: 3 },
    ]);
    expect(draft[subject.id]?.[0]).toEqual({
      kind: 'move',
      tile: 14,
      path: dragged,
      facing: 3,
    });
  });
});

describe('committed move previews during execution', () => {
  it('builds remaining routes and final facings from locked orders', () => {
    const { state, subject } = openBoard();
    state.phase = 'execution';
    subject.orders = [
      { kind: 'move', tile: 8, path: [7, 8], facing: 2 },
      { kind: 'move', tile: 9, path: [9], facing: 0 },
    ];

    expect(executionMoves(state, 0)).toEqual([
      {
        soldierId: subject.id,
        route: {
          id: 'route-0',
          moves: 2,
          origin: 12,
          destination: 9,
          tiles: [12, 7, 8, 9],
          legs: [[7, 8], [9]],
        },
        facing: 0,
        facingTile: 9,
      },
    ]);
  });

  it('keeps a zero-step rotation as a facing preview and ignores non-Move orders', () => {
    const { state, subject } = openBoard();
    state.phase = 'execution';
    subject.orders = [
      { kind: 'move', tile: 12, path: [], facing: 4 },
      { kind: 'attack' },
    ];
    expect(executionMoves(state, 0)).toEqual([
      {
        soldierId: subject.id,
        route: {
          id: 'route-0',
          moves: 1,
          origin: 12,
          destination: 12,
          tiles: [12],
          legs: [[]],
        },
        facing: 4,
        facingTile: 12,
      },
    ]);

    subject.orders = [{ kind: 'attack' }, { kind: 'attack' }];
    expect(executionMoves(state, 0)).toEqual([]);
  });

  it('trims a Move already underway to its remaining steps and appends later Moves', () => {
    const { state, subject } = openBoard();
    state.phase = 'execution';
    subject.actedThisRound = true;
    subject.tile = 7;
    subject.orders = [
      { kind: 'move', tile: 8, path: [7, 8], facing: 2 },
      { kind: 'move', tile: 9, path: [9], facing: 0 },
    ];
    state.activeSoldierId = subject.id;
    state.stack = [
      { kind: 'activation', soldierId: subject.id, stage: 'executing', queue: [0, 1], idx: 0 },
      {
        kind: 'move',
        soldierId: subject.id,
        destination: 8,
        facing: 2,
        stage: 'afterTriggers',
        steps: [7, 8],
        index: 1,
        nextTile: 8,
      },
    ];

    expect(executionMoves(state, 0)).toEqual([
      {
        soldierId: subject.id,
        route: {
          id: 'route-0',
          moves: 2,
          origin: 7,
          destination: 9,
          tiles: [7, 8, 9],
          legs: [[8], [9]],
        },
        facing: 0,
        facingTile: 9,
      },
    ]);
  });

  it('drops Move previews once the activation has completed or the phase is not execution', () => {
    const { state, subject } = openBoard();
    subject.orders = [
      { kind: 'move', tile: 11, path: [11], facing: 0 },
      { kind: 'attack' },
    ];
    expect(executionMoves(state, 0)).toEqual([]);

    state.phase = 'execution';
    subject.actedThisRound = true;
    expect(executionMoves(state, 0)).toEqual([]);
  });

  it('reveals committed Moves only to their owner or after activation (D20)', () => {
    const { state, subject } = openBoard();
    state.phase = 'execution';
    const enemy = state.soldiers.find((soldier) => soldier.owner === 1)!;
    enemy.alive = true;
    enemy.tile = 4;
    enemy.orders = [
      { kind: 'move', tile: 11, path: [11], facing: 1 },
      { kind: 'attack' },
    ];

    expect(executionMoves(state, 0)).toEqual([]);
    expect(executionMoves(state, 1)).toHaveLength(1);

    enemy.actedThisRound = true;
    state.activeSoldierId = enemy.id;
    state.stack = [
      { kind: 'activation', soldierId: enemy.id, stage: 'executing', queue: [0, 1], idx: 0 },
    ];
    expect(executionMoves(state, 0)).toHaveLength(1);

    subject.orders = [
      { kind: 'move', tile: 11, path: [11], facing: 5 },
      { kind: 'attack' },
    ];
    expect(executionMoves(state, 0).map((plan) => plan.soldierId)).toEqual([
      subject.id,
      enemy.id,
    ]);
  });
});
