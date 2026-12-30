import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SHOP_STOCK,
  SOUTH,
  START_TILES,
  type ArmorId,
  type MusterReactionPreference,
  type MusterStance,
  type SetupItem,
} from '@arena/engine';
import { PRESETS, PRESET_IDS, presetCost, presetStockUsage } from '../src/match/presets';
import {
  AMMO_NOTES,
  shopItemDescription,
  shopItemFacts,
  shopItemLabel,
  shopItemMeta,
} from '../src/muster/catalog';
import {
  ARROW_BUNDLE_SIZE,
  BULLET_BUNDLE_SIZE,
  DEFAULT_SOLDIER_NAMES,
  MAX_CARRIED_ITEMS,
  MUSTER_BUDGET,
  addArmor,
  addItem,
  blankRoster,
  canAddItemFromShop,
  changeAmmo,
  checkDeployment,
  clearDeployment,
  coinsLeft,
  defaultDeployment,
  defaultMusterStance,
  deploySoldier,
  emptySoldier,
  itemCost,
  itemHands,
  itemName,
  itemWeight,
  moveItem,
  musterDefenseOptions,
  musterReactionOptions,
  musterStanceFor,
  normalizeDeployment,
  removeArmor,
  removeItem,
  renameSoldier,
  rosterCost,
  rosterFromPreset,
  rosterUsage,
  sanitizeMusterStance,
  setMusterStance,
  setMusterStanceMode,
  soldierCost,
  soldierDisplayName,
  soldierStats,
  soldierWeight,
  stockLimit,
  stockRemaining,
  stockUsed,
  toMusterRosterData,
  toPlayerSetup,
  undeploySoldier,
  validateDeployment,
  validateRoster,
  type MusterRoster,
  type MusterSoldier,
  type ShopItem,
} from '../src/muster/roster';

const sword: SetupItem = { kind: 'weapon', id: 'longsword' };
const dagger: SetupItem = { kind: 'weapon', id: 'dagger' };
const shield: SetupItem = { kind: 'tool', id: 'shield' };
const bow: SetupItem = { kind: 'weapon', id: 'longbow' };
const sling: SetupItem = { kind: 'weapon', id: 'sling' };
const warhammer: SetupItem = { kind: 'weapon', id: 'warhammer' };

function rosterWith(soldier: Partial<MusterSoldier>, at = 0): MusterRoster {
  const base = blankRoster();
  const next = emptySoldier(DEFAULT_SOLDIER_NAMES[at]!);
  return {
    soldiers: base.soldiers.map((entry, index) =>
      index === at ? { ...next, ...soldier } : entry,
    ),
  };
}

describe('muster roster basics', () => {
  it('starts blank with four named soldiers and a full purse', () => {
    const roster = blankRoster();
    expect(roster.soldiers).toHaveLength(4);
    expect(roster.soldiers.map((soldier) => soldier.name)).toEqual([
      ...DEFAULT_SOLDIER_NAMES.slice(0, 4),
    ]);
    for (const soldier of roster.soldiers) {
      expect(soldier.held).toEqual([]);
      expect(soldier.stowed).toEqual([]);
      expect(soldier.armor).toEqual([]);
      expect(soldier.arrows).toBe(0);
      expect(soldier.bullets).toBe(0);
    }
    expect(rosterCost(roster)).toBe(0);
    expect(coinsLeft(roster)).toBe(MUSTER_BUDGET);
    const validation = validateRoster(roster);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings[0]).toContain('50 coins');
  });

  it('loads every preset as a legal roster with the same cost and stock usage', () => {
    for (const preset of PRESETS) {
      const roster = rosterFromPreset(preset.id);
      expect(roster.soldiers).toHaveLength(4);
      expect(rosterCost(roster)).toBe(presetCost(preset));
      const usage = rosterUsage(roster);
      const expected = presetStockUsage(preset);
      expect(usage.weapons).toEqual(expected.weapons);
      expect(usage.tools).toEqual(expected.tools);
      expect(usage.armor).toEqual(expected.armor);
      expect(usage.arrows).toBe(expected.arrows);
      expect(usage.bullets).toBe(expected.bullets);
      expect(validateRoster(roster).errors).toEqual([]);
      expect(roster.soldiers.every((soldier) => soldier.name.length > 0)).toBe(true);
    }
    expect(rosterFromPreset('archers').soldiers[0]?.arrows).toBe(10);
    expect(rosterFromPreset('archers').soldiers[3]?.bullets).toBe(10);
  });

  it('exposes item and stock facts for every catalog item', () => {
    expect(itemName(sword)).toBe('Longsword');
    expect(itemName(shield)).toBe('Shield');
    expect(itemCost(sword)).toBe(10);
    expect(itemCost(shield)).toBe(2);
    expect(itemWeight(sword)).toBe(20);
    expect(itemWeight(shield)).toBe(20);
    expect(itemHands(sword)).toBe(1);
    expect(itemHands(bow)).toBe(2);
    expect(itemHands(shield)).toBe(1);

    const gear: ShopItem[] = [
      { kind: 'weapon', id: 'longsword' },
      { kind: 'weapon', id: 'axe' },
      { kind: 'weapon', id: 'warhammer' },
      { kind: 'weapon', id: 'katana' },
      { kind: 'weapon', id: 'spear' },
      { kind: 'weapon', id: 'dagger' },
      { kind: 'weapon', id: 'longbow' },
      { kind: 'weapon', id: 'sling' },
      { kind: 'tool', id: 'shield' },
      { kind: 'tool', id: 'bolas' },
      { kind: 'armor', id: 'gambeson' },
      { kind: 'armor', id: 'chainmail' },
      { kind: 'armor', id: 'fullPlate' },
    ];
    for (const item of gear) {
      expect(shopItemLabel(item).length).toBeGreaterThan(0);
      expect(shopItemDescription(item).length).toBeGreaterThan(20);
      expect(shopItemMeta(item)).toContain('lb');
      expect(shopItemFacts(item)).toMatch(/coins?/);
    }
    expect(shopItemMeta({ kind: 'armor', id: 'gambeson' })).toContain('1 hit to fail');
    expect(shopItemMeta({ kind: 'armor', id: 'fullPlate' })).toContain('3 hits to fail');
    expect(shopItemFacts({ kind: 'armor', id: 'chainmail' })).toContain('worn');
    expect(shopItemFacts({ kind: 'weapon', id: 'longbow' })).toContain('two hands');
    expect(AMMO_NOTES.arrow).toContain('bundles of 10');
    expect(AMMO_NOTES.bullet).toContain('free');

    expect(stockLimit({ kind: 'weapon', id: 'dagger' })).toBe(SHOP_STOCK.eachWeapon);
    expect(stockLimit({ kind: 'tool', id: 'shield' })).toBe(SHOP_STOCK.shield);
    expect(stockLimit({ kind: 'tool', id: 'bolas' })).toBe(SHOP_STOCK.bolas);
    expect(stockLimit({ kind: 'armor', id: 'gambeson' })).toBe(SHOP_STOCK.eachArmor);
  });
});

describe('buying and placing gear', () => {
  it('adds an item to hands when hands are free and to the pack when they are full', () => {
    let roster = addItem(blankRoster(), 0, sword, 'auto').roster;
    expect(roster.soldiers[0]?.held).toEqual([sword]);
    roster = addItem(roster, 0, dagger, 'auto').roster;
    expect(roster.soldiers[0]?.held).toEqual([sword, dagger]);
    // Hands are full, so the third item is stowed automatically.
    const third = addItem(roster, 0, sword, 'auto');
    expect(third.changed).toBe(true);
    expect(third.placed).toBe('stowed');
    expect(third.roster.soldiers[0]?.stowed).toEqual([sword]);
    expect(stockUsed(third.roster, sword)).toBe(2);
    expect(stockRemaining(third.roster, sword)).toBe(2);
  });

  it('honours explicit hand and pack placement and reports impossible hands', () => {
    let roster = addItem(blankRoster(), 0, sword, 'stowed');
    expect(roster.placed).toBe('stowed');
    const hand = addItem(roster.roster, 0, dagger, 'held');
    expect(hand.placed).toBe('held');
    expect(hand.roster.soldiers[0]?.held).toEqual([dagger]);

    roster = addItem(blankRoster(), 0, bow, 'auto');
    const oneHandedOnBow = addItem(roster.roster, 0, sword, 'held');
    expect(oneHandedOnBow.changed).toBe(false);
    expect(oneHandedOnBow.error).toContain('free hand');

    const oneHandFull = addItem(blankRoster(), 0, sword, 'held').roster;
    const twoHanded = addItem(oneHandFull, 0, bow, 'held');
    expect(twoHanded.changed).toBe(false);
    expect(twoHanded.error).toContain('both hands free');

    const fullHands = addItem(blankRoster(), 0, sword, 'held').roster;
    const fullHands2 = addItem(fullHands, 0, dagger, 'held').roster;
    const oneHandOnly = addItem(fullHands2, 0, shield, 'held');
    expect(oneHandOnly.changed).toBe(false);
    expect(oneHandOnly.error).toContain('free hand');
  });

  it('caps each soldier at three carried items', () => {
    let roster = addItem(blankRoster(), 0, sword, 'held').roster;
    roster = addItem(roster, 0, dagger, 'held').roster;
    roster = addItem(roster, 0, shield, 'stowed').roster;
    expect(roster.soldiers[0]?.held.length).toBe(2);
    expect(roster.soldiers[0]?.stowed.length).toBe(1);
    for (const placement of ['auto', 'held', 'stowed'] as const) {
      const full = addItem(roster, 0, { kind: 'weapon', id: 'axe' }, placement);
      expect(full.changed).toBe(false);
      expect(full.error).toContain(`${MAX_CARRIED_ITEMS} items`);
    }
    expect(canAddItemFromShop(roster, 0, { kind: 'weapon', id: 'axe' })).toBe(false);
  });

  it('enforces the coin budget and shop stock', () => {
    let roster = blankRoster();
    for (let i = 0; i < 3; i += 1) {
      roster = addItem(roster, 0, sword, 'stowed').roster;
    }
    roster = addItem(roster, 1, sword, 'held').roster;
    // Four longswords cost 40; a fifth would hit stock before coins.
    expect(stockRemaining(roster, sword)).toBe(0);
    const soldOut = addItem(roster, 1, sword, 'held');
    expect(soldOut.changed).toBe(false);
    expect(soldOut.error).toContain('No Longsword left');
    // Full plate costs 20, but only 10 coins remain.
    const expensive = addArmor(roster, 1, 'fullPlate');
    expect(expensive.changed).toBe(false);
    expect(expensive.error).toContain('Not enough coins');
    expect(expensive.error).toContain('10 coins');
    const oneCoinLeft = addArmor(roster, 1, 'gambeson').roster;
    expect(coinsLeft(oneCoinLeft)).toBe(5);
    // A 5-coin purchase with 1 coin left is rejected.
    const tight = {
      soldiers: oneCoinLeft.soldiers.map((soldier, index) =>
        index === 3
          ? { ...soldier, held: [{ kind: 'weapon' as const, id: 'warhammer' as const }] }
          : soldier,
      ),
    };
    const rejected = addArmor(tight, 0, 'gambeson');
    expect(rejected.changed).toBe(false);
    expect(rejected.error).toContain('Not enough coins');
    expect(canAddItemFromShop(tight, 0, { kind: 'weapon', id: 'dagger' })).toBe(false);
  });

  it('removes items and refunds their cost and stock', () => {
    let roster = addItem(blankRoster(), 0, { kind: 'weapon', id: 'longsword' }, 'held').roster;
    roster = addItem(roster, 0, { kind: 'weapon', id: 'dagger' }, 'stowed').roster;
    expect(rosterCost(roster)).toBe(11);

    const removedHeld = removeItem(roster, 0, 'held', 0);
    expect(removedHeld.changed).toBe(true);
    expect(removedHeld.roster.soldiers[0]?.held).toEqual([]);
    expect(removedHeld.roster.soldiers[0]?.stowed).toEqual([dagger]);
    expect(rosterCost(removedHeld.roster)).toBe(1);
    expect(stockRemaining(removedHeld.roster, sword)).toBe(4);

    const badIndex = removeItem(roster, 0, 'stowed', 9);
    expect(badIndex.changed).toBe(false);
    expect(badIndex.error).toContain('no longer there');
    expect(removeItem(roster, 99 as never, 'held', 0).error).toContain('Unknown soldier');
    expect(removeItem(roster, 0, 'held', -1).changed).toBe(false);
  });

  it('moves items between hands, pack and other soldiers without changing cost', () => {
    let roster = addItem(blankRoster(), 0, sword, 'held').roster;
    roster = addItem(roster, 0, dagger, 'held').roster;

    const toPack = moveItem(roster, 0, 'held', 0, 0, 'stowed');
    expect(toPack.changed).toBe(true);
    expect(toPack.placed).toBe('stowed');
    expect(toPack.roster.soldiers[0]?.stowed).toEqual([sword]);
    expect(rosterCost(toPack.roster)).toBe(rosterCost(roster));

    const backToHands = moveItem(toPack.roster, 0, 'stowed', 0, 0, 'held');
    expect(backToHands.changed).toBe(true);
    expect(backToHands.roster.soldiers[0]?.held).toEqual([dagger, sword]);

    const samePlace = moveItem(roster, 0, 'held', 0, 0, 'held');
    expect(samePlace.changed).toBe(false);
    expect(samePlace.error).toBeUndefined();

    const otherSoldier = moveItem(roster, 0, 'held', 0, 1, 'auto');
    expect(otherSoldier.changed).toBe(true);
    expect(otherSoldier.placed).toBe('held');
    expect(otherSoldier.roster.soldiers[1]?.held).toEqual([sword]);
    expect(otherSoldier.roster.soldiers[0]?.held).toEqual([dagger]);

    // A two-handed item cannot move into occupied hands explicitly; auto falls back to the pack.
    const withBow = addItem(blankRoster(), 0, bow, 'stowed').roster;
    const occupied = addItem(withBow, 1, sword, 'held').roster;
    const blocked = moveItem(occupied, 0, 'stowed', 0, 1, 'held');
    expect(blocked.changed).toBe(false);
    expect(blocked.error).toContain('both hands free');
    expect(blocked.roster).toBe(occupied);
    const autoStows = moveItem(occupied, 0, 'stowed', 0, 1, 'auto');
    expect(autoStows.changed).toBe(true);
    expect(autoStows.placed).toBe('stowed');
    expect(autoStows.roster.soldiers[1]?.stowed).toEqual([bow]);

    // Moving into a full destination fails cleanly.
    let full = addItem(blankRoster(), 1, sword, 'held').roster;
    full = addItem(full, 1, dagger, 'held').roster;
    full = addItem(full, 1, shield, 'stowed').roster;
    const sourceAndFull = addItem(full, 0, { kind: 'weapon', id: 'axe' }, 'held').roster;
    const fullMove = moveItem(sourceAndFull, 0, 'held', 0, 1, 'auto');
    expect(fullMove.changed).toBe(false);
    expect(fullMove.error).toContain('3 items');
    expect(fullMove.roster).toBe(sourceAndFull);
    expect(moveItem(roster, 0, 'held', 99, 1, 'held').error).toContain('no longer there');
    expect(moveItem(roster, 99 as never, 'held', 0, 1, 'held').error).toContain('Unknown soldier');
  });
});

describe('armour and ammunition', () => {
  it('wears one layer of each type, sorted lightest to heaviest, and removes it', () => {
    let roster = addArmor(blankRoster(), 0, 'fullPlate').roster;
    roster = addArmor(roster, 0, 'gambeson').roster;
    roster = addArmor(roster, 0, 'chainmail').roster;
    expect(roster.soldiers[0]?.armor).toEqual(['gambeson', 'chainmail', 'fullPlate']);
    expect(rosterCost(roster)).toBe(35);
    expect(soldierStats(roster.soldiers[0]!).weight).toBe(170);

    const duplicate = addArmor(roster, 0, 'gambeson');
    expect(duplicate.changed).toBe(false);
    expect(duplicate.error).toContain('already wearing Gambeson');

    const stockOut = addArmor(
      { soldiers: roster.soldiers.map((soldier, index) => (index === 1 ? { ...soldier, armor: ['gambeson' as ArmorId] } : soldier)) },
      2,
      'gambeson',
    );
    expect(stockOut.changed).toBe(false);
    expect(stockOut.error).toContain('No Gambeson left');

    const removed = removeArmor(roster, 0, 'chainmail');
    expect(removed.changed).toBe(true);
    expect(removed.roster.soldiers[0]?.armor).toEqual(['gambeson', 'fullPlate']);
    expect(removeArmor(roster, 0, 'chainmail').changed).toBe(true);
    expect(removeArmor(removed.roster, 0, 'chainmail').changed).toBe(false);
    expect(removeArmor(removed.roster, 99 as never, 'gambeson').changed).toBe(false);
    expect(addArmor(removed.roster, 99 as never, 'gambeson').error).toContain('Unknown soldier');
  });

  it('rejects armour the purse cannot afford', () => {
    let roster = blankRoster();
    for (let i = 0; i < 3; i += 1) {
      roster = addItem(roster, 0, sword, 'stowed').roster;
    }
    roster = addItem(roster, 1, sword, 'held').roster;
    const rejected = addArmor(roster, 1, 'fullPlate');
    expect(rejected.changed).toBe(false);
    expect(rejected.error).toContain('Not enough coins');
  });

  it('adds and removes whole ammunition bundles with coin and stock limits', () => {
    let roster = blankRoster();
    const arrowBundle = changeAmmo(roster, 0, 'arrow', 1);
    expect(arrowBundle.changed).toBe(true);
    expect(arrowBundle.roster.soldiers[0]?.arrows).toBe(ARROW_BUNDLE_SIZE);
    expect(rosterCost(arrowBundle.roster)).toBe(1);
    roster = arrowBundle.roster;

    const second = changeAmmo(roster, 1, 'arrow', 1);
    expect(second.changed).toBe(true);
    expect(rosterUsage(second.roster).arrows).toBe(SHOP_STOCK.arrows);
    expect(coinsLeft(second.roster)).toBe(48);

    const noMoreArrows = changeAmmo(second.roster, 2, 'arrow', 1);
    expect(noMoreArrows.changed).toBe(false);
    expect(noMoreArrows.error).toContain('No more arrow bundles');
    expect(stockRemaining(second.roster, { kind: 'weapon', id: 'longbow' })).toBe(4);

    const bulletBundle = changeAmmo(roster, 3, 'bullet', 1);
    expect(bulletBundle.changed).toBe(true);
    expect(bulletBundle.roster.soldiers[3]?.bullets).toBe(BULLET_BUNDLE_SIZE);
    expect(rosterCost(bulletBundle.roster)).toBe(1);
    expect(coinsLeft(bulletBundle.roster)).toBe(49);
    const noMoreBullets = changeAmmo(bulletBundle.roster, 0, 'bullet', 1);
    expect(noMoreBullets.changed).toBe(false);
    expect(noMoreBullets.error).toContain('No more bullet bundles');

    const removed = changeAmmo(arrowBundle.roster, 0, 'arrow', -1);
    expect(removed.changed).toBe(true);
    expect(removed.roster.soldiers[0]?.arrows).toBe(0);
    expect(rosterCost(removed.roster)).toBe(0);
    const noArrows = changeAmmo(removed.roster, 0, 'arrow', -1);
    expect(noArrows.changed).toBe(false);
    expect(noArrows.error).toContain('No arrow bundles');
    expect(changeAmmo(roster, 0, 'arrow', 0).changed).toBe(false);
    expect(changeAmmo(roster, 0, 'arrow', 1.5).changed).toBe(false);
    expect(changeAmmo(roster, 99 as never, 'arrow', 1).error).toContain('Unknown soldier');

    // No coins left: an arrow bundle cannot be bought even with stock remaining.
    let spent = blankRoster();
    for (let i = 0; i < 3; i += 1) spent = addItem(spent, 0, sword, 'stowed').roster;
    spent = addItem(spent, 1, sword, 'held').roster; // 40
    spent = addArmor(spent, 2, 'gambeson').roster; // 45
    spent = addArmor(spent, 3, 'gambeson').roster; // 50
    expect(coinsLeft(spent)).toBe(0);
    const broke = changeAmmo(spent, 0, 'arrow', 1);
    expect(broke.changed).toBe(false);
    expect(broke.error).toContain('Not enough coins');
  });

  it('allocates at most full sets of ammunition even in invalid manual rosters', () => {
    const roster = rosterWith({ arrows: 30 });
    const rejected = changeAmmo(roster, 1, 'arrow', 1);
    expect(rejected.changed).toBe(false);
    expect(validateRoster(roster).errors.join(' ')).toContain('Too many arrows');
  });
});

describe('soldier stats, names and deployment', () => {
  it('derives weight, encumbrance, speed and Dodge from carried gear', () => {
    const empty = soldierStats(emptySoldier('Aldric'));
    expect(empty).toMatchObject({ weight: 0, encumbrance: 0, speed: 4, dodgePercent: 100 });
    expect(soldierWeight(emptySoldier('Aldric'))).toBe(0);

    const light = soldierStats({ ...emptySoldier('Aldric'), held: [sword, shield] });
    expect(light.weight).toBe(40);
    expect(light).toMatchObject({ encumbrance: 1, speed: 3, dodgePercent: 75, handsUsed: 2, carried: 2 });

    const plate = soldierStats({ ...emptySoldier('Aldric'), armor: ['fullPlate'] });
    expect(plate).toMatchObject({ weight: 100, encumbrance: 2, speed: 2, dodgePercent: 50 });

    const heavy = soldierStats({
      ...emptySoldier('Aldric'),
      armor: ['fullPlate', 'chainmail'],
      arrows: 10,
      bullets: 10,
    });
    expect(heavy.weight).toBe(210);
    expect(heavy).toMatchObject({ encumbrance: 3, speed: 1, dodgePercent: 25 });

    const costed = soldierStats({ ...emptySoldier('Aldric'), held: [sword], arrows: 10, armor: ['gambeson'] });
    expect(costed.cost).toBe(16);
    expect(soldierCost({ ...emptySoldier('Aldric'), held: [sword], stowed: [dagger] })).toBe(11);
  });

  it('renames soldiers, trims at deployment and falls back to default names', () => {
    let roster = renameSoldier(blankRoster(), 0, '  Rowan  ');
    expect(roster.soldiers[0]?.name).toBe('  Rowan  ');
    expect(soldierDisplayName(roster.soldiers[0]!, 0)).toBe('Rowan');
    expect(renameSoldier(roster, 0, '  Rowan  ').soldiers[0]?.name).toBe('  Rowan  ');

    roster = renameSoldier(roster, 1, '');
    expect(soldierDisplayName(roster.soldiers[1]!, 1)).toBe('Odysseus');
    expect(renameSoldier(roster, 1, 'x'.repeat(50)).soldiers[1]?.name).toHaveLength(18);
    expect(renameSoldier(roster, 99 as never, 'Nobody').soldiers[0]?.name).toBe('  Rowan  ');
  });

  it('builds a deployment setup with tiles, facing, names and ammunition', () => {
    let roster = addItem(blankRoster(), 0, bow, 'held').roster;
    roster = addArmor(roster, 0, 'gambeson').roster;
    roster = changeAmmo(roster, 0, 'arrow', 1).roster;
    roster = renameSoldier(roster, 0, '  Rowan  ');
    roster = renameSoldier(roster, 1, '   ');
    roster = defaultDeployment(roster, 0);

    const p1 = toPlayerSetup(roster, 0);
    expect(p1.soldiers).toHaveLength(4);
    expect(p1.soldiers[0]).toMatchObject({
      tile: START_TILES[0]?.[0],
      facing: SOUTH,
      name: 'Rowan',
      held: [bow],
      armor: ['gambeson'],
      ammo: { arrow: 10, bullet: 0 },
    });
    expect(p1.soldiers[1]?.name).toBe('Odysseus');
    expect(p1.soldiers[1]?.ammo).toBeUndefined();

    const p2Roster = defaultDeployment(blankRoster(1), 1);
    const p2 = toPlayerSetup(p2Roster, 1);
    expect(p2.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
    expect(p2.soldiers.every((soldier) => soldier.facing === NORTH)).toBe(true);
    expect(p2.soldiers.map((soldier) => soldier.name)).toEqual([
      'Gilgamesh',
      'Hector',
      'Wukong',
      'Perseus',
    ]);
  });
});

describe('roster deployment', () => {
  it('requires every soldier to be placed before conversion to a setup or committed roster', () => {
    const roster = blankRoster();
    expect(roster.soldiers.map((soldier) => soldier.tile)).toEqual([null, null, null, null]);
    expect(checkDeployment(roster)).toEqual({
      placed: 0,
      unplaced: ['Beowulf', 'Odysseus', 'Achilles', 'Leonidas'],
      errors: [],
      valid: false,
    });
    expect(validateDeployment(roster)).toContain('Beowulf has not been deployed.');
    expect(validateRoster(roster).valid).toBe(true);
    expect(() => toPlayerSetup(roster, 0)).toThrow(/not been deployed/);
    expect(() => toMusterRosterData(roster)).toThrow(/not been deployed/);
  });

  it('places, swaps, bumps and recalls soldiers without touching their kit', () => {
    const zone = START_TILES[0]!;
    let roster = renameSoldier(blankRoster(), 0, 'Alpha');
    expect(checkDeployment(roster).valid).toBe(false);

    for (let index = 0; index < 4; index += 1) {
      const edit = deploySoldier(roster, index, zone[index]!);
      expect(edit.changed).toBe(true);
      roster = edit.roster;
    }
    expect(checkDeployment(roster)).toMatchObject({ placed: 4, valid: true });
    expect(validateDeployment(roster)).toEqual([]);
    expect(roster.soldiers[0]?.name).toBe('Alpha');

    // Moving a placed soldier onto an occupied tile swaps the two soldiers.
    const swap = deploySoldier(roster, 0, zone[2]!);
    expect(swap.changed).toBe(true);
    roster = swap.roster;
    expect(roster.soldiers[0]?.tile).toBe(zone[2]);
    expect(roster.soldiers[2]?.tile).toBe(zone[0]);

    // Recalling a soldier returns them to the tray, leaving the tile open.
    const recall = undeploySoldier(roster, 1);
    expect(recall.changed).toBe(true);
    roster = recall.roster;
    expect(roster.soldiers[1]?.tile).toBeNull();
    expect(checkDeployment(roster)).toMatchObject({ placed: 3, valid: false });

    // A soldier in the tray placed on an occupied tile bumps the occupant out.
    const bump = deploySoldier(roster, 1, zone[3]!);
    expect(bump.changed).toBe(true);
    roster = bump.roster;
    expect(roster.soldiers[1]?.tile).toBe(zone[3]);
    expect(roster.soldiers[3]?.tile).toBeNull();

    // Moving to an empty tile leaves the old tile empty.
    const move = deploySoldier(roster, 1, zone[1]!);
    expect(move.changed).toBe(true);
    roster = move.roster;
    expect(roster.soldiers[1]?.tile).toBe(zone[1]);
    expect(roster.soldiers[3]?.tile).toBeNull();

    const finish = deploySoldier(roster, 3, zone[3]!);
    roster = finish.roster;
    expect(checkDeployment(roster).valid).toBe(true);
    expect(roster.soldiers.map((soldier) => soldier.tile).sort()).toEqual([...zone].sort());

    // Out-of-zone tiles, unknown soldiers and no-op edits are rejected cleanly.
    const wrongZone = deploySoldier(roster, 0, START_TILES[1]![0]!);
    expect(wrongZone.changed).toBe(false);
    expect(wrongZone.error).toMatch(/not one of Player 1's starting tiles/);
    expect(deploySoldier(roster, 99, zone[0]!).changed).toBe(false);
    expect(deploySoldier(roster, 0, zone[2]!).changed).toBe(false);
    expect(undeploySoldier(roster, 99).changed).toBe(false);
  });

  it('reports wrong-zone, duplicate and normalized draft deployments', () => {
    const placed = defaultDeployment(blankRoster(), 0);
    const duplicate: MusterRoster = {
      soldiers: placed.soldiers.map((soldier, index) =>
        index === 1 ? { ...soldier, tile: placed.soldiers[0]!.tile } : soldier,
      ),
    };
    expect(checkDeployment(duplicate).errors.join(' ')).toMatch(/cannot share starting tile/);

    const wrongZone: MusterRoster = {
      soldiers: placed.soldiers.map((soldier, index) =>
        index === 0 ? { ...soldier, tile: START_TILES[1]![0]! } : soldier,
      ),
    };
    expect(checkDeployment(wrongZone, 0).errors.join(' ')).toMatch(/cannot deploy on tile/);

    const dirty = {
      soldiers: placed.soldiers.map((soldier, index) => ({
        ...soldier,
        tile:
          index === 0
            ? START_TILES[0]![0]!
            : index === 1
              ? START_TILES[0]![0]!
              : index === 2
                ? START_TILES[1]![0]!
                : (undefined as unknown as null),
      })),
    } as MusterRoster;
    expect(normalizeDeployment(dirty, 0).soldiers.map((soldier) => soldier.tile)).toEqual([
      START_TILES[0]![0],
      null,
      null,
      null,
    ]);
  });

  it('loads presets with conventional tiles and can clear them for mandatory placement', () => {
    const preset = rosterFromPreset('archers', 1);
    expect(preset.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
    expect(checkDeployment(clearDeployment(preset), 1)).toMatchObject({ placed: 0, valid: false });
    expect(defaultDeployment(blankRoster(), 0).soldiers.map((soldier) => soldier.tile)).toEqual([
      ...START_TILES[0]!,
    ]);

    const committed = toMusterRosterData(preset);
    expect(committed.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
    expect(committed.soldiers[0]?.name).toBe('Gilgamesh');
    expect(committed.soldiers[0]?.arrows).toBe(10);
  });
});

describe('muster stances', () => {
  it('derives defaults and provides defence and reaction options from gear', () => {
    const bare = emptySoldier('Bare');
    const bareStance = defaultMusterStance(bare);
    expect(bareStance.mode).toBe('defensive');
    expect(bareStance.defenses).toEqual([{ kind: 'dodge' }]);
    expect(bareStance.reactions).toEqual([
      { weapon: { kind: 'fist' }, mode: 'melee', damageType: 'bludgeoning' },
    ]);
    expect(musterDefenseOptions(bare).map((option) => option.label)).toEqual([
      'Dodge (d4 > 0)',
    ]);
    expect(musterReactionOptions(bare).map((option) => option.label)).toEqual(['Fist']);

    const swordShield = { ...bare, held: [sword, shield] };
    expect(defaultMusterStance(swordShield).defenses).toEqual([
      { kind: 'parry', item: shield },
      { kind: 'dodge' },
    ]);
    expect(musterDefenseOptions(swordShield).map((option) => option.label)).toEqual([
      expect.stringContaining('Dodge'),
      'Parry with Longsword',
      'Parry with Shield',
    ]);
    expect(musterReactionOptions(swordShield).map((option) => option.label)).toEqual([
      'Longsword',
    ]);
  });

  it('sets, switches and sanitizes a soldier stance during muster', () => {
    let roster = addItem(blankRoster(), 0, sword, 'held').roster;
    roster = addItem(roster, 0, dagger, 'held').roster;
    const soldier = roster.soldiers[0]!;
    expect(musterStanceFor(soldier).defenses).toEqual([{ kind: 'dodge' }]);

    const aggressive = setMusterStanceMode(roster, 0, 'aggressive');
    expect(aggressive.changed).toBe(true);
    roster = aggressive.roster;
    expect(roster.soldiers[0]?.stance?.mode).toBe('aggressive');
    expect(roster.soldiers[0]?.stance?.reactions.map((pref) => pref.damageType)).toEqual([
      null,
      'slashing',
      'piercing',
    ]);
    expect(roster.soldiers[0]?.stance?.defenses).toEqual([{ kind: 'dodge' }]);

    const custom: MusterStance = {
      mode: 'defensive',
      reactions: [
        {
          weapon: { kind: 'weapon', id: 'dagger' },
          mode: 'melee',
          damageType: 'slashing',
        },
        {
          weapon: { kind: 'weapon', id: 'longsword' },
          mode: 'melee',
          damageType: 'slashing',
        },
        {
          weapon: { kind: 'weapon', id: 'dagger' },
          mode: 'melee',
          damageType: 'slashing',
        },
      ],
      defenses: [
        { kind: 'parry', item: dagger },
        { kind: 'dodge' },
        { kind: 'dodge' },
      ],
    };
    const set = setMusterStance(roster, 0, custom);
    expect(set.changed).toBe(true);
    // The legacy slashing longsword preference is normalized to automatic.
    const automaticLongsword: MusterReactionPreference = {
      weapon: { kind: 'weapon', id: 'longsword' },
      mode: 'melee',
      damageType: null,
    };
    expect(set.roster.soldiers[0]?.stance).toEqual({
      mode: 'defensive',
      reactions: [custom.reactions[0]!, automaticLongsword],
      defenses: [
        { kind: 'parry', item: dagger },
        { kind: 'dodge' },
      ],
    });

    // Removing the dagger prunes its reaction and parry preferences.
    const removed = removeItem(set.roster, 0, 'held', 1);
    expect(removed.roster.soldiers[0]?.stance?.reactions).toEqual([automaticLongsword]);
    expect(removed.roster.soldiers[0]?.stance?.defenses).toEqual([{ kind: 'dodge' }]);
    expect(
      sanitizeMusterStance(custom, removed.roster.soldiers[0]!).defenses,
    ).toEqual([{ kind: 'dodge' }]);
  });

  it('promotes a shield picked up or drawn during muster and keeps it when stowed', () => {
    let roster = addItem(blankRoster(), 0, sword, 'held').roster;
    roster = setMusterStance(roster, 0, {
      mode: 'defensive',
      reactions: [],
      defenses: [{ kind: 'dodge' }],
    }).roster;
    roster = addItem(roster, 0, shield, 'held').roster;
    expect(roster.soldiers[0]?.stance?.defenses).toEqual([
      { kind: 'parry', item: shield },
      { kind: 'dodge' },
    ]);

    const stowed = moveItem(roster, 0, 'held', 1, 0, 'stowed');
    expect(stowed.changed).toBe(true);
    expect(stowed.roster.soldiers[0]?.stance?.defenses).toEqual([
      { kind: 'parry', item: shield },
      { kind: 'dodge' },
    ]);

    const drawn = moveItem(stowed.roster, 0, 'stowed', 0, 0, 'held');
    expect(drawn.changed).toBe(true);
    expect(drawn.roster.soldiers[0]?.stance?.defenses).toEqual([
      { kind: 'parry', item: shield },
      { kind: 'dodge' },
    ]);
  });

  it('carries an explicit stance into rosters, roster data and engine setups', () => {
    let roster = addItem(blankRoster(), 0, sword, 'held').roster;
    roster = addItem(roster, 0, shield, 'held').roster;
    const stance: MusterStance = {
      mode: 'aggressive',
      reactions: [
        {
          weapon: { kind: 'weapon', id: 'longsword' },
          mode: 'melee',
          damageType: null,
        },
      ],
      defenses: [
        { kind: 'parry', item: shield },
        { kind: 'dodge' },
      ],
    };
    roster = setMusterStance(roster, 0, stance).roster;
    const deployed = defaultDeployment(roster, 0);
    expect(toMusterRosterData(deployed).soldiers[0]?.stance).toEqual(stance);
    expect(toPlayerSetup(deployed, 0).soldiers[0]?.stance).toEqual(stance);
    expect(validateRoster(deployed).valid).toBe(true);
  });
});

describe('roster validation and warnings', () => {
  it('reports structural errors without crashing on a hand-built invalid roster', () => {
    const overBudget: MusterRoster = {
      soldiers: [
        { ...emptySoldier('A'), armor: ['fullPlate', 'chainmail'], held: [sword, sword] },
        { ...emptySoldier('B'), armor: ['fullPlate', 'chainmail'] },
        { ...emptySoldier('C'), armor: ['fullPlate', 'gambeson', 'gambeson'] },
        { ...emptySoldier('D'), armor: ['gambeson'], held: [sword, sword, shield], stowed: [sword] },
      ],
    };
    const errors = validateRoster(overBudget).errors.join('\n');
    expect(errors).toContain('budget');
    expect(errors).toContain('Too many Longsword');
    expect(errors).toContain('Too many Full Plate');
    expect(errors).toContain('Too many Gambeson');
    expect(errors).toContain('more than 3 items');
    expect(errors).toContain('cannot hold that much');
    expect(errors).toContain('more than one layer');

    const hands: MusterRoster = {
      soldiers: blankRoster().soldiers.map((soldier, index) =>
        index === 0 ? { ...soldier, held: [bow, sword] } : soldier,
      ),
    };
    expect(validateRoster(hands).errors.join(' ')).toContain('cannot hold that much');

    const badAmmo: MusterRoster = {
      soldiers: blankRoster().soldiers.map((soldier, index) =>
        index === 0 ? { ...soldier, arrows: 5, bullets: -10 } : soldier,
      ),
    };
    const ammoErrors = validateRoster(badAmmo).errors.join('\n');
    expect(ammoErrors).toContain('bundles of 10');
    expect(ammoErrors).toContain('partial ammunition bundle');
    expect(ammoErrors).toContain('negative ammunition');

    const wrongCount = validateRoster({ soldiers: [] });
    expect(wrongCount.errors.join(' ')).toContain('exactly four');
  });

  it('warns about unspent coins, unarmed soldiers, missing or surplus ammo and duplicate names', () => {
    let roster = addItem(blankRoster(), 0, bow, 'held').roster;
    roster = renameSoldier(roster, 0, 'Bryn');
    roster = renameSoldier(roster, 1, '   ');
    roster = renameSoldier(roster, 2, 'Bryn');
    let result = validateRoster(roster);
    expect(result.valid).toBe(true);
    expect(result.warnings.join('\n')).toContain('will be lost');
    expect(result.warnings.join('\n')).toContain('Bryn carries a Longbow but no arrows');
    expect(result.warnings.join('\n')).toContain('empty hands');
    expect(result.warnings.join('\n')).toContain('no name');
    expect(result.warnings.join('\n')).toContain('"Bryn" is used more than once');

    roster = addItem(blankRoster(), 0, sling, 'held').roster;
    expect(validateRoster(roster).warnings.join('\n')).toContain('Sling but no bullets');
    roster = changeAmmo(roster, 0, 'arrow', 1).roster;
    expect(validateRoster(roster).warnings.join('\n')).toContain('arrows but no Longbow');
    roster = changeAmmo(roster, 0, 'bullet', 1).roster;
    const withBoth = changeAmmo(roster, 0, 'arrow', 1).roster;
    expect(validateRoster(withBoth).warnings.join('\n')).toContain('no Longbow');
    const bulletsOnly = changeAmmo(addItem(blankRoster(), 0, sword, 'held').roster, 0, 'bullet', 1).roster;
    expect(validateRoster(bulletsOnly).warnings.join('\n')).toContain('bullets but no Sling');
    const exact = validateRoster(rosterFromPreset(PRESET_IDS[1]!));
    expect(exact.warnings.some((warning) => warning.includes('unspent'))).toBe(false);
  });

  it('validates an arrow-bundle budget edge and an exact-budget preset', () => {
    const exact = rosterFromPreset('archers');
    expect(rosterCost(exact)).toBe(50);
    expect(validateRoster(exact).valid).toBe(true);
    expect(validateRoster(exact).warnings.every((warning) => !warning.includes('unspent'))).toBe(true);
  });
});
