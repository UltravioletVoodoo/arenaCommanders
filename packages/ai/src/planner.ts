import {
  WEAPONS,
  attackOptionsForAction,
  canSee,
  coordOf,
  distance,
  freeHands,
  grappleOptionsFor,
  hasProperty,
  livingSoldiers,
  meleeReachOf,
  movementSpeed,
  neighbours,
  shortestPath,
  type Direction,
  type GameState,
  type Order,
  type OrderPlan,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import { targetPriority } from './evaluate';

const IDLE: Order = { kind: 'doNothing' };

const DIRECTION_VECTORS: Record<Direction, { readonly col: number; readonly level: number }> = {
  0: { col: 0, level: -2 },
  1: { col: 1, level: -1 },
  2: { col: 1, level: 1 },
  3: { col: 0, level: 2 },
  4: { col: -1, level: 1 },
  5: { col: -1, level: -1 },
};

/** Order-time facing heuristic, evaluated as if the soldier stands on `tile`. */
function scoreFacingAt(
  state: GameState,
  soldier: SoldierState,
  tile: TileId,
  direction: Direction,
): number {
  const here = coordOf(tile);
  const vec = DIRECTION_VECTORS[direction];
  const vecLength = Math.hypot(vec.col, vec.level) || 1;
  let score = 0;
  for (const enemy of livingSoldiers(state)) {
    if (enemy.owner === soldier.owner) continue;
    const priority = targetPriority(enemy);
    if (canSee(tile, direction, enemy.tile, soldier.blindness)) {
      score += 3 * priority;
    }
    const there = coordOf(enemy.tile);
    const dc = there.col - here.col;
    const dl = there.level - here.level;
    const length = Math.hypot(dc, dl) || 1;
    score += 0.25 * priority * ((dc * vec.col + dl * vec.level) / (length * vecLength));
  }
  return score;
}

/** Best committed facing for a destination tile; ties keep the current facing. */
function bestFacingFor(state: GameState, soldier: SoldierState, tile: TileId): Direction {
  let best = soldier.facing;
  let bestScore = scoreFacingAt(state, soldier, tile, best);
  for (let offset = 1; offset < 6; offset += 1) {
    const direction = ((soldier.facing + offset) % 6) as Direction;
    const score = scoreFacingAt(state, soldier, tile, direction);
    if (score > bestScore + 1e-9) {
      best = direction;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Tiles within `speed` steps of `from`. Living soldiers do not block planning
 * because they may move before the order is realized; the committed path is
 * still blocked dynamically at execution time if a soldier remains in the way.
 */
function destinationsWithinSpeed(
  _state: GameState,
  soldier: SoldierState,
  from: TileId,
): TileId[] {
  const speed = movementSpeed(soldier);
  const depth = new Map<TileId, number>();
  depth.set(from, 0);
  const queue: TileId[] = [from];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    const d = depth.get(current)!;
    if (d >= speed) continue;
    for (const next of neighbours(current)) {
      if (depth.has(next)) continue;
      depth.set(next, d + 1);
      queue.push(next);
    }
  }
  return [...depth.keys()].sort((a, b) => a - b);
}

function minEnemyDistance(state: GameState, tile: TileId, soldier: SoldierState): number {
  let best = Number.POSITIVE_INFINITY;
  for (const enemy of livingSoldiers(state)) {
    if (enemy.owner === soldier.owner) continue;
    best = Math.min(best, distance(tile, enemy.tile));
  }
  return best;
}

/** Reachable tile that gets closest to the nearest enemy; staying put on ties. */
function bestStepToward(
  state: GameState,
  soldier: SoldierState,
  from: TileId,
): TileId {
  let best = from;
  let bestDistance = minEnemyDistance(state, from, soldier);
  for (const tile of destinationsWithinSpeed(state, soldier, from)) {
    if (tile === from) continue;
    // Prefer not to aim at a tile someone currently stands on; they may move,
    // but if they do not the walk simply stops when it reaches them.
    if (state.soldiers.some((s) => s.alive && s.tile === tile)) continue;
    const d = minEnemyDistance(state, tile, soldier);
    if (d < bestDistance) {
      bestDistance = d;
      best = tile;
    }
  }
  return best;
}

/** After arriving at `tile` and choosing a facing, would an Attack order have any reach? */
function canAttackFrom(state: GameState, soldier: SoldierState, tile: TileId): boolean {
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  if (enemies.length === 0) return false;

  for (const item of soldier.held) {
    if (item.kind !== 'weapon') continue;
    const reach = meleeReachOf(item);
    if (reach !== null && enemies.some((e) => distance(tile, e.tile) === reach)) {
      return true;
    }
    const spec = WEAPONS[item.id];
    if (
      spec.ranged !== undefined &&
      spec.ammo !== undefined &&
      soldier.ammo[spec.ammo] > 0 &&
      enemies.some((e) => {
        const d = distance(tile, e.tile);
        return d >= 1 && d <= spec.ranged!;
      })
    ) {
      return true;
    }
    if (
      hasProperty(spec, 'throwable') &&
      enemies.some((e) => {
        const d = distance(tile, e.tile);
        return d >= 1 && d <= 3;
      })
    ) {
      return true;
    }
  }
  return false;
}

function planForSoldier(state: GameState, soldier: SoldierState): [Order, Order] {
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  if (enemies.length === 0) return [IDLE, IDLE];

  if (soldier.grapple !== null) {
    const attacks = attackOptionsForAction(state, soldier);
    return [{ kind: 'breakFree' }, attacks.length > 0 ? { kind: 'attack' } : IDLE];
  }

  const attacks = attackOptionsForAction(state, soldier);
  if (attacks.length > 0) {
    return [{ kind: 'attack' }, { kind: 'attack' }];
  }

  const grapples = grappleOptionsFor(state, soldier);
  // Pinning an enemy is only worth an order while somebody on this side still
  // carries a weapon; an unarmed grapple just locks two soldiers together.
  const sideHasWeapon = livingSoldiers(state, soldier.owner).some((s) =>
    s.held.some((item) => item.kind === 'weapon'),
  );
  if (grapples.length > 0 && sideHasWeapon && freeHands(state, soldier) >= 1) {
    return [{ kind: 'grapple' }, IDLE];
  }

  const moveOrder = (destination: TileId, origin: TileId): Order => ({
    kind: 'move',
    tile: destination,
    path: shortestPath(state, soldier, destination, movementSpeed(soldier), origin).steps,
    facing: bestFacingFor(state, soldier, destination),
  });

  // An enemy may already be in reach or range but outside the soldier's
  // current field of view (for example after being Blinded, D49). A zero-step
  // Move is a pure rotation (D9, D52), so turn on the spot and then attack.
  if (canAttackFrom(state, soldier, soldier.tile)) {
    return [moveOrder(soldier.tile, soldier.tile), { kind: 'attack' }];
  }

  const firstTile = bestStepToward(state, soldier, soldier.tile);
  if (firstTile === soldier.tile) {
    return [IDLE, IDLE];
  }
  const first = moveOrder(firstTile, soldier.tile);
  if (canAttackFrom(state, soldier, firstTile)) {
    return [first, { kind: 'attack' }];
  }
  const secondTile = bestStepToward(state, soldier, firstTile);
  if (secondTile !== firstTile) {
    return [first, moveOrder(secondTile, firstTile)];
  }
  return [first, IDLE];
}

/** Produce a complete, deterministic two-order plan for every living soldier of `player`. */
export function planOrders(state: GameState, player: PlayerId): OrderPlan {
  const plan: Record<string, [Order, Order]> = {};
  for (const soldier of livingSoldiers(state, player)) {
    plan[soldier.id] = planForSoldier(state, soldier);
  }
  return plan;
}
