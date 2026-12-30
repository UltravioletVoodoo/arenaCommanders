import { describe, expect, it } from 'vitest';
import {
  NORTH,
  NORTH_WEST,
  SOUTH,
  SOUTH_EAST,
  SOUTH_WEST,
  areAdjacent,
  distance,
  neighbours,
  type Direction,
} from '../src/board';
import { makeTool, makeWeapon, type Item } from '../src/inventory';
import {
  attackOptionsForAction,
  blockerVariants,
  defenseOptionsFor,
  giveOptionsFor,
  grappleOptionsFor,
  lootOptionsFor,
  shortestPath,
  opponentOf,
  reactionOptionsFor,
  seesTile,
} from '../src/selectors';
import { soldierById } from '../src/index';
import { blankGame, place } from './helpers';

const item = (uid: string, id: Parameters<typeof makeWeapon>[1]) => makeWeapon(uid, id);

describe('vision helpers', () => {
  it('alternates players', () => {
    expect(opponentOf(0)).toBe(1);
    expect(opponentOf(1)).toBe(0);
  });

  it('uses facing and blindness for seesTile', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 12, { facing: 3 });
    // Facing south on 12: 13 (S), 7 (SE), 18 (SW) are visible; 11 (N), 17 (NW) are not.
    expect(seesTile(soldier, 13)).toBe(true);
    expect(seesTile(soldier, 7)).toBe(true);
    expect(seesTile(soldier, 18)).toBe(true);
    expect(seesTile(soldier, 11)).toBe(false);
    expect(seesTile(soldier, 17)).toBe(false);
    expect(seesTile(soldier, 12)).toBe(true);

    soldier.blindness = { left: true, right: false };
    expect(seesTile(soldier, 7)).toBe(false); // left outer sector gone
    expect(seesTile(soldier, 13)).toBe(true);
    expect(seesTile(soldier, 18)).toBe(true);

    soldier.blindness = { left: false, right: true };
    expect(seesTile(soldier, 7)).toBe(true);
    expect(seesTile(soldier, 18)).toBe(false);

    soldier.blindness = { left: true, right: true };
    expect(seesTile(soldier, 13)).toBe(true);
    expect(seesTile(soldier, 7)).toBe(false);
    expect(seesTile(soldier, 18)).toBe(false);
  });
});

describe('blockerVariants', () => {
  it('returns an empty blocker list when the line is clear', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 15);
    expect(blockerVariants(state, attacker, soldierById(state, 'p2-s1'))).toEqual([[]]);
  });

  it('lists blockers in order from the attacker, excluding attacker and target', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s2', 13);
    place(state, 'p2-s3', 14);
    const target = place(state, 'p2-s1', 15);
    expect(blockerVariants(state, attacker, target)).toEqual([['p2-s2', 'p2-s3']]);
  });

  it('ignores dead soldiers and deduplicates identical blocker lists across line variants', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s3', 13); // living blocker
    const dead = place(state, 'p1-s2', 14, { alive: false });
    expect(dead.alive).toBe(false);
    const target = place(state, 'p2-s1', 15);
    expect(blockerVariants(state, attacker, target)).toEqual([['p2-s3']]);
  });

  it('offers one entry per distinct line when the line runs along a hex edge', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s2', 17);
    place(state, 'p2-s3', 18);
    const target = place(state, 'p2-s1', 22);
    const variants = blockerVariants(state, attacker, target);
    const keys = variants.map((v) => v.join(',')).sort();
    expect(keys).toEqual(['p2-s2', 'p2-s3']);
  });
});

describe('attackOptionsForAction', () => {
  it('offers an unarmed soldier a Fist attack, but nothing once dead', () => {
    const state = blankGame();
    const unarmed = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 13);
    const options = attackOptionsForAction(state, unarmed);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({
      label: 'Fist → P2 Soldier 1',
      targets: ['p2-s1'],
      profile: {
        label: 'Fist',
        mode: 'melee',
        damageType: 'bludgeoning',
        unarmed: true,
      },
    });
    unarmed.alive = false;
    expect(attackOptionsForAction(state, unarmed)).toEqual([]);
  });

  it('excludes enemies on the outer edges of the vision cone', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 13, {
      facing: NORTH,
      held: [item('s', 'spear')],
    });
    // From 13 facing north: 3 and 23 sit on the outer NE/SE and SW/NW
    // boundaries; 6 sits on the internal N/NE boundary; 12 is directly ahead.
    place(state, 'p2-s1', 3);
    place(state, 'p2-s2', 23);
    place(state, 'p2-s3', 6);
    place(state, 'p2-s4', 11);

    const targets = new Set(
      attackOptionsForAction(state, attacker).flatMap((option) => option.targets),
    );
    expect(targets.has('p2-s1')).toBe(false);
    expect(targets.has('p2-s2')).toBe(false);
    expect(targets.has('p2-s3')).toBe(true);
    expect(targets.has('p2-s4')).toBe(true);
  });

  it('keeps attacks inside the flanking-tile cone rather than beyond its edge', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 11, {
      facing: SOUTH_EAST,
      held: [item('s', 'spear')],
    });
    place(state, 'p2-s1', 19); // just beyond the right edge ray through 12
    expect(
      attackOptionsForAction(state, attacker).filter((option) =>
        option.targets.includes('p2-s1'),
      ),
    ).toEqual([]);

    // The board-mirror pair: 14 facing 19 cannot reach 6.
    attacker.tile = 14;
    attacker.facing = NORTH_WEST;
    place(state, 'p2-s1', 6);
    expect(
      attackOptionsForAction(state, attacker).filter((option) =>
        option.targets.includes('p2-s1'),
      ),
    ).toEqual([]);
  });

  it('enumerates dagger melee Flurry pairs and piercing attacks only against visible adjacent enemies', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d', 'dagger')],
    });
    place(state, 'p2-s1', 13); // adjacent, visible
    place(state, 'p2-s2', 7); // adjacent, visible
    place(state, 'p2-s3', 18); // adjacent, visible
    place(state, 'p2-s4', 11); // adjacent, behind the attacker

    const melee = attackOptionsForAction(state, attacker).filter((o) => o.profile.mode === 'melee');
    const flurry = melee.filter((o) => o.profile.flurry);
    const piercing = melee.filter((o) => !o.profile.flurry && o.profile.backstabProperty);

    // Three visible adjacent enemies: 3x3 ordered pairs with repetition.
    // Against unarmoured targets the single-target piercing attack is
    // dominated by the same-target Flurry, so only the Flurry options remain.
    expect(flurry).toHaveLength(9);
    expect(piercing).toHaveLength(0);
    expect(melee).toHaveLength(9);
    for (const option of flurry) {
      expect(option.profile.damageType).toBe('slashing');
      expect(option.targets).toHaveLength(2);
      for (const target of option.targets) {
        expect(['p2-s1', 'p2-s2', 'p2-s3']).toContain(target);
      }
    }
    const pairs = flurry.map((o) => o.targets.join('+'));
    expect(pairs).toContain('p2-s1+p2-s1');
    expect(pairs).toContain('p2-s1+p2-s2');
    expect(pairs).toContain('p2-s2+p2-s1');
    expect(pairs).not.toContain('p2-s1+p2-s4');
    for (const option of piercing) {
      expect(option.profile.damageType).toBe('piercing');
      expect(option.targets).toHaveLength(1);
      expect(option.targets[0]).not.toBe('p2-s4');
    }
  });

  it('adds thrown dagger options against every visible enemy 2-3 tiles away', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d', 'dagger')],
    });
    place(state, 'p2-s1', 13); // distance 1: melee range, cannot throw
    place(state, 'p2-s2', 7); // distance 1: melee range, cannot throw
    place(state, 'p2-s3', 14); // distance 2, visible
    place(state, 'p2-s4', 9); // distance 3, visible
    place(state, 'p1-s2', 15); // ally: never a target

    const thrown = attackOptionsForAction(state, attacker).filter((o) => o.profile.mode === 'thrown');
    expect(thrown.map((o) => o.targets[0]).sort()).toEqual(['p2-s3', 'p2-s4']);
    for (const option of thrown) {
      expect(option.profile.damageType).toBe('piercing');
      expect(option.profile.flurry).toBe(false);
      expect(option.profile.backstabProperty).toBe(false);
    }
  });

  it('offers the spear only at exactly distance 2 in melee', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('sp', 'spear')],
    });
    place(state, 'p2-s1', 13); // distance 1
    place(state, 'p2-s2', 14); // distance 2, visible
    place(state, 'p2-s3', 8); // distance 2, visible
    place(state, 'p2-s4', 9); // distance 3, visible

    const melee = attackOptionsForAction(state, attacker).filter((o) => o.profile.mode === 'melee');
    expect(melee.map((o) => o.targets[0]).sort()).toEqual(['p2-s2', 'p2-s3']);
    for (const option of melee) {
      expect(option.profile.damageType).toBe('piercing');
      expect(option.profile.label).toBe('Spear');
    }
    // The spear is throwable, but its melee profile already reaches targets
    // exactly 2 tiles away, so only the distance-3 target can be thrown at.
    // Adjacent enemies cannot be targeted by a throw either; a target in melee
    // reach never gets a separate ranged/thrown option against it.
    const thrown = attackOptionsForAction(state, attacker).filter((o) => o.profile.mode === 'thrown');
    expect(thrown.map((o) => o.targets[0])).toEqual(['p2-s4']);
    expect(thrown.some((o) => o.targets[0] === 'p2-s1')).toBe(false);
    expect(thrown.some((o) => o.targets[0] === 'p2-s2')).toBe(false);
    expect(thrown.some((o) => o.targets[0] === 'p2-s3')).toBe(false);
  });

  it('offers the longbow as an improvised melee bash and as a ranged weapon only with arrows', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('b', 'longbow')],
    });
    place(state, 'p2-s1', 13); // adjacent, visible
    place(state, 'p2-s2', 15); // distance 3, visible
    place(state, 'p2-s3', 11); // behind the attacker

    const withoutArrows = attackOptionsForAction(state, attacker);
    expect(withoutArrows.every((o) => o.profile.mode === 'improvised')).toBe(true);
    expect(withoutArrows.map((o) => o.targets[0])).toEqual(['p2-s1']);
    expect(withoutArrows[0]!.profile).toMatchObject({
      damageType: 'bludgeoning',
      damagesWeapon: true,
    });

    attacker.ammo.arrow = 3;
    const withArrows = attackOptionsForAction(state, attacker);
    const ranged = withArrows.filter((o) => o.profile.mode === 'ranged');
    // The adjacent enemy on 13 is bash-only; the enemy on 15 is 3 tiles away.
    expect(ranged.map((o) => o.targets[0]).sort()).toEqual(['p2-s2']);
    for (const option of ranged) {
      expect(option.profile.damageType).toBe('piercing');
    }
  });

  it('lists blockers between shooter and target and requires ammunition for the sling', () => {
    const state = blankGame();
    const shooter = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('b', 'longbow')],
      ammo: { arrow: 5, bullet: 1 },
    });
    place(state, 'p2-s2', 13); // blocker and visible enemy at distance 1
    place(state, 'p2-s3', 14); // blocker and visible enemy at distance 2
    place(state, 'p2-s1', 15); // intended target at distance 3
    place(state, 'p2-s4', 11); // behind: not visible

    const ranged = attackOptionsForAction(state, shooter).filter((o) => o.profile.mode === 'ranged');
    const vs15 = ranged.find((o) => o.targets[0] === 'p2-s1');
    const vs14 = ranged.find((o) => o.targets[0] === 'p2-s3');
    const vs13 = ranged.find((o) => o.targets[0] === 'p2-s2');
    expect(vs15?.blockerVariants).toEqual([['p2-s2', 'p2-s3']]);
    expect(vs14?.blockerVariants).toEqual([['p2-s2']]);
    expect(vs13).toBeUndefined(); // adjacent: ranged attacks cannot target melee range
    expect(ranged.some((o) => o.targets[0] === 'p2-s4')).toBe(false);

    // Sling: no bullets, no shot but a Fist at the adjacent visible enemy;
    // with bullets, bludgeoning shots 2-3 tiles away join the Fist option.
    shooter.held = [makeWeapon('sl', 'sling')];
    shooter.ammo.bullet = 0;
    const unloaded = attackOptionsForAction(state, shooter);
    expect(unloaded).toHaveLength(1);
    expect(unloaded.every((o) => o.profile.unarmed)).toBe(true);
    shooter.ammo.bullet = 1;
    const sling = attackOptionsForAction(state, shooter);
    const slingRanged = sling.filter((o) => o.profile.mode === 'ranged');
    expect(slingRanged).toHaveLength(2);
    expect(slingRanged.every((o) => o.profile.damageType === 'bludgeoning')).toBe(true);
    expect(sling.filter((o) => o.profile.unarmed)).toHaveLength(1);
  });

  it('folds equally-direct firing lines into one option marked random', () => {
    const state = blankGame();
    const shooter = place(state, 'p1-s1', 12, {
      facing: SOUTH_WEST,
      held: [item('b', 'longbow')],
      ammo: { arrow: 2, bullet: 0 },
    });
    place(state, 'p1-s2', 17);
    place(state, 'p1-s3', 18);
    place(state, 'p2-s1', 22);

    const vs22 = attackOptionsForAction(state, shooter).filter(
      (o) => o.profile.mode === 'ranged' && o.targets[0] === 'p2-s1',
    );
    expect(vs22).toHaveLength(1);
    expect(vs22[0]!.blockerVariants.map((v) => v.join(',')).sort()).toEqual([
      'p1-s2',
      'p1-s3',
    ]);
    expect(vs22[0]!.label).toMatch(/ \(random line\)$/);
  });

  it('offers one longsword mode per target, chosen by that target armour', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('l', 'longsword')],
    });
    const mail = place(state, 'p2-s1', 13, {
      armor: [{ id: 'chainmail', damage: 0 }],
    });
    const plate = place(state, 'p2-s2', 7, {
      armor: [{ id: 'fullPlate', damage: 0 }],
    });
    const bare = place(state, 'p2-s3', 18);

    const melee = attackOptionsForAction(state, attacker).filter((o) => o.profile.mode === 'melee');
    expect(melee).toHaveLength(3);
    const forTarget = (id: string) =>
      melee.find((o) => o.targets.length === 1 && o.targets[0] === id)!;
    expect(forTarget(mail.id).profile).toMatchObject({
      damageType: 'piercing',
      secondary: null,
      label: 'Longsword',
    });
    expect(forTarget(plate.id).profile).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
      label: 'Longsword',
    });
    expect(forTarget(bare.id).profile).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
      label: 'Longsword',
    });
  });

  it('collapses identical attack options from two identical weapons', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d1', 'dagger'), item('d2', 'dagger')],
    });
    place(state, 'p2-s1', 13, { armor: [{ id: 'chainmail', damage: 0 }] });
    place(state, 'p2-s2', 14);
    const options = attackOptionsForAction(state, attacker);
    // One dagger's piercing attack (chainmail makes piercing dominate Flurry)
    // and thrown at B (distance 2); the twin adds nothing.
    expect(options).toHaveLength(2);
    expect(options.every((o) => o.weaponUid === 'd1')).toBe(true);
  });

  it('collapses dominated dagger modes by armour and Backstab', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d', 'dagger')],
    });
    const target = place(state, 'p2-s1', 13, { facing: NORTH });

    const singleTarget = () =>
      attackOptionsForAction(state, attacker).filter(
        (option) => option.profile.mode === 'melee' && option.targets.every((id) => id === target.id),
      );

    // Unarmoured: Flurry dominates piercing, even when Backstab would apply.
    expect(singleTarget().map((o) => o.profile.flurry)).toEqual([true]);
    target.facing = SOUTH; // target cannot see attacker behind them
    expect(singleTarget().map((o) => o.profile.flurry)).toEqual([true]);

    // Chainmail is vulnerable to piercing: piercing dominates Flurry.
    target.armor = [{ id: 'chainmail', damage: 0 }];
    expect(singleTarget().map((o) => o.profile.damageType)).toEqual(['piercing']);

    // Armoured and unseen: Backstab/piercing dominates Flurry.
    target.facing = NORTH;
    expect(singleTarget().map((o) => o.profile.damageType)).toEqual(['piercing']);
  });

  it('resolves the longsword against the outermost layer of stacked armour', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('l', 'longsword')],
    });
    const target = place(state, 'p2-s1', 13, {
      armor: [
        { id: 'gambeson', damage: 0 },
        { id: 'chainmail', damage: 0 },
      ],
    });
    const mode = () =>
      attackOptionsForAction(state, attacker).find(
        (option) => option.profile.mode === 'melee' && option.targets[0] === target.id,
      )!.profile.damageType;

    expect(mode()).toBe('piercing');
    target.armor = [
      { id: 'chainmail', damage: 0 },
      { id: 'fullPlate', damage: 0 },
    ];
    expect(mode()).toBe('slashing');
  });

  it('keeps identical weapons distinct when their durability differs', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('a1', 'axe'), item('a2', 'axe')],
    });
    place(state, 'p2-s1', 13);
    place(state, 'p2-s2', 14);
    // Each fresh axe (2 HP): melee at 13 + thrown at 14, deduplicated across
    // the twins.
    expect(attackOptionsForAction(state, attacker)).toHaveLength(2);
    attacker.held = [{ ...item('a1', 'axe'), hp: 2 }, { ...item('a2', 'axe'), hp: 1 }];
    // Different HP means different future durability outcomes: keep both.
    expect(attackOptionsForAction(state, attacker)).toHaveLength(4);
  });

  it('gives shield- and bolas-only soldiers only the Fist fallback', () => {
    const state = blankGame();
    const attacker = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeTool('sh', 'shield')],
    });
    place(state, 'p2-s1', 13);
    for (const held of [[makeTool('sh', 'shield')], [makeTool('bo', 'bolas')]]) {
      attacker.held = held;
      const options = attackOptionsForAction(state, attacker);
      expect(options).toHaveLength(1);
      expect(options[0]!.profile).toMatchObject({
        label: 'Fist',
        damageType: 'bludgeoning',
        unarmed: true,
      });
    }
  });
});

describe('shortestPath', () => {
  function mover(state = blankGame()) {
    // Park other soldiers away from the centre via blankGame, then only the mover lives.
    return place(state, 'p1-s1', 12, { facing: SOUTH });
  }

  it('returns a single shortest path to a reachable destination', () => {
    const state = blankGame();
    const soldier = mover(state);
    const path = shortestPath(state, soldier, 15); // distance 3, speed 4
    expect(path).toEqual({
      steps: [13, 14, 15],
      endTile: 15,
      distanceToDestination: 0,
    });
    // Every step is adjacent, starting from 12.
    let prev = 12;
    for (const step of path.steps) {
      expect(areAdjacent(prev, step)).toBe(true);
      prev = step;
    }

    expect(shortestPath(state, soldier, 13)).toEqual({
      steps: [13],
      endTile: 13,
      distanceToDestination: 0,
    });
    expect(shortestPath(state, soldier, 12)).toEqual({
      steps: [],
      endTile: 12,
      distanceToDestination: 0,
    });
  });

  it('is deterministic for the same board', () => {
    const first = blankGame();
    const firstSoldier = mover(first);
    const second = blankGame();
    const secondSoldier = mover(second);
    const a = shortestPath(first, firstSoldier, 9, 4);
    const b = shortestPath(second, secondSoldier, 9, 4);
    expect(a).toEqual(b);
    expect(a.steps.length).toBe(distance(12, 9));
    expect(shortestPath(first, firstSoldier, 9, 4)).toEqual(a);
  });

  it('respects an explicit step budget and origin', () => {
    const state = blankGame();
    const soldier = mover(state);
    // One step toward 15 ends on 13, distance 2 from the destination.
    expect(shortestPath(state, soldier, 15, 1)).toMatchObject({
      steps: [13],
      endTile: 13,
      distanceToDestination: 2,
    });
    // Starting from another tile with a larger budget reaches 15.
    expect(shortestPath(state, soldier, 15, 4, 11)).toEqual({
      steps: [12, 13, 14, 15],
      endTile: 15,
      distanceToDestination: 0,
    });
  });

  it('falls back to reachable tiles at minimum distance when the destination is too far', () => {
    const state = blankGame();
    const soldier = mover(state);
    soldier.injuries.push({ uid: 'i1', kind: 'brokenLeg' }, { uid: 'i2', kind: 'brokenLeg' }); // speed 0
    expect(shortestPath(state, soldier, 15)).toEqual({
      steps: [],
      endTile: 12,
      distanceToDestination: 3,
    });

    soldier.injuries = [];
    // Warhammer 30 lb -> encumbrance 1 -> speed 3: tile 15 (distance 3) is reachable.
    soldier.stowed.push(item('t', 'warhammer'));
    expect(shortestPath(state, soldier, 15).endTile).toBe(15);

    // +Longsword 20 + 3 bullets 15 = 65 lb -> encumbrance 2 -> speed 2.
    // 15 is now unreachable; the nearest reachable tile is 14 (12 -> 13 -> 14).
    soldier.stowed.push(item('s', 'longsword'));
    soldier.ammo.bullet = 3;
    expect(shortestPath(state, soldier, 15)).toMatchObject({
      steps: [13, 14],
      endTile: 14,
      distanceToDestination: 1,
    });

    // +Shield 20 + 35 arrows 35 = 120 lb -> encumbrance 3 -> speed 1.
    // Only tile 13 (distance 2 from 15) is reachable at the minimum distance.
    soldier.stowed.push(makeTool('s2', 'shield'));
    soldier.ammo.arrow = 35;
    expect(shortestPath(state, soldier, 15)).toMatchObject({
      steps: [13],
      endTile: 13,
      distanceToDestination: 2,
    });
  });

  it('ignores living soldiers during planning, including allies', () => {
    const state = blankGame();
    const soldier = mover(state);
    soldier.injuries.push({ uid: 'i1', kind: 'brokenLeg' }); // base 4 -> speed 2
    place(state, 'p1-s2', 13); // ally currently blocking the south column
    // The move is planned through the occupied tile; execution blocks only if
    // the ally is still there when the step is taken.
    const path = shortestPath(state, soldier, 14);
    expect(path).toEqual({ steps: [13, 14], endTile: 14, distanceToDestination: 0 });
    expect(path.steps).toContain(13);
  });

  it('allows an occupied destination because the occupant may move first', () => {
    const state = blankGame();
    const soldier = mover(state);
    soldier.injuries.push(
      { uid: 'i1', kind: 'impaled' },
      { uid: 'i2', kind: 'impaled' },
      { uid: 'i3', kind: 'impaled' },
    ); // encumbrance 3 -> speed 1
    place(state, 'p2-s1', 13, { alive: true });
    const path = shortestPath(state, soldier, 13);
    expect(path).toEqual({ steps: [13], endTile: 13, distanceToDestination: 0 });
  });

  it('uses speed 0 gracefully for a non-own destination', () => {
    const state = blankGame();
    const soldier = mover(state);
    soldier.injuries.push({ uid: 'i1', kind: 'brokenLeg' }, { uid: 'i2', kind: 'brokenLeg' });
    expect(shortestPath(state, soldier, 13)).toEqual({
      steps: [],
      endTile: 12,
      distanceToDestination: 1,
    });
  });
});

describe('reactionOptionsFor', () => {
  function reactorSetup(held: Item[], facing: Direction = 3) {
    const state = blankGame();
    // Reactor is Player 2 at tile 11 facing south, so it sees tile 12 directly south.
    const reactor = place(state, 'p2-s1', 11, { facing, held });
    return { state, reactor };
  }

  it('offers an Opportunity Attack when a visible enemy leaves reach', () => {
    const { state, reactor } = reactorSetup([item('l', 'longsword')]);
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    // 12 (adjacent to 11) -> 7 (distance 2 from 11).
    const options = reactionOptionsFor(state, mover, 12, 7);
    expect(options).toHaveLength(1);
    expect(options.every((o) => o.reactorId === reactor.id)).toBe(true);
    expect(options.every((o) => o.reason === 'opportunity')).toBe(true);
    expect(options.every((o) => o.option.profile.mode === 'melee')).toBe(true);
    expect(options.every((o) => o.option.targets.length === 1 && o.option.targets[0] === mover.id)).toBe(true);
    expect(options[0]!.option.profile.damageType).toBe('slashing');
  });

  it('resolves a longsword reaction mode against the mover outermost armour', () => {
    const { state } = reactorSetup([item('l', 'longsword')]);
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    mover.armor = [{ id: 'chainmail', damage: 0 }];
    expect(reactionOptionsFor(state, mover, 12, 7)[0]!.option.profile).toMatchObject({
      damageType: 'piercing',
      secondary: null,
    });
    mover.armor = [
      { id: 'chainmail', damage: 0 },
      { id: 'fullPlate', damage: 0 },
    ];
    expect(reactionOptionsFor(state, mover, 12, 7)[0]!.option.profile).toMatchObject({
      damageType: 'slashing',
      secondary: 'bludgeoning',
    });
  });

  it('offers a Pre-Emptive Strike when a shorter-armed enemy enters reach', () => {
    const { state } = reactorSetup([item('l', 'longsword')]);
    // Mover starts distance 2 from the reactor and steps into distance 1.
    const unarmed = place(state, 'p1-s1', 13, { facing: 0 });
    const pre = reactionOptionsFor(state, unarmed, 13, 12);
    expect(pre).toHaveLength(1);
    expect(pre.every((o) => o.reason === 'preEmptive')).toBe(true);

    // Same-length mover: no Pre-Emptive (longsword length 1 is not longer than 1).
    unarmed.held = [item('a', 'axe')];
    expect(reactionOptionsFor(state, unarmed, 13, 12)).toEqual([]);

    // Longer mover: no Pre-Emptive.
    unarmed.held = [item('sp', 'spear')];
    expect(reactionOptionsFor(state, unarmed, 13, 12)).toEqual([]);

    // A dagger-wielding mover is length 0, so the longsword still Pre-Empts.
    unarmed.held = [item('d', 'dagger')];
    expect(reactionOptionsFor(state, unarmed, 13, 12)).toHaveLength(1);
  });

  it('gives the spear reach exactly 2 for both reactions', () => {
    // Reactor at 11 with a spear reaches tiles at distance exactly 2.
    const { state } = reactorSetup([item('sp', 'spear')]);
    const mover = place(state, 'p1-s1', 13, { facing: 0 }); // distance 2 from 11

    // Closing 13 -> 12 leaves reach 2: Opportunity Attack.
    const closing = reactionOptionsFor(state, mover, 13, 12);
    expect(closing).toHaveLength(1);
    expect(closing[0]!.reason).toBe('opportunity');

    // Opening 12 -> 13 enters reach at distance 2: Pre-Emptive since spear (2) > weapon length.
    mover.tile = 12;
    mover.held = [item('a', 'axe')]; // length 1 < 2
    const opening = reactionOptionsFor(state, mover, 12, 13);
    expect(opening).toHaveLength(1);
    expect(opening[0]!.reason).toBe('preEmptive');

    // A longer or equal mover (another spear, length 2) is not pre-empted.
    mover.held = [item('sp2', 'spear')];
    expect(reactionOptionsFor(state, mover, 12, 13)).toEqual([]);
  });

  it('requires the reactor to see the mover on the tile they are leaving', () => {
    const state = blankGame();
    place(state, 'p2-s1', 11, { facing: 0, held: [item('l', 'longsword')] }); // facing north, away from 12
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    expect(reactionOptionsFor(state, mover, 12, 7)).toEqual([]);

    // Blindness can also hide the mover: left blindness removes the SE sector.
    const reactor = soldierById(state, 'p2-s1');
    reactor.facing = 3; // south
    reactor.blindness = { left: true, right: false }; // loses SE sector
    // Prev tile 12 is straight south and still visible: reaction offered.
    expect(reactionOptionsFor(state, mover, 12, 7)).toHaveLength(1);
    // Tile 6 is in the reactor's SE-only sector and adjacent to it; stepping 6 -> 1
    // would leave reach, but the blinded reactor cannot see the mover on 6.
    const other = place(state, 'p1-s2', 6, { facing: 0 });
    expect(reactionOptionsFor(state, other, 6, 1)).toEqual([]);
    reactor.blindness = { left: false, right: false };
    expect(reactionOptionsFor(state, other, 6, 1)).toHaveLength(1);
  });

  it('skips dead, concussed, or already-reacted reactor and same-side soldiers', () => {
    const { state, reactor } = reactorSetup([item('l', 'longsword')]);
    const mover = place(state, 'p1-s1', 13, { facing: 0 });
    expect(reactionOptionsFor(state, mover, 13, 12)).toHaveLength(1);

    reactor.reactionAvailable = false;
    expect(reactionOptionsFor(state, mover, 13, 12)).toEqual([]);
    reactor.reactionAvailable = true;

    reactor.injuries.push({ uid: 'c', kind: 'concussed' });
    expect(reactionOptionsFor(state, mover, 13, 12)).toEqual([]);
    reactor.injuries = [];

    reactor.alive = false;
    expect(reactionOptionsFor(state, mover, 13, 12)).toEqual([]);
    reactor.alive = true;

    place(state, 'p2-s2', 12, { facing: 3, held: [item('l2', 'longsword')] });
    // Another P2 soldier on the next tile also triggers (Opportunity Attack as 13 -> 12 leaves its reach).
    expect(reactionOptionsFor(state, mover, 13, 12).map((o) => o.reactorId)).toEqual([
      'p2-s1',
      'p2-s2',
    ]);
    // A P1 ally of the mover does not react to the P1 mover.
    place(state, 'p1-s2', 12, { facing: 3, held: [item('l3', 'longsword')] });
    expect(reactionOptionsFor(state, mover, 13, 12).every((o) => o.reactorId.startsWith('p2-'))).toBe(true);
  });

  it('offers the longbow improvised bash, and falls back to Fist for sling or shield', () => {
    const state = blankGame();
    const bowman = place(state, 'p2-s1', 11, { facing: 3, held: [item('b', 'longbow')] });
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    const options = reactionOptionsFor(state, mover, 12, 7);
    expect(options).toHaveLength(1);
    expect(options[0]!.option.profile).toMatchObject({
      mode: 'improvised',
      damageType: 'bludgeoning',
      damagesWeapon: true,
    });

    for (const held of [
      [item('sl', 'sling')],
      [makeTool('sh', 'shield')],
    ]) {
      bowman.held = held;
      const fallback = reactionOptionsFor(state, mover, 12, 7);
      expect(fallback).toHaveLength(1);
      expect(fallback[0]!.option.profile).toMatchObject({
        label: 'Fist',
        mode: 'melee',
        damageType: 'bludgeoning',
        unarmed: true,
      });
    }
  });

  it('enumerates each weapon profile: slashing dagger reactions declare a Flurry on the mover', () => {
    const { state } = reactorSetup([item('d', 'dagger')]);
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    const options = reactionOptionsFor(state, mover, 12, 7);
    expect(options).toHaveLength(2);
    const flurry = options.find((o) => o.option.profile.flurry)!;
    expect(flurry.option.targets).toEqual([mover.id, mover.id]);
    const piercing = options.find((o) => !o.option.profile.flurry)!;
    expect(piercing.option.targets).toEqual([mover.id]);
    expect(piercing.option.profile.backstabProperty).toBe(true);
  });

  it('returns nothing if the mover is dead or no step is being taken', () => {
    const { state } = reactorSetup([item('l', 'longsword')]);
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    expect(reactionOptionsFor(state, mover, 12, 12)).toEqual([]);
    mover.alive = false;
    expect(reactionOptionsFor(state, mover, 12, 7)).toEqual([]);
  });

  it('only triggers for reactors on the opposite side of the mover', () => {
    const { state } = reactorSetup([item('l', 'longsword')]);
    const mover = place(state, 'p1-s1', 12, { facing: 3 });
    // Reactor P2 at 11 facing S triggers on P1 mover. If the mover were P2, it would not.
    const p2mover = place(state, 'p2-s2', 12, { facing: 3 });
    expect(reactionOptionsFor(state, p2mover, 12, 7)).toEqual([]);
    expect(reactionOptionsFor(state, mover, 12, 7)).toHaveLength(1);
  });

  it('neighbours() sanity for tiles used above', () => {
    expect(neighbours(12)).toEqual([11, 6, 7, 13, 18, 17]);
  });
});

describe('defenseOptionsFor', () => {
  function setup(defenderHeld: Item[]) {
    const state = blankGame();
    const defender = place(state, 'p1-s1', 12, { facing: SOUTH, held: defenderHeld });
    const attacker = place(state, 'p2-s1', 13, { facing: 0 });
    return { state, defender, attacker };
  }

  it('offers Dodge and each eligible parry item when the defender sees the attacker', () => {
    const { state, defender, attacker } = setup([item('d', 'dagger'), makeTool('sh', 'shield')]);
    const options = defenseOptionsFor(state, defender, attacker);
    expect(options.map((o) => o.reaction)).toEqual(['none', 'dodge', 'parry', 'parry']);
    expect(options[2]!.itemUid).toBe('d');
    expect(options[3]!.itemUid).toBe('sh');
    // Dagger (5) + shield (20) = 25 lb -> encumbrance level 1.
    expect(options[1]!.label).toContain('d4 > 1');
  });

  it('offers no parry for a sling or bolas, but still offers Dodge', () => {
    const { state, defender, attacker } = setup([item('sl', 'sling'), makeTool('bo', 'bolas')]);
    const options = defenseOptionsFor(state, defender, attacker);
    expect(options.map((o) => o.reaction)).toEqual(['none', 'dodge']);
  });

  it('allows the longbow to parry (D22)', () => {
    const { state, defender, attacker } = setup([item('b', 'longbow')]);
    const parry = defenseOptionsFor(state, defender, attacker).find((o) => o.reaction === 'parry');
    expect(parry?.itemUid).toBe('b');
  });

  it('withholds Dodge and Parry while grappled', () => {
    const { state, defender, attacker } = setup([makeTool('sh', 'shield')]);
    defender.grapple = { kind: 'melee', grapplerId: attacker.id };
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual(['none']);
    defender.held = [];
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual(['none']);
  });

  it('offers only Take the hit when the defender cannot see the attacker', () => {
    const { state, defender, attacker } = setup([item('l', 'longsword')]);
    defender.facing = 0; // faces north, attacker is south
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual(['none']);
  });

  it('offers only Take the hit when concussed or out of reactions', () => {
    const { state, defender, attacker } = setup([item('l', 'longsword')]);
    defender.reactionAvailable = false;
    expect(defenseOptionsFor(state, defender, attacker)).toHaveLength(1);
    defender.reactionAvailable = true;
    defender.injuries.push({ uid: 'c', kind: 'concussed' });
    expect(defenseOptionsFor(state, defender, attacker)).toHaveLength(1);
  });

  it('returns only Take the hit for a dead defender', () => {
    const { state, defender, attacker } = setup([item('l', 'longsword')]);
    defender.alive = false;
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual(['none']);
  });

  it('reports the encumbrance level in the dodge option', () => {
    const { state, defender, attacker } = setup([makeTool('sh', 'shield')]);
    defender.stowed.push(item('w', 'warhammer'), item('l', 'longsword')); // 50 lb -> level 2
    const dodge = defenseOptionsFor(state, defender, attacker).find((o) => o.reaction === 'dodge');
    expect(dodge?.label).toBe('Dodge (d4 > 2)');
  });

  it('hides Dodge at encumbrance 4+ where it cannot succeed', () => {
    const { state, defender, attacker } = setup([makeTool('sh', 'shield')]);
    defender.injuries.push(
      { uid: 'i1', kind: 'impaled' },
      { uid: 'i2', kind: 'impaled' },
      { uid: 'i3', kind: 'impaled' },
    ); // shield 20 lb is level 1; +3 impaled = level 4
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual([
      'none',
      'parry',
    ]);
  });

  it('collapses identical parry items into one option', () => {
    const { state, defender, attacker } = setup([
      item('d1', 'dagger'),
      item('d2', 'dagger'),
    ]);
    expect(defenseOptionsFor(state, defender, attacker).map((o) => o.reaction)).toEqual([
      'none',
      'dodge',
      'parry',
    ]);
  });
});

describe('grappleOptionsFor', () => {
  it('offers a melee grapple against each adjacent visible ungrappled enemy when a hand is free', () => {
    const state = blankGame();
    const grappler = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p2-s1', 13); // adjacent visible
    place(state, 'p2-s2', 7); // adjacent visible
    place(state, 'p2-s3', 11); // adjacent but behind
    place(state, 'p2-s4', 18, { grapple: { kind: 'melee', grapplerId: 'p2-s1' } }); // already grappled
    place(state, 'p1-s2', 17); // ally, not a target

    const melee = grappleOptionsFor(state, grappler).filter((o) => o.mode === 'melee');
    expect(melee.map((o) => o.targetId).sort()).toEqual(['p2-s1', 'p2-s2']);
    for (const option of melee) expect(option.blockerVariants).toEqual([]);
  });

  it('withholds the melee grapple when both hands are occupied or capacity is gone', () => {
    const state = blankGame();
    const grappler = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeTool('sh', 'shield')],
    });
    place(state, 'p2-s1', 13);
    expect(grappleOptionsFor(state, grappler).filter((o) => o.mode === 'melee')).toHaveLength(1);

    grappler.held.push(item('d', 'dagger')); // both hands full
    expect(grappleOptionsFor(state, grappler).filter((o) => o.mode === 'melee')).toHaveLength(0);

    grappler.held = []; // empty hands but both already holding a grapple victim
    place(state, 'p2-s2', 18, { grapple: { kind: 'melee', grapplerId: grappler.id } });
    place(state, 'p2-s3', 7, { grapple: { kind: 'melee', grapplerId: grappler.id } });
    expect(grappleOptionsFor(state, grappler)).toHaveLength(0);
  });

  it('offers bolas throws against visible ungrappled enemies 2-3 tiles away', () => {
    const state = blankGame();
    const thrower = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeTool('bo', 'bolas'), item('d', 'dagger')], // both hands full: no melee grapple
    });
    place(state, 'p2-s1', 15); // intended target, distance 3, visible
    place(state, 'p2-s2', 13); // adjacent enemy/blocker: cannot be targeted
    place(state, 'p2-s3', 14); // distance 2, visible enemy/blocker
    place(state, 'p2-s4', 11); // behind, adjacent

    const bolas = grappleOptionsFor(state, thrower).filter((o) => o.mode === 'bolas');
    const byTarget = (id: string) => bolas.filter((o) => o.targetId === id);
    expect(byTarget('p2-s4')).toHaveLength(0); // not visible
    expect(byTarget('p2-s2')).toHaveLength(0); // adjacent: bolas cannot target melee range
    const vs15 = byTarget('p2-s1');
    expect(vs15).toHaveLength(1);
    expect(vs15[0]!.blockerVariants).toEqual([['p2-s2', 'p2-s3']]);
    expect(vs15[0]!.itemUid).toBe('bo');
    expect(byTarget('p2-s3')[0]!.blockerVariants).toEqual([['p2-s2']]);
    expect(grappleOptionsFor(state, thrower).filter((o) => o.mode === 'melee')).toHaveLength(0);
  });

  it('folds equally-direct bolas lines into one option', () => {
    const state = blankGame();
    const thrower = place(state, 'p1-s1', 12, {
      facing: SOUTH_WEST,
      held: [makeTool('bo', 'bolas')],
    });
    place(state, 'p1-s2', 17);
    place(state, 'p1-s3', 18);
    place(state, 'p2-s1', 22);

    const vs22 = grappleOptionsFor(state, thrower).filter((o) => o.targetId === 'p2-s1');
    expect(vs22).toHaveLength(1);
    expect(vs22[0]!.mode).toBe('bolas');
    expect(vs22[0]!.blockerVariants.map((v) => v.join(',')).sort()).toEqual([
      'p1-s2',
      'p1-s3',
    ]);
  });

  it('skips already-grappled bolas targets and targets out of range or not visible', () => {
    const state = blankGame();
    const thrower = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [makeTool('bo', 'bolas'), item('d', 'dagger')],
    });
    place(state, 'p2-s1', 9, { grapple: { kind: 'bolas', bolas: makeTool('b2', 'bolas') } }); // distance 3, grappled
    place(state, 'p2-s2', 10); // behind the thrower

    const bolas = grappleOptionsFor(state, thrower).filter((o) => o.mode === 'bolas');
    expect(bolas).toHaveLength(0);
  });
});

describe('lootOptionsFor', () => {
  it('offers every carried item and ammo type from an adjacent visible corpse, never armour', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, { facing: SOUTH });
    const corpse = place(state, 'p2-s1', 13, {
      alive: false,
      held: [item('l', 'longsword')],
      stowed: [makeTool('sh', 'shield'), item('a', 'axe')],
      armor: [{ id: 'gambeson', damage: 0 }],
      ammo: { arrow: 4, bullet: 0 },
    });

    const options = lootOptionsFor(state, looter);
    expect(options.every((o) => o.targetTile === 13)).toBe(true);
    // No draw options while both hands are empty? With free hands, each item offers stow and draw.
    const labels = options.map((o) => `${o.place}:${o.label}`);
    expect(options.filter((o) => o.place === 'stow')).toHaveLength(3);
    expect(options.filter((o) => o.place === 'draw')).toHaveLength(3);
    expect(options.filter((o) => o.place === 'ammo')).toHaveLength(1);
    const ammoOption = options.find((o) => o.place === 'ammo')!;
    expect(ammoOption.source).toEqual({ kind: 'corpseAmmo', corpseId: 'p2-s1', ammo: 'arrow' });
    expect(labels.some((l) => l.includes('Gambeson'))).toBe(false);
    for (const option of options.filter((o) => o.place !== 'ammo')) {
      expect(option.source.kind).toBe('corpseItem');
      const src = option.source as { kind: 'corpseItem'; corpseId: string; itemUid: string };
      expect(src.corpseId).toBe('p2-s1');
      expect(['l', 'sh', 'a']).toContain(src.itemUid);
    }
    void corpse;
  });

  it('offers only stow when the looter has no free hands', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d', 'dagger'), makeTool('sh', 'shield')],
    });
    place(state, 'p2-s1', 13, { alive: false, held: [item('l', 'longsword')] });
    const options = lootOptionsFor(state, looter);
    expect(options).toHaveLength(1);
    expect(options[0]!.place).toBe('stow');
  });

  it('offers ground items on adjacent visible tiles, with draw only when hands allow', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, { facing: SOUTH });
    state.groundItems.push(
      { tile: 13, item: item('g1', 'longsword') },
      { tile: 13, item: makeTool('g2', 'shield') },
      { tile: 14, item: item('g3', 'axe') }, // distance 2: not adjacent
    );
    let options = lootOptionsFor(state, looter);
    expect(options.map((o) => o.place)).toEqual(['stow', 'draw', 'stow', 'draw']);
    const sources = options.map((o) => (o.source as { kind: 'groundItem'; itemUid: string }).itemUid);
    expect(sources).toEqual(['g1', 'g1', 'g2', 'g2']);
    expect(options.every((o) => o.targetTile === 13)).toBe(true);

    // Holding a shield leaves one hand: the 2H? longsword is 1H so still drawable; a shield also 1H.
    looter.held.push(item('d', 'dagger'));
    looter.held.push(makeTool('sh2', 'shield')); // now no free hands
    options = lootOptionsFor(state, looter);
    expect(options.map((o) => o.place)).toEqual(['stow', 'stow']);
  });

  it('always offers the looter own tile, but requires other tiles to be adjacent and visible', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      blindness: { left: true, right: true },
    });
    state.groundItems.push(
      { tile: 11, item: item('g1', 'longsword') }, // adjacent but behind (north)
      { tile: 12, item: item('g2', 'axe') }, // own tile, visible despite facing and blindness
      { tile: 13, item: item('g3', 'spear') }, // adjacent and visible (centre of the cone)
      { tile: 15, item: item('g4', 'dagger') }, // visible but not adjacent
    );
    const options = lootOptionsFor(state, looter);
    const sources = options.map(
      (o) => (o.source as { kind: 'groundItem'; itemUid: string }).itemUid,
    );
    expect([...new Set(sources)]).toEqual(['g2', 'g3']);
    expect(options.filter((o) => o.targetTile === 12).map((o) => o.place)).toEqual([
      'stow',
      'draw',
    ]);
    expect(options.every((o) => o.targetTile === 12 || o.targetTile === 13)).toBe(true);
  });

  it('loots a corpse on the looter own tile even with no vision of surrounding tiles', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, {
      facing: NORTH,
      blindness: { left: true, right: true },
    });
    place(state, 'p2-s1', 12, {
      alive: false,
      held: [item('l', 'longsword')],
      ammo: { arrow: 3, bullet: 2 },
    });
    const options = lootOptionsFor(state, looter);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((o) => o.targetTile === 12)).toBe(true);
    expect(options.some((o) => o.source.kind === 'corpseAmmo' && o.source.ammo === 'arrow')).toBe(
      true,
    );
    expect(options.some((o) => o.source.kind === 'corpseItem' && o.place === 'draw')).toBe(true);
  });

  it('returns nothing for a dead looter', () => {
    const state = blankGame();
    const looter = place(state, 'p1-s1', 12, { facing: SOUTH });
    state.groundItems.push({ tile: 13, item: item('g1', 'longsword') });
    looter.alive = false;
    expect(lootOptionsFor(state, looter)).toEqual([]);
  });
});

describe('giveOptionsFor', () => {
  it('offers each held/stowed item once and one ammunition quantity choice per type', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('h', 'longsword')],
      stowed: [makeTool('sh', 'shield')],
      ammo: { arrow: 3, bullet: 0 },
    });
    place(state, 'p1-s2', 13); // adjacent visible
    place(state, 'p1-s3', 11); // adjacent but behind the giver
    place(state, 'p1-s4', 15); // visible but not adjacent
    place(state, 'p2-s1', 7); // enemy

    const options = giveOptionsFor(state, giver);
    expect(options).toHaveLength(3);
    expect(options.every((o) => o.targetId === 'p1-s2')).toBe(true);
    const itemUids = options.filter((o) => o.ammo === null).map((o) => o.itemUid);
    expect(itemUids.sort()).toEqual(['h', 'sh']);
    const ammo = options.filter((o) => o.ammo !== null);
    expect(ammo).toHaveLength(1);
    expect(ammo[0]!.ammo).toEqual({ type: 'arrow', max: 3 });
  });

  it('collapses identical items from the same zone, but keeps held and stowed copies distinct', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('d1', 'dagger'), item('d2', 'dagger')],
      stowed: [item('d3', 'dagger')],
    });
    place(state, 'p1-s2', 13);
    const itemUids = giveOptionsFor(state, giver).map((o) => o.itemUid).sort();
    expect(itemUids).toEqual(['d1', 'd3']);
  });

  it('lists each adjacent visible ally separately', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 12, {
      facing: SOUTH,
      held: [item('h', 'longsword')],
    });
    place(state, 'p1-s2', 13);
    place(state, 'p1-s3', 7);
    const options = giveOptionsFor(state, giver);
    expect(options).toHaveLength(2);
    expect(options.map((o) => o.targetId).sort()).toEqual(['p1-s2', 'p1-s3']);
  });

  it('returns nothing with no eligible ally or nothing to give', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 12, { facing: SOUTH });
    place(state, 'p1-s2', 13);
    expect(giveOptionsFor(state, giver)).toEqual([]);

    giver.held.push(item('h', 'longsword'));
    place(state, 'p1-s2', 11, { alive: true }); // behind the giver
    expect(giveOptionsFor(state, giver)).toEqual([]);

    // Adjacent but dead ally is not eligible.
    place(state, 'p1-s2', 13, { alive: false });
    expect(giveOptionsFor(state, giver)).toEqual([]);
  });
});
