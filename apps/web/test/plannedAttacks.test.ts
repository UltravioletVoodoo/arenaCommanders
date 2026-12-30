import { describe, expect, it } from 'vitest';
import {
  NORTH,
  NORTH_WEST,
  SOUTH,
  SOUTH_EAST,
  TILES,
  canSee,
  createGame,
  distance,
  type GameState,
  type SoldierState,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  attackReachModes,
  grappleReachModes,
  plannedAttackGroups,
  plannedGrappleGroups,
  type PlannedAttackGroup,
} from '../src/match/plannedAttacks';
import {
  createPlanDraft,
  rotateDraftFacing,
  setMoveDestination,
  setOrderKind,
} from '../src/match/planning';

function game(p1: Parameters<typeof makeSetups>[0] = 'archers'): GameState {
  return createGame(makeSetups(p1, 'levy'), 7);
}

function firstOwned(state: GameState): SoldierState {
  return state.soldiers.find((soldier) => soldier.owner === 0)!;
}

function attackCount(state: GameState): number {
  return state.soldiers.filter((soldier) => soldier.owner === 0 && soldier.alive).length;
}

/** Fill both slots of every living P1 soldier with Attack orders. */
function attackDraft(state: GameState) {
  let draft = createPlanDraft(state, 0);
  for (const soldier of state.soldiers) {
    if (soldier.alive && soldier.owner === 0) {
      draft = setOrderKind(draft, soldier.id, 0, 'attack');
      draft = setOrderKind(draft, soldier.id, 1, 'attack');
    }
  }
  return draft;
}

function tilesOf(group: PlannedAttackGroup): number[] {
  return [
    ...new Set(
      [...group.melee.bands, ...group.ranged.bands].flatMap((band) => band.tiles),
    ),
  ].sort((a, b) => a - b);
}

describe('attack reach modes', () => {
  it('mirrors held melee, ranged, thrown and unarmed attack options', () => {
    const archers = game();
    const bowman = firstOwned(archers);
    expect(attackReachModes(bowman).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['melee', 1],
      ['ranged', 5],
    ]);

    bowman.ammo.arrow = 0;
    expect(attackReachModes(bowman).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['melee', 1],
    ]);
  });

  it('uses spear reach 2, thrown reach 3 and the unarmed Fist fallback', () => {
    const state = game('men-at-arms');
    const spear = state.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'spear'),
    )!;
    expect(attackReachModes(spear).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['melee', 2],
      ['thrown', 3],
    ]);

    const levy = game('levy');
    const slinger = levy.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'sling'),
    )!;
    expect(attackReachModes(slinger).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['ranged', 3],
      ['fist', 1],
    ]);
    slinger.ammo.bullet = 0;
    expect(attackReachModes(slinger).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['fist', 1],
    ]);
  });
});

describe('grapple reach modes', () => {
  it('offers melee grapple with a free hand and bolas range when equipped', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    soldier.held = [soldier.held[0]!];
    expect(grappleReachModes(state, soldier).map((mode) => [mode.kind, mode.category, mode.reach])).toEqual([
      ['melee', 'melee', 1],
    ]);

    soldier.held = [soldier.held[0]!, { kind: 'tool', id: 'bolas', uid: 'bolas-1', hp: null }];
    expect(grappleReachModes(state, soldier).map((mode) => [mode.kind, mode.category, mode.reach])).toEqual([
      ['bolas', 'ranged', 3],
    ]);
  });

  it('offers both melee and bolas when the soldier holds only a bolas', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    soldier.held = [{ kind: 'tool', id: 'bolas', uid: 'bolas-1', hp: null }];
    expect(grappleReachModes(state, soldier).map((mode) => [mode.kind, mode.reach])).toEqual([
      ['melee', 1],
      ['bolas', 3],
    ]);
  });
});

describe('planned Grapple groups', () => {
  it('shows bolas reach from 2 to 3 tiles and no adjacent coverage with full hands', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    soldier.tile = 12;
    soldier.facing = SOUTH;
    soldier.held = [
      { kind: 'weapon', id: 'longsword', uid: 'sw', hp: 10 },
      { kind: 'tool', id: 'bolas', uid: 'bolas-1', hp: null },
    ];
    let draft = createPlanDraft(state, 0);
    draft = setOrderKind(draft, soldier.id, 0, 'grapple');
    const group = plannedGrappleGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.orderKind).toBe('grapple');
    expect(group.melee.maxReach).toBe(0);
    expect(group.ranged.maxReach).toBe(3);
    const rangedTiles = group.ranged.bands.flatMap((band) => band.tiles);
    expect(rangedTiles.length).toBeGreaterThan(0);
    expect(
      rangedTiles.every(
        (tile) => distance(soldier.tile, tile) >= 2 && distance(soldier.tile, tile) <= 3,
      ),
    ).toBe(true);
    expect(rangedTiles).not.toContain(soldier.tile);
  });

  it('anchors a Grapple after a Move and includes adjacent melee range with a free hand', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    soldier.held = [{ kind: 'weapon', id: 'longsword', uid: 'sw', hp: 10 }];
    let draft = createPlanDraft(state, 0);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    draft = setOrderKind(draft, soldier.id, 1, 'grapple');
    const group = plannedGrappleGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.orders).toEqual([1]);
    expect(group.tile).toBe(13);
    expect(group.facing).toBe(2);
    expect(group.melee.maxReach).toBe(1);
    expect(group.ranged.maxReach).toBe(0);
    const meleeTiles = group.melee.bands.flatMap((band) => band.tiles);
    expect(meleeTiles.length).toBeGreaterThan(0);
    expect(meleeTiles.every((tile) => distance(13, tile) === 1)).toBe(true);
  });
});

describe('planned Attack groups', () => {
  it('groups two complete Attack orders at the starting tile and facing', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    const draft = attackDraft(state);
    const groups = plannedAttackGroups(state, 0, draft);
    const mine = groups.find((group) => group.soldierId === soldier.id)!;
    expect(mine.orders).toEqual([0, 1]);
    expect(mine.tile).toBe(soldier.tile);
    expect(mine.facing).toBe(soldier.facing);
    expect(mine.modes.map((mode) => [mode.kind, mode.reach])).toEqual([['melee', 1]]);
    expect(mine.melee.maxReach).toBe(1);
    expect(mine.ranged.maxReach).toBe(0);
    expect(mine.ranged.bands).toEqual([]);
  });

  it('anchors an Attack after a Move at the destination and committed facing', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = attackDraft(state);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    const groups = plannedAttackGroups(state, 0, draft).filter(
      (group) => group.soldierId === soldier.id,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.orders).toEqual([1]);
    expect(groups[0]!.tile).toBe(13);
    expect(groups[0]!.facing).toBe(2);
  });

  it('anchors an in-place turn before a lone Attack so the preview rotates with it', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = createPlanDraft(state, 0);
    draft = setOrderKind(draft, soldier.id, 0, 'attack');
    draft = rotateDraftFacing(draft, soldier, 1);
    const group = plannedAttackGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.tile).toBe(soldier.tile);
    expect(group.facing).toBe((soldier.facing + 1) % 6);

    const before = plannedAttackGroups(state, 0, createPlanDraft(state, 0)).find(
      (candidate) => candidate.soldierId === soldier.id,
    );
    expect(before).toBeUndefined();
  });

  it('keeps an Attack before a Move at the origin, alongside the later Move', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = attackDraft(state);
    draft = setMoveDestination(draft, soldier.id, 1, 13, [13], 2);
    const groups = plannedAttackGroups(state, 0, draft).filter(
      (group) => group.soldierId === soldier.id,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.orders).toEqual([0]);
    expect(groups[0]!.tile).toBe(soldier.tile);
    expect(groups[0]!.facing).toBe(soldier.facing);
  });

  it('produces no Attack group when both orders are Moves', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = attackDraft(state);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    draft = setMoveDestination(draft, soldier.id, 1, 14, [14], 3);
    const groups = plannedAttackGroups(state, 0, draft).filter(
      (group) => group.soldierId === soldier.id,
    );
    expect(groups).toHaveLength(0);
    expect(plannedAttackGroups(state, 0, draft)).toHaveLength(attackCount(state) - 1);
  });

  it('builds visible reach bands from the execution tile and facing', () => {
    const state = game();
    const soldier = firstOwned(state);
    soldier.tile = 12;
    soldier.facing = SOUTH;
    const draft = attackDraft(state);
    const group = plannedAttackGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;

    // Longbow: adjacent targets are melee-only; ranged covers the remaining
    // visible tiles out to 5. The two layers never overlap.
    expect(group.melee.maxReach).toBe(1);
    expect(group.ranged.maxReach).toBe(5);
    expect(group.melee.bands.map((band) => band.reach)).toEqual([1]);
    expect(group.ranged.bands.map((band) => band.reach)).toEqual([5]);
    const meleeTiles = group.melee.bands.flatMap((band) => band.tiles);
    const rangedTiles = group.ranged.bands.flatMap((band) => band.tiles);
    expect(meleeTiles.length).toBeGreaterThan(0);
    expect(meleeTiles.every((tile) => distance(soldier.tile, tile) === 1)).toBe(true);
    expect(
      rangedTiles.every(
        (tile) => distance(soldier.tile, tile) > 1 && distance(soldier.tile, tile) <= 5,
      ),
    ).toBe(true);
    const expectedRanged = TILES.filter(
      (tile) =>
        tile !== soldier.tile &&
        distance(soldier.tile, tile) > 1 &&
        distance(soldier.tile, tile) <= 5 &&
        canSee(soldier.tile, soldier.facing, tile, soldier.blindness),
    );
    expect([...rangedTiles].sort((a, b) => a - b)).toEqual(expectedRanged);
    expect(meleeTiles.some((tile) => rangedTiles.includes(tile))).toBe(false);
    expect(tilesOf(group)).toEqual(
      TILES.filter(
        (tile) =>
          tile !== soldier.tile &&
          distance(soldier.tile, tile) <= 5 &&
          canSee(soldier.tile, soldier.facing, tile, soldier.blindness),
      ),
    );
  });

  it('keeps melee and thrown layers separate where their coverage would overlap', () => {
    const state = game('men-at-arms');
    const spear = state.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'spear'),
    )!;
    spear.tile = 13;
    spear.facing = NORTH;
    const group = plannedAttackGroups(state, 0, attackDraft(state)).find(
      (candidate) => candidate.soldierId === spear.id,
    )!;
    expect(group.melee.maxReach).toBe(2);
    expect(group.ranged.maxReach).toBe(3);
    const meleeTiles = group.melee.bands.flatMap((band) => band.tiles);
    const rangedTiles = group.ranged.bands.flatMap((band) => band.tiles);
    expect(meleeTiles.length).toBeGreaterThan(0);
    expect(meleeTiles.every((tile) => distance(spear.tile, tile) === 2)).toBe(true);
    // Spear reach 2 is always melee. Thrown range 3 claims only the distance-3
    // tiles melee cannot reach; adjacent tiles cannot be attacked at all.
    expect(rangedTiles.every((tile) => distance(spear.tile, tile) === 3)).toBe(true);
    expect(rangedTiles.length).toBeGreaterThan(0);
    expect(meleeTiles.some((tile) => rangedTiles.includes(tile))).toBe(false);
    expect(tilesOf(group)).toEqual(
      TILES.filter(
        (tile) =>
          tile !== spear.tile &&
          distance(spear.tile, tile) >= 2 &&
          distance(spear.tile, tile) <= 3 &&
          canSee(spear.tile, spear.facing, tile, spear.blindness),
      ),
    );
  });

  it('excludes tiles on the outer edges of the vision cone', () => {
    const state = game('men-at-arms');
    const spear = state.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'spear'),
    )!;
    spear.tile = 13;
    spear.facing = NORTH;
    const group = plannedAttackGroups(state, 0, attackDraft(state)).find(
      (candidate) => candidate.soldierId === spear.id,
    )!;
    const tiles = tilesOf(group);
    // From 13 facing north, 3 and 23 lie on the outer cone edges (between a
    // visible and a hidden sector); 6 is on the internal N/NE boundary. The
    // adjacent tiles 7, 12 and 18 are outside the spear's 2-3 tile reach.
    expect(tiles).toEqual([1, 2, 5, 6, 10, 11, 16, 17, 21, 22]);
    expect(tiles).not.toContain(3);
    expect(tiles).not.toContain(23);
    expect(tiles).toContain(6);
  });

  it('stops at the flanking-tile cone edge for tile 19 and its mirror', () => {
    const state = game('men-at-arms');
    const spear = state.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'spear'),
    )!;
    const groupAt = (tile: number, facing: typeof NORTH | typeof SOUTH_EAST | typeof NORTH_WEST) => {
      spear.tile = tile;
      spear.facing = facing;
      return plannedAttackGroups(state, 0, attackDraft(state)).find(
        (candidate) => candidate.soldierId === spear.id,
      )!;
    };

    // 11 facing tile 6 (south-east): the right edge passes through 12 and
    // continues along 13/14; 19 is just beyond that edge.
    const right = groupAt(11, SOUTH_EAST);
    const rightTiles = tilesOf(right);
    expect(rightTiles).toContain(14);
    expect(rightTiles).not.toContain(19);
    expect(rightTiles).not.toContain(18);

    // Mirror: 14 facing tile 19 (north-west) cannot reach tile 6.
    const mirror = groupAt(14, NORTH_WEST);
    const mirrorTiles = tilesOf(mirror);
    expect(mirrorTiles).toContain(11);
    expect(mirrorTiles).not.toContain(6);
  });

  it('marks living enemies standing inside the envelope as possible targets', () => {
    const state = game();
    const soldier = firstOwned(state);
    soldier.tile = 12;
    soldier.facing = SOUTH;
    const enemy = state.soldiers.find((candidate) => candidate.owner === 1)!;
    const targetTile = TILES.find(
      (tile) =>
        tile !== soldier.tile &&
        distance(soldier.tile, tile) <= 5 &&
        distance(soldier.tile, tile) > 1 &&
        canSee(soldier.tile, soldier.facing, tile, soldier.blindness),
    )!;
    const outside = TILES.find(
      (tile) =>
        tile !== soldier.tile &&
        !canSee(soldier.tile, soldier.facing, tile, soldier.blindness),
    )!;
    enemy.tile = targetTile;
    const group = plannedAttackGroups(state, 0, attackDraft(state)).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.targetTiles).toContain(targetTile);
    expect(group.targetTiles).not.toContain(outside);
  });

  it('does not move a grappled soldier or change facing before an Attack', () => {
    const state = game();
    const soldier = firstOwned(state);
    soldier.tile = 12;
    soldier.facing = NORTH;
    soldier.grapple = { kind: 'bolas', bolas: { kind: 'tool', id: 'bolas', uid: 'bolas-1', hp: null } };
    let draft = attackDraft(state);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    const group = plannedAttackGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.orders).toEqual([1]);
    expect(group.tile).toBe(12);
    expect(group.facing).toBe(NORTH);
  });
});
