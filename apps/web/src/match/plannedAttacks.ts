import {
  FIST_PROFILE,
  THROW_RANGE,
  TILES,
  TOOLS,
  WEAPONS,
  canSee,
  distance,
  freeHands,
  hasProperty,
  isBolas,
  isUnarmed,
  livingSoldiers,
  meleeReachOf,
  orderCapacity,
  type Direction,
  type GameState,
  type PlayerId,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import type { PlanDraft } from './planning';

export type AttackReachModeKind = 'melee' | 'ranged' | 'thrown' | 'fist' | 'bolas';
/** Coarse board distinction: melee/fist versus ranged/thrown. */
export type AttackReachCategory = 'melee' | 'ranged';
export type ReachOrderKind = 'attack' | 'grapple';

/** One way a soldier can attack from their execution position. */
export interface AttackReachMode {
  readonly kind: AttackReachModeKind;
  readonly category: AttackReachCategory;
  /** Ranged and thrown attack every tile from 2 up to this distance. */
  readonly reach: number;
  readonly label: string;
}

export interface AttackReachBand {
  /** Shortest reach mode in this category that covers these tiles. */
  readonly reach: number;
  readonly tiles: readonly TileId[];
}

export interface AttackReachLayer {
  readonly category: AttackReachCategory;
  readonly maxReach: number;
  readonly bands: readonly AttackReachBand[];
}

/**
 * One planned Attack, or several Attack orders that resolve from the same
 * tile and facing. The region is the union of tiles a target could occupy
 * when the order executes, not a committed target (D44).
 */
export interface PlannedAttackGroup {
  readonly id: string;
  readonly orderKind: ReachOrderKind;
  readonly soldierId: string;
  readonly orders: readonly (0 | 1)[];
  readonly tile: TileId;
  readonly facing: Direction;
  readonly modes: readonly AttackReachMode[];
  readonly melee: AttackReachLayer;
  readonly ranged: AttackReachLayer;
  /** Tiles occupied by enemies that currently fall inside either layer. */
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
      pushMode(modes, seen, {
        kind: 'melee',
        category: 'melee',
        reach,
        label: `${spec.name} melee`,
      });
    }
    if (
      spec.ranged !== undefined &&
      spec.ammo !== undefined &&
      soldier.ammo[spec.ammo] > 0
    ) {
      pushMode(modes, seen, {
        kind: 'ranged',
        category: 'ranged',
        reach: spec.ranged,
        label: `${spec.name} ranged`,
      });
    }
    if (hasProperty(spec, 'throwable')) {
      pushMode(modes, seen, {
        kind: 'thrown',
        category: 'ranged',
        reach: THROW_RANGE,
        label: `${spec.name} thrown`,
      });
    }
  }

  if (isUnarmed(soldier.held)) {
    pushMode(modes, seen, {
      kind: 'fist',
      category: 'melee',
      reach: 1,
      label: FIST_PROFILE.label,
    });
  }

  return modes;
}

/**
 * Every grapple mode the soldier can currently use, mirroring
 * `grappleOptionsFor`: a free hand enables an adjacent melee grapple, and a
 * held bolas adds the 2-3 tile ranged grapple.
 */
export function grappleReachModes(state: GameState, soldier: SoldierState): AttackReachMode[] {
  if (!soldier.alive) return [];
  const modes: AttackReachMode[] = [];
  const seen = new Set<string>();
  if (freeHands(state, soldier) >= 1) {
    pushMode(modes, seen, {
      kind: 'melee',
      category: 'melee',
      reach: 1,
      label: 'Melee grapple',
    });
  }
  for (const item of soldier.held) {
    if (!isBolas(item)) continue;
    pushMode(modes, seen, {
      kind: 'bolas',
      category: 'ranged',
      reach: TOOLS.bolas.rangedGrapple ?? 3,
      label: 'Bolas',
    });
  }
  return modes;
}

function modeCovers(mode: AttackReachMode, dist: number): boolean {
  if (mode.category === 'ranged') {
    return dist >= 2 && dist <= mode.reach;
  }
  return dist === mode.reach;
}

const REACH_CATEGORIES: readonly AttackReachCategory[] = ['melee', 'ranged'];

/**
 * Build separate, disjoint melee and ranged coverages. A tile covered by both
 * belongs to the shortest applicable mode; melee wins an equal-reach tie. That
 * keeps a spear's distance-2 attack melee-only while thrown coverage remains
 * on the tiles melee cannot reach, and stops longbow adjacency rendering as
 * both melee and ranged.
 */
function reachLayers(
  soldier: SoldierState,
  origin: TileId,
  facing: Direction,
  modes: readonly AttackReachMode[],
): {
  readonly melee: AttackReachLayer;
  readonly ranged: AttackReachLayer;
  readonly tiles: ReadonlySet<TileId>;
} {
  const grouped: Record<AttackReachCategory, Map<number, TileId[]>> = {
    melee: new Map(),
    ranged: new Map(),
  };
  const maxReach: Record<AttackReachCategory, number> = { melee: 0, ranged: 0 };
  for (const mode of modes) {
    maxReach[mode.category] = Math.max(maxReach[mode.category], mode.reach);
  }
  const tiles = new Set<TileId>();

  for (const tile of TILES) {
    if (tile === origin) continue;
    if (!canSee(origin, facing, tile, soldier.blindness)) continue;
    const dist = distance(origin, tile);
    let claimedBy: { readonly category: AttackReachCategory; readonly reach: number } | null = null;
    for (const mode of modes) {
      if (!modeCovers(mode, dist)) continue;
      if (
        claimedBy === null ||
        mode.reach < claimedBy.reach ||
        (mode.reach === claimedBy.reach &&
          mode.category === 'melee' &&
          claimedBy.category === 'ranged')
      ) {
        claimedBy = { category: mode.category, reach: mode.reach };
      }
    }
    if (claimedBy === null) continue;
    tiles.add(tile);
    const band = grouped[claimedBy.category].get(claimedBy.reach) ?? [];
    band.push(tile);
    grouped[claimedBy.category].set(claimedBy.reach, band);
  }

  const layer = (category: AttackReachCategory): AttackReachLayer => ({
    category,
    maxReach: maxReach[category],
    bands: [...grouped[category]]
      .sort(([a], [b]) => a - b)
      .map(([reach, bandTiles]) => ({
        reach,
        tiles: bandTiles.sort((a, b) => a - b),
      })),
  });
  return { melee: layer('melee'), ranged: layer('ranged'), tiles };
}

/**
 * Planned Attack beats for one player, grouped by the tile and facing where
 * they execute. A Move updates the anchor and facing for later orders; an
 * Attack never moves it. A grappled soldier's Move is a no-op (D30) unless a
 * first Break Free has already been planned, so it leaves the anchor unchanged.
 */
export function plannedAttackGroups(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
): PlannedAttackGroup[] {
  return plannedReachGroups(state, player, draft, 'attack');
}

/** Planned Grapple beats, anchored like Attacks by phase and facing. */
export function plannedGrappleGroups(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
): PlannedAttackGroup[] {
  return plannedReachGroups(state, player, draft, 'grapple');
}

function plannedReachGroups(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
  orderKind: ReachOrderKind,
): PlannedAttackGroup[] {
  const result: PlannedAttackGroup[] = [];

  for (const soldier of livingSoldiers(state, player)) {
    const pair = draft[soldier.id];
    if (!pair) continue;

    let tile = soldier.tile;
    let facing = soldier.facing;
    let freedByBreakFree = false;
    const pending: { readonly index: 0 | 1; readonly tile: TileId; readonly facing: Direction }[] = [];

    const slots: readonly (0 | 1)[] = orderCapacity(soldier) === 1 ? [0] : [0, 1];
    for (const index of slots) {
      const order = pair[index];
      if (order.kind === 'breakFree') {
        freedByBreakFree = true;
      } else if (order.kind === 'move') {
        if ((soldier.grapple !== null && !freedByBreakFree) || order.tile === undefined) continue;
        tile = order.tile;
        // Mirrors plannedFacingFor: a Move without an explicit facing keeps the
        // soldier's planning-time facing.
        facing = order.facing ?? soldier.facing;
      } else if (order.kind === orderKind) {
        pending.push({ index, tile, facing });
      }
    }

    if (pending.length === 0) continue;
    const modes =
      orderKind === 'attack'
        ? attackReachModes(soldier)
        : grappleReachModes(state, soldier);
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
      const { melee, ranged, tiles } = reachLayers(soldier, group.tile, group.facing, modes);
      const targetTiles = [
        ...new Set(
          livingSoldiers(state)
            .filter(
              (other) =>
                other.owner !== soldier.owner &&
                tiles.has(other.tile) &&
                (orderKind === 'attack' || other.grapple === null),
            )
            .map((other) => other.tile),
        ),
      ].sort((a, b) => a - b);
      result.push({
        id: `${orderKind}-${soldier.id}-${group.orders.join('-')}`,
        orderKind,
        soldierId: soldier.id,
        orders: group.orders,
        tile: group.tile,
        facing: group.facing,
        modes,
        melee,
        ranged,
        targetTiles,
      });
    }
  }

  return result;
}
