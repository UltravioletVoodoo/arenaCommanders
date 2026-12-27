import { NORTH, SOUTH, START_TILES, type Direction, type TileId } from './board';
import { ARMOR, type ArmorId } from './data/armor';
import { SHOP_STOCK, TOOLS, type ToolId } from './data/tools';
import { WEAPONS, type WeaponId } from './data/weapons';
import type { PlayerId, PlayerSetup, SetupItem, SoldierSetup } from './types';

/**
 * Serializable muster draft shared by the UI and the online protocol.
 * A player's whole army is bought from their own copy of the shop (D60).
 */
export interface MusterRosterData {
  readonly soldiers: readonly MusterSoldierData[];
}

export interface MusterSoldierData {
  readonly name: string;
  /** Starting tile in this player's deployment zone. All four must be distinct. */
  readonly tile: TileId;
  readonly held: readonly SetupItem[];
  readonly stowed: readonly SetupItem[];
  readonly armor: readonly ArmorId[];
  readonly arrows: number;
  readonly bullets: number;
}

export const MUSTER_BUDGET = 50;
export const MAX_CARRIED_ITEMS = 3;
export const ARROW_BUNDLE_COST = SHOP_STOCK.arrowBundleCost;
export const ARROW_BUNDLE_SIZE = SHOP_STOCK.arrowsPerBundle;
export const BULLET_BUNDLE_SIZE = 10;
export const SOLDIER_NAMES_PER_PLAYER = 4;
/** Player 1's four default names, then Player 2's four, so unchanged rosters never collide. */
export const DEFAULT_SOLDIER_NAMES: readonly string[] = [
  'Beowulf',
  'Odysseus',
  'Achilles',
  'Leonidas',
  'Gilgamesh',
  'Hector',
  'Wukong',
  'Perseus',
];

/** The default display name for one slot in one player's roster. */
export function defaultSoldierName(player: PlayerId, index: number): string {
  const offset = (player === 1 ? 1 : 0) * SOLDIER_NAMES_PER_PLAYER;
  return DEFAULT_SOLDIER_NAMES[offset + index] ?? `Soldier ${index + 1}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSetupItem(value: unknown): value is SetupItem {
  if (!isRecord(value) || typeof value.id !== 'string') return false;
  if (value.kind === 'weapon') return value.id in WEAPONS;
  if (value.kind === 'tool') return value.id in TOOLS;
  return false;
}

/**
 * Check that an untrusted roster is structurally legal and obeys the shop,
 * budget, hand, carry and deployment limits. Warnings are deliberately not
 * errors: the online game only requires a deployable roster. Every soldier
 * must stand on a distinct starting tile in that player's zone.
 */
export function validateMusterRoster(value: unknown, player: PlayerId = 0): string[] {
  const errors: string[] = [];
  if (!isRecord(value) || !Array.isArray(value.soldiers)) {
    return ['Roster must contain a soldiers list.'];
  }
  if (value.soldiers.length !== 4) {
    errors.push('A roster must contain exactly four soldiers.');
  }

  const startTiles = START_TILES[player]!;
  const usedTiles = new Map<TileId, number>();
  let coins = 0;
  let arrows = 0;
  let bullets = 0;
  const weaponUse = new Map<WeaponId, number>();
  const toolUse = new Map<ToolId, number>();
  const armorUse = new Map<ArmorId, number>();

  value.soldiers.forEach((raw, index) => {
    const label = `Soldier ${index + 1}`;
    if (!isRecord(raw)) {
      errors.push(`${label} is not a valid soldier.`);
      return;
    }
    if (typeof raw.name !== 'string') errors.push(`${label} has no name.`);
    const held = raw.held;
    const stowed = raw.stowed;
    const armor = raw.armor;
    let valid = true;
    if (!Array.isArray(held) || !held.every(isSetupItem)) {
      errors.push(`${label} has invalid held equipment.`);
      valid = false;
    }
    if (!Array.isArray(stowed) || !stowed.every(isSetupItem)) {
      errors.push(`${label} has invalid stowed equipment.`);
      valid = false;
    }
    if (!Array.isArray(armor) || !armor.every((id): id is ArmorId => typeof id === 'string' && id in ARMOR)) {
      errors.push(`${label} has invalid armour.`);
      valid = false;
    }
    if (!Number.isInteger(raw.arrows) || (raw.arrows as number) < 0) {
      errors.push(`${label} has an invalid arrow count.`);
      valid = false;
    }
    if (!Number.isInteger(raw.bullets) || (raw.bullets as number) < 0) {
      errors.push(`${label} has an invalid bullet count.`);
      valid = false;
    }
    if (!Number.isInteger(raw.tile) || !startTiles.includes(raw.tile as TileId)) {
      errors.push(`${label} must deploy on one of Player ${player + 1}'s starting tiles.`);
      valid = false;
    } else {
      const tile = raw.tile as TileId;
      const other = usedTiles.get(tile);
      if (other !== undefined) {
        errors.push(`${label} shares starting tile ${tile} with Soldier ${other + 1}.`);
        valid = false;
      } else {
        usedTiles.set(tile, index);
      }
    }
    if (!valid) return;

    const heldItems = held as SetupItem[];
    const stowedItems = stowed as SetupItem[];
    const armorLayers = armor as ArmorId[];
    const carried = heldItems.length + stowedItems.length;
    if (carried > MAX_CARRIED_ITEMS) {
      errors.push(`${label} carries more than ${MAX_CARRIED_ITEMS} items.`);
    }
    if (new Set(armorLayers).size !== armorLayers.length) {
      errors.push(`${label} wears two layers of the same armour type.`);
    }

    let heldHands = 0;
    const countItem = (item: SetupItem): void => {
      if (item.kind === 'weapon') {
        weaponUse.set(item.id, (weaponUse.get(item.id) ?? 0) + 1);
        coins += WEAPONS[item.id].cost;
      } else {
        toolUse.set(item.id, (toolUse.get(item.id) ?? 0) + 1);
        coins += TOOLS[item.id].cost;
      }
    };
    const countHands = (item: SetupItem): void => {
      heldHands += item.kind === 'weapon' ? WEAPONS[item.id].hands : TOOLS[item.id].hands;
    };
    heldItems.forEach((item) => {
      countItem(item);
      countHands(item);
    });
    stowedItems.forEach(countItem);
    if (heldHands > 2) errors.push(`${label} cannot hold that many hands of equipment.`);

    for (const layer of armorLayers) {
      armorUse.set(layer, (armorUse.get(layer) ?? 0) + 1);
      coins += ARMOR[layer].cost;
    }
    const arrowCount = raw.arrows as number;
    const bulletCount = raw.bullets as number;
    arrows += arrowCount;
    bullets += bulletCount;
    coins += (arrowCount / ARROW_BUNDLE_SIZE) * ARROW_BUNDLE_COST;

    if (arrowCount % ARROW_BUNDLE_SIZE !== 0) errors.push(`${label} has a partial arrow bundle.`);
    if (bulletCount % BULLET_BUNDLE_SIZE !== 0) errors.push(`${label} has a partial bullet bundle.`);
  });

  if (coins > MUSTER_BUDGET) {
    errors.push(`The roster costs ${coins} coins; the budget is ${MUSTER_BUDGET}.`);
  }
  for (const id of Object.keys(WEAPONS) as WeaponId[]) {
    if ((weaponUse.get(id) ?? 0) > SHOP_STOCK.eachWeapon) {
      errors.push(`Too many ${WEAPONS[id].name} items in the roster.`);
    }
  }
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    const limit = id === 'shield' ? SHOP_STOCK.shield : SHOP_STOCK.bolas;
    if ((toolUse.get(id) ?? 0) > limit) {
      errors.push(`Too many ${TOOLS[id].name} items in the roster.`);
    }
  }
  for (const id of Object.keys(ARMOR) as ArmorId[]) {
    if ((armorUse.get(id) ?? 0) > SHOP_STOCK.eachArmor) {
      errors.push(`Too many ${ARMOR[id].name} layers in the roster.`);
    }
  }
  if (arrows > SHOP_STOCK.arrows) errors.push('Too many arrows in the roster.');
  if (bullets > SHOP_STOCK.bullets) errors.push('Too many bullets in the roster.');

  return errors;
}

/** Trimmed display name with the same fallback as the muster screen. */
export function musterSoldierName(name: string, index: number, player: PlayerId = 0): string {
  const trimmed = name.trim().slice(0, 18);
  return trimmed || defaultSoldierName(player, index);
}

/** Build the engine deployment setup for one seat from a legal roster. */
export function musterRosterToSetup(roster: MusterRosterData, player: PlayerId): PlayerSetup {
  const facing: Direction = player === 0 ? SOUTH : NORTH;
  const soldiers: SoldierSetup[] = roster.soldiers.map((soldier, index) => ({
    tile: soldier.tile,
    facing,
    name: musterSoldierName(soldier.name, index, player),
    held: soldier.held.map((item) => ({ ...item })),
    stowed: soldier.stowed.map((item) => ({ ...item })),
    armor: [...soldier.armor],
    ...(soldier.arrows > 0 || soldier.bullets > 0
      ? { ammo: { arrow: soldier.arrows, bullet: soldier.bullets } }
      : {}),
  }));
  return { soldiers };
}
