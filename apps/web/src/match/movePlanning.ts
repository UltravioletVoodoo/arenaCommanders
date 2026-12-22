import {
  livingSoldiers,
  movementSpeed,
  neighbours,
  shortestPath,
  type GameState,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import type { PlanDraft } from './planning';

export type MoveCount = 1 | 2;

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

function blockedTiles(state: GameState, soldier: SoldierState): Set<TileId> {
  const blocked = new Set<TileId>();
  for (const other of livingSoldiers(state)) {
    if (other.id !== soldier.id) blocked.add(other.tile);
  }
  return blocked;
}

/**
 * Tiles a soldier can reach in one Move order and in two consecutive Move
 * orders. Occupied tiles block movement (everyone living blocks, D10) and a
 * grappled soldier cannot move at all (D30, D48).
 */
export function moveRegions(state: GameState, soldier: SoldierState): MoveRegions {
  if (!soldier.alive) return emptyRegions(0);
  const speed = movementSpeed(soldier);
  if (soldier.grapple !== null || speed <= 0) return emptyRegions(speed);

  const blocked = blockedTiles(state, soldier);
  const budget = speed * 2;
  const bestDepth = new Map<TileId, number>();
  bestDepth.set(soldier.tile, 0);
  const queue: TileId[] = [soldier.tile];

  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    const depth = bestDepth.get(current)!;
    if (depth >= budget) continue;
    for (const next of neighbours(current)) {
      if (blocked.has(next) || bestDepth.has(next)) continue;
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
): MoveRoute | null {
  const regions = moveRegions(state, soldier);
  const moves = regions.byTile.get(destination);
  if (moves === undefined) return null;

  const speed = regions.speed;
  const budget = moves === 1 ? speed : speed * 2;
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
  maxOptions = 1,
): MoveRoute[] {
  if (maxOptions <= 0) return [];
  const route = shortestMoveRoute(state, soldier, destination);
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
      : shortestMoveRoute(state, soldier, destination);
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
