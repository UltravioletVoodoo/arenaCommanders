import {
  FIST_PROFILE,
  THROW_RANGE,
  TILES,
  WEAPONS,
  canSee,
  distance,
  hasProperty,
  isUnarmed,
  livingSoldiers,
  meleeReachOf,
  type Direction,
  type GameState,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import type { PlanDraft } from './planning';

export type AttackReachModeKind = 'melee' | 'ranged' | 'thrown' | 'fist';

/** One way a soldier can attack from their execution position. */
export interface AttackReachMode {
  readonly kind: AttackReachModeKind;
  /** Spear reaches exactly 2; ranged and thrown attack every tile up to this distance. */
  readonly reach: number;
  readonly label: string;
}

export interface AttackReachBand {
  /** Shortest reach mode that covers these tiles. */
  readonly reach: number;
  readonly tiles: readonly TileId[];
}

/**
 * One planned Attack, or several Attack orders that resolve from the same
 * tile and facing. The region is the union of tiles a target could occupy
 * when the order executes, not a committed target (D44).
 */
export interface PlannedAttackGroup {
  readonly id: string;
  readonly soldierId: string;
  readonly orders: readonly (0 | 1)[];
  readonly tile: TileId;
  readonly facing: Direction;
  readonly modes: readonly AttackReachMode[];
  readonly maxReach: number;
  readonly bands: readonly AttackReachBand[];
  /** Tiles occupied by enemies that currently fall inside the region. */
  readonly targetTiles: readonly TileId[];
}

function pushMode(
  modes: AttackReachMode[],
  seen: Set<string>,
  mode: AttackReachMode,
): void {
  const key = `${mode.kind}:${mode.reach}`;
  if (seen.has(key)) return;
  seen.add(key);
  modes.push(mode);
}

/**
 * Every mode the soldier can currently attack with, derived from the same
 * held gear, ammunition and reach helpers as `attackOptionsForAction`.
 */
export function attackReachModes(soldier: SoldierState): AttackReachMode[] {
  if (!soldier.alive) return [];
  const modes: AttackReachMode[] = [];
  const seen = new Set<string>();

  for (const item of soldier.held) {
    if (item.kind !== 'weapon') continue;
    const spec = WEAPONS[item.id];

    const reach = meleeReachOf(item);
    if (reach !== null) {
      pushMode(modes, seen, { kind: 'melee', reach, label: `${spec.name} melee` });
    }
    if (
      spec.ranged !== undefined &&
      spec.ammo !== undefined &&
      soldier.ammo[spec.ammo] > 0
    ) {
      pushMode(modes, seen, {
        kind: 'ranged',
        reach: spec.ranged,
        label: `${spec.name} ranged`,
      });
    }
    if (hasProperty(spec, 'throwable')) {
      pushMode(modes, seen, {
        kind: 'thrown',
        reach: THROW_RANGE,
        label: `${spec.name} thrown`,
      });
    }
  }

  if (isUnarmed(soldier.held)) {
    pushMode(modes, seen, {
      kind: 'fist',
      reach: 1,
      label: FIST_PROFILE.label,
    });
  }

  return modes;
}

function modeCovers(mode: AttackReachMode, dist: number): boolean {
  if (mode.kind === 'ranged' || mode.kind === 'thrown') {
    return dist >= 1 && dist <= mode.reach;
  }
  return dist === mode.reach;
}

function reachBands(
  soldier: SoldierState,
  origin: TileId,
  facing: Direction,
  modes: readonly AttackReachMode[],
): { readonly bands: AttackReachBand[]; readonly byTile: ReadonlyMap<TileId, number> } {
  const byTile = new Map<TileId, number>();
  const grouped = new Map<number, TileId[]>();

  for (const tile of TILES) {
    if (tile === origin) continue;
    if (!canSee(origin, facing, tile, soldier.blindness)) continue;
    const dist = distance(origin, tile);
    let nearest: number | null = null;
    for (const mode of modes) {
      if (!modeCovers(mode, dist)) continue;
      if (nearest === null || mode.reach < nearest) nearest = mode.reach;
    }
    if (nearest === null) continue;
    byTile.set(tile, nearest);
    const band = grouped.get(nearest) ?? [];
    band.push(tile);
    grouped.set(nearest, band);
  }

  const bands = [...grouped]
    .sort(([a], [b]) => a - b)
    .map(([reach, tiles]) => ({ reach, tiles: tiles.sort((a, b) => a - b) }));
  return { bands, byTile };
}

/**
 * Planned Attack beats for one player, grouped by the tile and facing where
 * they execute. A Move updates the anchor and facing for later orders; an
 * Attack never moves it. A grappled soldier's Move is a no-op (D30), so it
 * leaves the anchor unchanged.
 */
export function plannedAttackGroups(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
): PlannedAttackGroup[] {
  const result: PlannedAttackGroup[] = [];

  for (const soldier of livingSoldiers(state, player)) {
    const pair = draft[soldier.id];
    if (!pair) continue;

    let tile = soldier.tile;
    let facing = soldier.facing;
    const pending: { readonly index: 0 | 1; readonly tile: TileId; readonly facing: Direction }[] = [];

    for (const index of [0, 1] as const) {
      const order = pair[index];
      if (order.kind === 'move') {
        if (soldier.grapple !== null || order.tile === undefined) continue;
        tile = order.tile;
        // Mirrors plannedFacingFor: a Move without an explicit facing keeps the
        // soldier's planning-time facing.
        facing = order.facing ?? soldier.facing;
      } else if (order.kind === 'attack') {
        pending.push({ index, tile, facing });
      }
    }

    if (pending.length === 0) continue;
    const modes = attackReachModes(soldier);
    const grouped = new Map<string, { tile: TileId; facing: Direction; orders: (0 | 1)[] }>();
    for (const beat of pending) {
      const key = `${beat.tile}|${beat.facing}`;
      let group = grouped.get(key);
      if (!group) {
        group = { tile: beat.tile, facing: beat.facing, orders: [] };
        grouped.set(key, group);
      }
      group.orders.push(beat.index);
    }

    for (const group of grouped.values()) {
      const { bands, byTile } = reachBands(soldier, group.tile, group.facing, modes);
      const targetTiles = [
        ...new Set(
          livingSoldiers(state)
            .filter((other) => other.owner !== soldier.owner && byTile.has(other.tile))
            .map((other) => other.tile),
        ),
      ].sort((a, b) => a - b);
      result.push({
        id: `attack-${soldier.id}-${group.orders.join('-')}`,
        soldierId: soldier.id,
        orders: group.orders,
        tile: group.tile,
        facing: group.facing,
        modes,
        maxReach: modes.length > 0 ? Math.max(...modes.map((mode) => mode.reach)) : 0,
        bands,
        targetTiles,
      });
    }
  }

  return result;
}
