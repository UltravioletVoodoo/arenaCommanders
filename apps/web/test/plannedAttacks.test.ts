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
  plannedAttackGroups,
} from '../src/match/plannedAttacks';
import {
  createPlanDraft,
  setMoveDestination,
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

describe('planned Attack groups', () => {
  it('groups both default Attack orders at the starting tile and facing', () => {
    const state = game('men-at-arms');
    const soldier = firstOwned(state);
    const draft = createPlanDraft(state, 0);
    const groups = plannedAttackGroups(state, 0, draft);
    const mine = groups.find((group) => group.soldierId === soldier.id)!;
    expect(mine.orders).toEqual([0, 1]);
    expect(mine.tile).toBe(soldier.tile);
    expect(mine.facing).toBe(soldier.facing);
    expect(mine.modes.map((mode) => [mode.kind, mode.reach])).toEqual([['melee', 1]]);
    expect(mine.maxReach).toBe(1);
  });

  it('anchors an Attack after a Move at the destination and committed facing', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = createPlanDraft(state, 0);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    const groups = plannedAttackGroups(state, 0, draft).filter(
      (group) => group.soldierId === soldier.id,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.orders).toEqual([1]);
    expect(groups[0]!.tile).toBe(13);
    expect(groups[0]!.facing).toBe(2);
  });

  it('keeps an Attack before a Move at the origin, alongside the later Move', () => {
    const state = game();
    const soldier = firstOwned(state);
    let draft = createPlanDraft(state, 0);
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
    let draft = createPlanDraft(state, 0);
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
    const draft = createPlanDraft(state, 0);
    const group = plannedAttackGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;

    // Longbow: melee reach 1 plus ranged reach 5, so adjacent visible tiles are
    // in the short band and the rest in the long band.
    expect(group.bands.map((band) => band.reach)).toEqual([1, 5]);
    const expected = TILES.filter(
      (tile) =>
        tile !== soldier.tile &&
        distance(soldier.tile, tile) <= 5 &&
        canSee(soldier.tile, soldier.facing, tile, soldier.blindness),
    );
    const actual = group.bands.flatMap((band) => band.tiles).sort((a, b) => a - b);
    expect(actual).toEqual(expected);
    expect(group.bands[0]!.tiles.every((tile) => distance(soldier.tile, tile) === 1)).toBe(true);
  });

  it('excludes tiles on the outer edges of the vision cone', () => {
    const state = game('men-at-arms');
    const spear = state.soldiers.find(
      (soldier) => soldier.owner === 0 && soldier.held.some((item) => item.id === 'spear'),
    )!;
    spear.tile = 13;
    spear.facing = NORTH;
    const group = plannedAttackGroups(state, 0, createPlanDraft(state, 0)).find(
      (candidate) => candidate.soldierId === spear.id,
    )!;
    const tiles = group.bands.flatMap((band) => band.tiles).sort((a, b) => a - b);
    // From 13 facing north, 3 and 23 lie on the outer cone edges (between a
    // visible and a hidden sector); 6 is on the internal N/NE boundary.
    expect(tiles).toEqual([1, 2, 5, 6, 7, 10, 11, 12, 16, 17, 18, 21, 22]);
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
      return plannedAttackGroups(state, 0, createPlanDraft(state, 0)).find(
        (candidate) => candidate.soldierId === spear.id,
      )!;
    };

    // 11 facing tile 6 (south-east): the right edge passes through 12 and
    // continues along 13/14; 19 is just beyond that edge.
    const right = groupAt(11, SOUTH_EAST);
    const rightTiles = right.bands.flatMap((band) => band.tiles);
    expect(rightTiles).toContain(14);
    expect(rightTiles).not.toContain(19);
    expect(rightTiles).not.toContain(18);

    // Mirror: 14 facing tile 19 (north-west) cannot reach tile 6.
    const mirror = groupAt(14, NORTH_WEST);
    const mirrorTiles = mirror.bands.flatMap((band) => band.tiles);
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
    const group = plannedAttackGroups(state, 0, createPlanDraft(state, 0)).find(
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
    let draft = createPlanDraft(state, 0);
    draft = setMoveDestination(draft, soldier.id, 0, 13, [13], 2);
    const group = plannedAttackGroups(state, 0, draft).find(
      (candidate) => candidate.soldierId === soldier.id,
    )!;
    expect(group.orders).toEqual([1]);
    expect(group.tile).toBe(12);
    expect(group.facing).toBe(NORTH);
  });
});
