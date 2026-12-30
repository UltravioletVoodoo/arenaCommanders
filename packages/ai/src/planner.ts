import {
  WEAPONS,
  attackOptionsForAction,
  canSee,
  coordOf,
  defensePreferenceOptionsFor,
  distance,
  encumbranceLevel,
  freeHands,
  grappleOptionsFor,
  hasConcussion,
  hasProperty,
  isBolas,
  isUnarmed,
  livingSoldiers,
  meleeReachOf,
  movementSpeed,
  neighbours,
  reactionPreferenceOptionsFor,
  shortestPath,
  type DefensePreference,
  type Direction,
  type GameState,
  type Order,
  type OrderPlan,
  type PlayerId,
  type SoldierPlan,
  type SoldierState,
  type Stance,
  type TileId,
} from '@arena/engine';
import { targetPriority } from './evaluate';

const ATTACK: Order = { kind: 'attack' };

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

/**
 * Reachable tile that enables an attack if any does, breaking ties by getting
 * closest to the nearest enemy; staying put on ties.
 */
function bestStepToward(
  state: GameState,
  soldier: SoldierState,
  from: TileId,
  reserved: ReadonlySet<TileId>,
): TileId {
  let best = from;
  let bestCanAttack = canAttackFrom(state, soldier, from);
  let bestDistance = minEnemyDistance(state, from, soldier);
  for (const tile of destinationsWithinSpeed(state, soldier, from)) {
    if (tile === from) continue;
    // Prefer not to aim at a tile someone currently stands on; they may move,
    // but if they do not the walk simply stops when it reaches them.
    if (state.soldiers.some((s) => s.alive && s.tile === tile)) continue;
    // D63: another soldier on this side already plans to end a Move here.
    if (reserved.has(tile)) continue;
    const canAttack = canAttackFrom(state, soldier, tile);
    if (canAttack !== bestCanAttack && !canAttack) continue;
    const d = minEnemyDistance(state, tile, soldier);
    if (canAttack !== bestCanAttack || d < bestDistance) {
      bestDistance = d;
      best = tile;
      bestCanAttack = canAttack;
    }
  }
  return best;
}

/** After arriving at `tile` and choosing a facing, would an Attack order have any reach? */
function canAttackFrom(state: GameState, soldier: SoldierState, tile: TileId): boolean {
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  if (enemies.length === 0) return false;
  if (isUnarmed(soldier.held) && enemies.some((e) => distance(tile, e.tile) === 1)) {
    return true;
  }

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
        return d >= 2 && d <= spec.ranged!;
      })
    ) {
      return true;
    }
    if (
      hasProperty(spec, 'throwable') &&
      enemies.some((e) => {
        const d = distance(tile, e.tile);
        return d >= 2 && d <= 3;
      })
    ) {
      return true;
    }
  }
  return false;
}

function planForSoldier(
  state: GameState,
  soldier: SoldierState,
  reserved: ReadonlySet<TileId>,
): [Order, Order] {
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  if (enemies.length === 0) return [ATTACK, ATTACK];

  if (soldier.grapple !== null) {
    return [{ kind: 'breakFree' }, ATTACK];
  }

  const attacks = attackOptionsForAction(state, soldier);
  if (attacks.length > 0) {
    return [ATTACK, ATTACK];
  }

  const grapples = grappleOptionsFor(state, soldier);
  // Pinning an enemy is only worth an order while somebody on this side still
  // carries a weapon; an unarmed grapple just locks two soldiers together.
  const sideHasWeapon = livingSoldiers(state, soldier.owner).some((s) =>
    s.held.some((item) => item.kind === 'weapon'),
  );
  if (
    grapples.length > 0 &&
    sideHasWeapon &&
    (freeHands(state, soldier) >= 1 || soldier.held.some(isBolas))
  ) {
    return [{ kind: 'grapple' }, ATTACK];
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
  if (canAttackFrom(state, soldier, soldier.tile) && !reserved.has(soldier.tile)) {
    return [moveOrder(soldier.tile, soldier.tile), ATTACK];
  }

  const firstTile = bestStepToward(state, soldier, soldier.tile, reserved);
  if (firstTile === soldier.tile) {
    return [ATTACK, ATTACK];
  }
  const first = moveOrder(firstTile, soldier.tile);
  if (canAttackFrom(state, soldier, firstTile)) {
    return [first, ATTACK];
  }
  const secondTile = bestStepToward(state, soldier, firstTile, reserved);
  if (secondTile !== firstTile) {
    return [first, moveOrder(secondTile, firstTile)];
  }
  return [first, ATTACK];
}

/**
 * Static ranking of the soldier's defensive options (D56). Dodge is valued by
 * its success chance; Parry by always working minus a small durability cost.
 * Weak options are dropped so the fallback list only holds real defenses.
 */
function rankedDefenses(soldier: SoldierState): DefensePreference[] {
  const scored: { preference: DefensePreference; score: number }[] = [];
  const heldAttackWeapons = soldier.held.filter(
    (item) => item.kind === 'weapon' && meleeReachOf(item) !== null,
  );
  for (const option of defensePreferenceOptionsFor(soldier)) {
    // Only held items can be relied on, and the AI keeps its last attack
    // weapon intact rather than risking it on a parry.
    if (!option.held) continue;
    const preference = option.preference;
    let score: number;
    if (preference.kind === 'dodge') {
      score = Math.max(0, 4 - encumbranceLevel(soldier)) / 4;
    } else {
      const item = soldier.held.find((i) => i.uid === preference.itemUid);
      if (
        item &&
        item.kind === 'weapon' &&
        heldAttackWeapons.length <= 1
      ) {
        continue;
      }
      const hp = item?.hp ?? null;
      score = hp === null ? 0.95 : 1 - (0.6 / Math.max(1, hp) + 0.1);
    }
    if (score > 0.4) scored.push({ preference, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.preference);
}

/**
 * Order-time reaction stance. A soldier with a held melee weapon, an enemy
 * close enough to trigger a reaction, and no enemy able to strike them right
 * now leans aggressive; everyone else keeps their reaction for defense.
 */
function planStance(state: GameState, soldier: SoldierState): Stance {
  const reactionOptions = reactionPreferenceOptionsFor(soldier);
  const reactions = reactionOptions.map((option) => option.preference);
  const defenses = rankedDefenses(soldier);
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  const canReactOffensively =
    !hasConcussion(soldier) && reactionOptions.some((option) => option.held);
  const enemyNear = enemies.some((enemy) => distance(soldier.tile, enemy.tile) <= 2);
  const underThreat = enemies.some((enemy) =>
    attackOptionsForAction(state, enemy).some((option) =>
      option.targets.includes(soldier.id),
    ),
  );
  const aggressive = canReactOffensively && enemyNear && !underThreat;
  return {
    mode: aggressive ? 'aggressive' : 'defensive',
    reactions,
    defenses,
  };
}

/** Produce a complete, deterministic two-order plan for every living soldier of `player`. */
export function planOrders(state: GameState, player: PlayerId): OrderPlan {
  const plan: Record<string, SoldierPlan> = {};
  const reserved = new Set<TileId>();
  for (const soldier of livingSoldiers(state, player)) {
    const orders = planForSoldier(state, soldier, reserved);
    plan[soldier.id] = {
      orders,
      stance: planStance(state, soldier),
    };
    // D63 reserves only the soldier's final destination; an earlier leg is a
    // waypoint another soldier may still end on.
    const destination =
      orders[1].kind === 'move'
        ? orders[1].tile
        : orders[0].kind === 'move'
          ? orders[0].tile
          : null;
    if (destination !== null) reserved.add(destination);
  }
  return plan;
}
