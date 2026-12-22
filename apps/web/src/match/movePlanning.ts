import {
  distance,
  livingSoldiers,
  movementSpeed,
  neighbours,
  type GameState,
  type SoldierState,
  type TileId,
} from '@arena/engine';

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

export const MAX_ROUTE_OPTIONS = 6;

/** Upper bound on DFS nodes per path length, guarding against pathological boards. */
const SEARCH_NODE_CAP = 60_000;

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
  index: number,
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
    id: `route-${index}`,
    moves,
    origin,
    destination,
    tiles: [origin, ...steps],
    legs,
  };
}

/**
 * Candidate paths for the selected destination, shortest walks first and
 * deterministic. Routes are simple walks (no tile visited twice) of at most
 * one Move's speed, or two legs of at most one Move's speed for a 2-Move trip.
 * The list is capped so the board preview stays readable.
 */
export function moveRoutes(
  state: GameState,
  soldier: SoldierState,
  destination: TileId,
  maxOptions: number = MAX_ROUTE_OPTIONS,
): MoveRoute[] {
  const regions = moveRegions(state, soldier);
  const moves = regions.byTile.get(destination);
  if (moves === undefined || maxOptions <= 0) return [];

  const speed = regions.speed;
  const budget = moves === 1 ? speed : speed * 2;
  const blocked = blockedTiles(state, soldier);
  const origin = soldier.tile;
  const routes: MoveRoute[] = [];

  for (let length = 1; length <= budget && routes.length < maxOptions; length += 1) {
    if (distance(origin, destination) > length) continue;
    const path: TileId[] = [origin];
    const visited = new Set<TileId>([origin]);
    let explored = 0;

    const walk = (current: TileId, depth: number): void => {
      if (routes.length >= maxOptions || explored > SEARCH_NODE_CAP) return;
      explored += 1;
      if (depth === length) {
        if (current === destination) {
          routes.push(
            buildRoute(routes.length, moves, speed, origin, path.slice(1)),
          );
        }
        return;
      }
      if (distance(current, destination) > length - depth) return;
      for (const next of neighbours(current)) {
        if (visited.has(next) || blocked.has(next)) continue;
        // The destination ends the walk; simple paths cannot pass through it.
        if (next === destination && depth + 1 !== length) continue;
        visited.add(next);
        path.push(next);
        walk(next, depth + 1);
        path.pop();
        visited.delete(next);
        if (routes.length >= maxOptions || explored > SEARCH_NODE_CAP) return;
      }
    };

    walk(origin, 0);
  }

  return routes;
}
