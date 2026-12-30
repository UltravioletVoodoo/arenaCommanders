import { NORTH, SOUTH, START_TILES, type Direction, type TileId } from './board';
import { ARMOR, type ArmorId } from './data/armor';
import { SHOP_STOCK, TOOLS, type ToolId } from './data/tools';
import { WEAPONS, type WeaponId } from './data/weapons';
import {
  FIST_PROFILE,
  FIST_WEAPON_ID,
  canParryWith,
  isUnarmed,
  makeTool,
  makeWeapon,
  profileAllowsDamageType,
  profilesForMode,
  reactionPreferenceKey,
  type Item,
} from './inventory';
import type {
  MusterDefensePreference,
  MusterItemRef,
  MusterReactionPreference,
  MusterStance,
  PlayerId,
  PlayerSetup,
  ReactionAttackPreference,
  SetupItem,
  SoldierSetup,
  Stance,
} from './types';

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
  /** Optional stance chosen during muster; omitted uses the engine default. */
  readonly stance?: MusterStance;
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

function isFistRef(value: unknown): value is { readonly kind: 'fist' } {
  return isRecord(value) && value.kind === 'fist';
}

function isMusterItemRef(value: unknown): value is MusterItemRef {
  return isFistRef(value) || isSetupItem(value);
}

/** Deep-copy a muster stance so roster drafts never share mutable arrays. */
export function cloneMusterStance(stance: MusterStance): MusterStance {
  return {
    mode: stance.mode,
    reactions: stance.reactions.map((pref) => ({
      weapon: { ...pref.weapon },
      mode: pref.mode,
      damageType: pref.damageType,
    })),
    defenses: stance.defenses.map((pref) =>
      pref.kind === 'dodge'
        ? { kind: 'dodge' as const }
        : { kind: 'parry' as const, item: { ...pref.item } },
    ),
  };
}

function setupItemToRuntime(item: SetupItem, uid = 'setup'): Item {
  return item.kind === 'weapon' ? makeWeapon(uid, item.id) : makeTool(uid, item.id);
}

function setupItemCarried(
  item: SetupItem,
  held: readonly SetupItem[],
  stowed: readonly SetupItem[],
): boolean {
  return [...held, ...stowed].some(
    (entry) => entry.kind === item.kind && entry.id === item.id,
  );
}

/** Validate a setup-time stance against the soldier's carried setup gear. */
export function validateMusterStance(
  value: unknown,
  held: readonly SetupItem[],
  stowed: readonly SetupItem[],
): string | null {
  if (!isRecord(value)) return 'stance must be an object';
  if (value.mode !== 'aggressive' && value.mode !== 'defensive') {
    return `unknown stance mode ${String(value.mode)}`;
  }
  if (!Array.isArray(value.reactions)) return 'reaction preferences must be a list';
  if (!Array.isArray(value.defenses)) return 'defense preferences must be a list';

  const heldRuntime = held.map((item) => setupItemToRuntime(item));
  for (const raw of value.reactions) {
    if (
      !isRecord(raw) ||
      !isMusterItemRef(raw.weapon) ||
      typeof raw.mode !== 'string' ||
      (raw.damageType !== null && typeof raw.damageType !== 'string')
    ) {
      return 'reaction preference is invalid';
    }
    const pref = raw as unknown as MusterReactionPreference;
    if (pref.weapon.kind === 'fist') {
      if (
        !isUnarmed(heldRuntime) ||
        pref.mode !== FIST_PROFILE.mode ||
        pref.damageType !== FIST_PROFILE.damageType
      ) {
        return 'Fist reaction requires an unarmed soldier';
      }
      continue;
    }
    if (!setupItemCarried(pref.weapon, held, stowed)) {
      return 'reaction weapon is not carried';
    }
    if (pref.weapon.kind !== 'weapon') return 'reaction weapon must be a weapon';
    const profile = profilesForMode(setupItemToRuntime(pref.weapon), pref.mode).find(
      (entry) =>
        entry.mode === pref.mode &&
        profileAllowsDamageType(entry, pref.damageType),
    );
    if (!profile) {
      return `reaction weapon cannot make a ${pref.mode} ${pref.damageType ?? 'automatic'} attack`;
    }
  }

  for (const raw of value.defenses) {
    if (!isRecord(raw)) return 'defense preference is invalid';
    if (raw.kind === 'dodge') continue;
    if (raw.kind !== 'parry' || !isSetupItem(raw.item)) {
      return 'defense preference is invalid';
    }
    const pref = raw as unknown as MusterDefensePreference;
    if (pref.kind !== 'parry') continue;
    if (!setupItemCarried(pref.item, held, stowed)) {
      return 'defense item is not carried';
    }
    if (!canParryWith(setupItemToRuntime(pref.item))) {
      return `${pref.item.id} cannot parry`;
    }
  }
  return null;
}

/**
 * Translate a muster stance into a runtime stance against the actual soldier
 * items (with runtime uids). Invalid or missing references are dropped.
 */
export function resolveMusterStance(
  stance: MusterStance,
  held: readonly Item[],
  stowed: readonly Item[],
): Stance {
  const findItem = (ref: SetupItem): Item | undefined =>
    held.find((item) => item.kind === ref.kind && item.id === ref.id) ??
    stowed.find((item) => item.kind === ref.kind && item.id === ref.id);

  const reactions: ReactionAttackPreference[] = [];
  const seenReactions = new Set<string>();
  for (const pref of stance.reactions) {
    let resolved: ReactionAttackPreference | null = null;
    if (pref.weapon.kind === 'fist') {
      if (
        isUnarmed(held) &&
        pref.mode === FIST_PROFILE.mode &&
        pref.damageType === FIST_PROFILE.damageType
      ) {
        resolved = {
          weaponUid: FIST_WEAPON_ID,
          mode: FIST_PROFILE.mode,
          damageType: FIST_PROFILE.damageType,
        };
      }
    } else {
      const item = findItem(pref.weapon);
      const profile =
        item?.kind === 'weapon'
          ? profilesForMode(item, pref.mode).find(
              (entry) =>
                entry.mode === pref.mode &&
                profileAllowsDamageType(entry, pref.damageType),
            )
          : undefined;
      if (item?.kind === 'weapon' && profile) {
        resolved = {
          weaponUid: item.uid,
          mode: profile.mode,
          damageType: profile.versatile ? null : profile.damageType,
        };
      }
    }
    if (resolved === null) continue;
    const key = reactionPreferenceKey(resolved);
    if (seenReactions.has(key)) continue;
    seenReactions.add(key);
    reactions.push(resolved);
  }

  const defenses: Array<Stance['defenses'][number]> = [];
  const seenDefenses = new Set<string>();
  for (const pref of stance.defenses) {
    if (pref.kind === 'dodge') {
      if (!seenDefenses.has('dodge')) {
        seenDefenses.add('dodge');
        defenses.push({ kind: 'dodge' });
      }
      continue;
    }
    const item = findItem(pref.item);
    if (!item || !canParryWith(item)) continue;
    if (seenDefenses.has(item.uid)) continue;
    seenDefenses.add(item.uid);
    defenses.push({ kind: 'parry', itemUid: item.uid });
  }

  return { mode: stance.mode, reactions, defenses };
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
    if (raw.stance !== undefined) {
      const stanceError = validateMusterStance(raw.stance, heldItems, stowedItems);
      if (stanceError !== null) {
        errors.push(`${label} has an invalid stance: ${stanceError}.`);
      }
    }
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
    ...(soldier.stance !== undefined
      ? { stance: cloneMusterStance(soldier.stance) }
      : {}),
  }));
  return { soldiers };
}
