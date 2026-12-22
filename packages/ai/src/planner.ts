import {
  WEAPONS,
  attackOptionsForAction,
  distance,
  freeHands,
  grappleOptionsFor,
  hasProperty,
  livingSoldiers,
  meleeReachOf,
  movementSpeed,
  neighbours,
  shortestPath,
  type GameState,
  type Order,
  type OrderPlan,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';

const IDLE: Order = { kind: 'doNothing' };

/**
 * Tiles within `speed` steps of `from`, avoiding living soldiers other than
 * the mover. The Move path is fixed when the order is written (D52), so the
 * planner cannot rely on currently occupied tiles opening up later.
 */
function destinationsWithinSpeed(
  state: GameState,
  soldier: SoldierState,
  from: TileId,
): TileId[] {
  const speed = movementSpeed(soldier);
  const blocked = new Set<TileId>();
  for (const other of livingSoldiers(state)) {
    if (other.id !== soldier.id) blocked.add(other.tile);
  }
  const depth = new Map<TileId, number>();
  depth.set(from, 0);
  const queue: TileId[] = [from];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    const d = depth.get(current)!;
    if (d >= speed) continue;
    for (const next of neighbours(current)) {
      if (blocked.has(next) || depth.has(next)) continue;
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
    // Do not aim for a tile a living soldier stands on right now.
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
