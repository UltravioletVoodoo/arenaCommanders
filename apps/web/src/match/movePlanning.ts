import {
  livingSoldiers,
  movementSpeed,
  neighbours,
  orderCapacity,
  shortestPath,
  type Direction,
  type GameState,
  type Order,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import type { DraftOrder, DraftPair, PlanDraft } from './planning';
import { plannedMoveOrders } from './planning';

export type MoveCount = 1 | 2;

/**
 * Planning context accepted by movement helpers: the full draft, one
 * soldier's draft pair, or a single first-order draft. A grappled soldier can
 * only move when the first order is Break Free (D30).
 */
export type MovePlanContext =
  | PlanDraft
  | DraftPair
  | Pick<DraftOrder, 'kind'>
  | undefined;

function firstOrderFromContext(
  soldierId: string,
  context: MovePlanContext,
): Pick<DraftOrder, 'kind'> | undefined {
  if (context === undefined) return undefined;
  if (Array.isArray(context)) return (context as DraftPair)[0];
  if ('kind' in context) return context as Pick<DraftOrder, 'kind'>;
  return (context as PlanDraft)[soldierId]?.[0];
}

export interface MoveRegions {
  readonly speed: number;
  /** Empty tiles reachable with a single Move order. */
  readonly oneMove: readonly TileId[];
  /** Empty tiles reachable only by spending both Move orders. */
  readonly twoMoves: readonly TileId[];
  readonly byTile: ReadonlyMap<TileId, MoveCount>;
}

export interface MoveRoute {
  readonly id: string;
  readonly moves: MoveCount;
  readonly origin: TileId;
  readonly destination: TileId;
  /** Full walk including the origin tile at index 0 and the destination last. */
  readonly tiles: readonly TileId[];
  /** One leg for a single Move, two legs for two Moves; each excludes its origin. */
  readonly legs: readonly (readonly TileId[])[];
}

function emptyRegions(speed: number): MoveRegions {
  return { speed, oneMove: [], twoMoves: [], byTile: new Map() };
}

/**
 * Tiles a soldier can reach in one Move order and in two consecutive Move
 * orders. Other living soldiers do not block planning because they may move
 * out of the way before the order is realized; a grappled soldier cannot move
 * at all unless the first planned order is Break Free (D30, D48).
 */
export function moveRegions(
  _state: GameState,
  soldier: SoldierState,
  context?: MovePlanContext,
): MoveRegions {
  const speed = movementSpeed(soldier);
  if (!soldier.alive || speed <= 0) return emptyRegions(speed);
  const orders = plannedMoveOrders(soldier, firstOrderFromContext(soldier.id, context));
  if (orders === 0) return emptyRegions(speed);

  // A Punctured Organ soldier has only one order, so at most one Move order.
  const budget = speed * orders;
  const bestDepth = new Map<TileId, number>();
  bestDepth.set(soldier.tile, 0);
  const queue: TileId[] = [soldier.tile];

  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    const depth = bestDepth.get(current)!;
    if (depth >= budget) continue;
    for (const next of neighbours(current)) {
      if (bestDepth.has(next)) continue;
      bestDepth.set(next, depth + 1);
      queue.push(next);
    }
  }

  const oneMove: TileId[] = [];
  const twoMoves: TileId[] = [];
  const byTile = new Map<TileId, MoveCount>();
  for (const [tile, depth] of bestDepth) {
    if (tile === soldier.tile || depth === 0) continue;
    if (depth <= speed) {
      oneMove.push(tile);
      byTile.set(tile, 1);
    } else if (depth <= budget) {
      twoMoves.push(tile);
      byTile.set(tile, 2);
    }
  }
  oneMove.sort((a, b) => a - b);
  twoMoves.sort((a, b) => a - b);
  return { speed, oneMove, twoMoves, byTile };
}

function buildRoute(
  moves: MoveCount,
  speed: number,
  origin: TileId,
  steps: readonly TileId[],
): MoveRoute {
  const destination = steps[steps.length - 1]!;
  let legs: readonly (readonly TileId[])[];
  if (moves === 1) {
    legs = [[...steps]];
  } else {
    // The destination needs more than one Move's speed, so steps.length > speed.
    // Spend the first Move at full speed, then the remaining walk fits the second.
    const split = Math.min(speed, steps.length - 1);
    legs = [[...steps.slice(0, split)], [...steps.slice(split)]];
  }
  return {
    id: 'route-0',
    moves,
    origin,
    destination,
    tiles: [origin, ...steps],
    legs,
  };
}

/**
 * The single shortest route for the selected destination (D52). A route fits
 * one Move's speed, or two legs of at most one Move's speed when the
 * destination needs both Move orders. No alternative routes are generated.
 */
export function shortestMoveRoute(
  state: GameState,
  soldier: SoldierState,
  destination: TileId,
  context?: MovePlanContext,
): MoveRoute | null {
  const regions = moveRegions(state, soldier, context);
  const moves = regions.byTile.get(destination);
  if (moves === undefined) return null;

  const speed = regions.speed;
  const budget = moves === 1 ? speed : speed * orderCapacity(soldier);
  const path = shortestPath(state, soldier, destination, budget);
  if (path.endTile !== destination) return null;
  return buildRoute(moves, speed, soldier.tile, path.steps);
}

/**
 * Single-element list kept for callers that render a route collection. It
 * contains only the computed shortest route.
 */
export function moveRoutes(
  state: GameState,
  soldier: SoldierState,
  destination: TileId,
  maxOptionsOrContext: number | MovePlanContext = 1,
  context?: MovePlanContext,
): MoveRoute[] {
  const maxOptions = typeof maxOptionsOrContext === 'number' ? maxOptionsOrContext : 1;
  const moveContext =
    typeof maxOptionsOrContext === 'number' ? context : maxOptionsOrContext;
  if (maxOptions <= 0) return [];
  const route = shortestMoveRoute(state, soldier, destination, moveContext);
  return route ? [route] : [];
}

function routeFromLegs(
  soldier: SoldierState,
  destination: TileId,
  legs: readonly (readonly TileId[])[],
): MoveRoute {
  const tiles: TileId[] = [soldier.tile];
  for (const leg of legs) tiles.push(...leg);
  return {
    id: 'route-0',
    moves: legs.length > 1 ? 2 : 1,
    origin: soldier.tile,
    destination,
    tiles,
    legs,
  };
}

/** Steps along the shortest unblocked tile chain from `from` to `to`, excluding `from`. */
function tilePathBetween(from: TileId, to: TileId): TileId[] | null {
  if (from === to) return [];
  const previous = new Map<TileId, TileId | null>();
  previous.set(from, null);
  const queue: TileId[] = [from];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    for (const next of neighbours(current)) {
      if (previous.has(next)) continue;
      previous.set(next, current);
      if (next === to) {
        const steps: TileId[] = [];
        let cursor: TileId | null = to;
        while (cursor !== null && cursor !== from) {
          steps.push(cursor);
          cursor = previous.get(cursor) ?? null;
        }
        steps.reverse();
        return steps;
      }
      queue.push(next);
    }
  }
  return null;
}

/**
 * Extend a dragged movement path to the tile now under the pointer. Moving
 * backwards along the dragged path, or back onto the origin, undoes that
 * segment instead of walking it again. Otherwise adjacent pointer tiles append
 * directly; a fast pointer jump is bridged by the shortest tile chain between
 * the two tiles. The full walk is capped at `maxSteps`.
 */
export function extendMovePath(
  origin: TileId,
  path: readonly TileId[],
  next: TileId,
  maxSteps: number,
): readonly TileId[] {
  if (maxSteps <= 0) return path;
  if (next === origin) return path.length === 0 ? path : [];
  const existing = path.indexOf(next);
  if (existing !== -1) {
    return existing + 1 === path.length ? path : path.slice(0, existing + 1);
  }
  if (path.length >= maxSteps) return path;
  const last = path.length > 0 ? path[path.length - 1]! : origin;
  const bridge = tilePathBetween(last, next);
  if (bridge === null || bridge.length === 0) return path;

  let result = path;
  for (const tile of bridge) {
    if (tile === origin) {
      result = [];
      continue;
    }
    const visited = result.indexOf(tile);
    if (visited !== -1) {
      result = result.slice(0, visited + 1);
      continue;
    }
    if (result.length >= maxSteps) break;
    result = [...result, tile];
  }
  return result === path ? path : result;
}

/**
 * Build the Move route for the exact path dragged by a general. Paths up to one
 * Move's speed spend one Move order; longer paths split at full speed into two
 * consecutive Move legs. The path itself is never shortened or rerouted.
 */
export function moveRouteFromPath(
  soldier: SoldierState,
  path: readonly TileId[],
  context?: MovePlanContext,
): MoveRoute | null {
  if (!soldier.alive) return null;
  const speed = movementSpeed(soldier);
  const orders = plannedMoveOrders(soldier, firstOrderFromContext(soldier.id, context));
  if (speed <= 0 || orders === 0 || path.length === 0 || path.length > speed * orders) {
    return null;
  }
  const legs: (readonly TileId[])[] =
    orders === 2 && path.length > speed
      ? [[...path.slice(0, speed)], [...path.slice(speed)]]
      : [[...path]];
  return routeFromLegs(soldier, path[path.length - 1]!, legs);
}

export interface PlannedMove {
  readonly soldierId: string;
  readonly destination: TileId;
  readonly route: MoveRoute | null;
}

/**
 * The planned Move shown on the board for one soldier: the exact path written
 * in the draft when present, otherwise the shortest route to its destination.
 */
export function plannedMoveFor(
  state: GameState,
  soldier: SoldierState,
  draft: PlanDraft,
): PlannedMove | null {
  const pair = draft[soldier.id];
  if (!pair) return null;
  const [first, second] = pair;
  if (plannedMoveOrders(soldier, first) === 0) return null;

  let destination: TileId | null = null;
  if (second.kind === 'move' && second.tile !== undefined) {
    destination = second.tile;
  } else if (first.kind === 'move' && first.tile !== undefined) {
    destination = first.tile;
  }
  if (destination === null) return null;

  const legs: (readonly TileId[])[] = [];
  if (second.kind === 'move' && second.tile === destination && second.path !== undefined) {
    if (first.kind === 'move' && first.tile !== undefined && first.path !== undefined) {
      legs.push(first.path, second.path);
    } else {
      legs.push(second.path);
    }
  } else if (
    first.kind === 'move' &&
    first.tile === destination &&
    first.path !== undefined
  ) {
    legs.push(first.path);
  }

  const route =
    legs.length > 0
      ? routeFromLegs(soldier, destination, legs)
      : shortestMoveRoute(state, soldier, destination, draft);
  return { soldierId: soldier.id, destination, route };
}

/** Every living soldier of a player whose draft contains a Move destination. */
export function plannedMoves(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
): PlannedMove[] {
  const planned: PlannedMove[] = [];
  for (const soldier of livingSoldiers(state, player)) {
    const move = plannedMoveFor(state, soldier, draft);
    if (move) planned.push(move);
  }
  return planned;
}

/* ------------------------------------------------------------------ */
/* Committed orders during execution                                   */
/* ------------------------------------------------------------------ */

export interface ExecutionMovePlan {
  readonly soldierId: string;
  readonly route: MoveRoute;
  readonly facing: Direction;
  readonly facingTile: TileId;
}

type MoveOrder = Extract<Order, { kind: 'move' }>;

interface RemainingMove {
  readonly order: MoveOrder;
  readonly steps: readonly TileId[];
}

function activationTaskFor(state: GameState, soldierId: string) {
  for (let index = state.stack.length - 1; index >= 0; index -= 1) {
    const task = state.stack[index]!;
    if (task.kind === 'activation' && task.soldierId === soldierId) return task;
  }
  return null;
}

function activeMoveTaskFor(state: GameState, soldierId: string) {
  for (let index = state.stack.length - 1; index >= 0; index -= 1) {
    const task = state.stack[index]!;
    if (task.kind === 'move' && task.soldierId === soldierId) return task;
  }
  return null;
}

/** Order slots this soldier still has to resolve this round. */
function remainingOrderIndices(state: GameState, soldier: SoldierState): (0 | 1)[] {
  const activation = activationTaskFor(state, soldier.id);
  if (!activation) {
    return soldier.actedThisRound ? [] : [0, 1];
  }
  if (activation.stage === 'init' || activation.stage === 'chooseOrder') {
    return activation.queue.length > 0 ? [...activation.queue] : [0, 1];
  }
  if (activation.stage === 'executing' || activation.stage === 'afterOrder') {
    return activation.queue.slice(activation.idx);
  }
  return [];
}

function remainingMoveOrders(
  state: GameState,
  soldier: SoldierState,
  indices: readonly (0 | 1)[],
): RemainingMove[] {
  const orders = soldier.orders;
  if (!orders) return [];
  const activation = activationTaskFor(state, soldier.id);
  const executingIndex =
    activation &&
    (activation.stage === 'executing' || activation.stage === 'afterOrder')
      ? activation.queue[activation.idx]
      : undefined;
  const moveTask = activeMoveTaskFor(state, soldier.id);
  const moves: RemainingMove[] = [];
  for (const index of indices) {
    const order = orders[index];
    if (!order || order.kind !== 'move') continue;
    let steps: readonly TileId[];
    if (moveTask && executingIndex === index) {
      // A Move already underway only previews the steps still left to walk.
      steps = moveTask.steps.slice(moveTask.index);
    } else if (order.path !== undefined) {
      steps = order.path;
    } else {
      steps = shortestPath(state, soldier, order.tile).steps;
    }
    moves.push({ order, steps });
  }
  return moves;
}

function routeFromRemainingMoves(
  soldier: SoldierState,
  moves: readonly RemainingMove[],
): MoveRoute | null {
  if (moves.length === 0) return null;
  const tiles: TileId[] = [soldier.tile];
  const legs: (readonly TileId[])[] = [];
  for (const move of moves) {
    legs.push([...move.steps]);
    tiles.push(...move.steps);
  }
  const last = moves[moves.length - 1]!;
  const destination = last.steps[last.steps.length - 1] ?? last.order.tile;
  return {
    id: 'route-0',
    moves: moves.length > 1 ? 2 : 1,
    origin: soldier.tile,
    destination,
    tiles,
    legs,
  };
}

/**
 * Remaining committed Move routes and final facings visible to `viewer`
 * during execution. Locked orders stay secret until the soldier activates
 * (D20), so only the viewer's own soldiers and already-activated soldiers are
 * included. Move orders drop off as they resolve.
 */
export function executionMoves(state: GameState, viewer: PlayerId): ExecutionMovePlan[] {
  if (state.phase !== 'execution') return [];
  const plans: ExecutionMovePlan[] = [];
  for (const soldier of livingSoldiers(state)) {
    if (!soldier.orders) continue;
    if (soldier.owner !== viewer && !soldier.actedThisRound) continue;
    const indices = remainingOrderIndices(state, soldier);
    const moves = remainingMoveOrders(state, soldier, indices);
    const route = routeFromRemainingMoves(soldier, moves);
    if (!route) continue;
    const last = moves[moves.length - 1]!;
    plans.push({
      soldierId: soldier.id,
      route,
      facing: last.order.facing ?? soldier.facing,
      facingTile: last.order.tile,
    });
  }
  return plans;
}
