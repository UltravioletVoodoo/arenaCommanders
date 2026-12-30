import {
  AMMO,
  ARMOR,
  ARMOR_ORDER,
  DEFAULT_SOLDIER_NAMES,
  FIST_PROFILE,
  NORTH,
  SHOP_STOCK,
  SOUTH,
  START_TILES,
  TOOLS,
  WEAPONS,
  canParryWith,
  cloneMusterStance,
  defaultSoldierName,
  encumbranceFromWeight,
  encumbranceSpeed,
  isUnarmed,
  makeTool,
  makeWeapon,
  profilesForMode,
  validateMusterStance,
  type ArmorId,
  type Item,
  type MusterDefensePreference,
  type MusterReactionPreference,
  type MusterRosterData,
  type MusterStance,
  type PlayerId,
  type PlayerSetup,
  type SetupItem,
  type SoldierSetup,
  type TileId,
  type ToolId,
  type WeaponId,
} from '@arena/engine';
import { getPreset, type PresetId } from '../match/presets';

export { DEFAULT_SOLDIER_NAMES, defaultSoldierName };

export const MUSTER_BUDGET = 50;
export const MAX_CARRIED_ITEMS = 3;
export const ARROW_BUNDLE_SIZE = SHOP_STOCK.arrowsPerBundle;
export const BULLET_BUNDLE_SIZE = 10;
export const ARROW_BUNDLE_COST = SHOP_STOCK.arrowBundleCost;
export const MAX_NAME_LENGTH = 18;

export type MusterItem = SetupItem;
export type ShopItem =
  | { readonly kind: 'weapon'; readonly id: WeaponId }
  | { readonly kind: 'tool'; readonly id: ToolId }
  | { readonly kind: 'armor'; readonly id: ArmorId };

export type Placement = 'auto' | 'held' | 'stowed';
export type CarryZone = 'held' | 'stowed';

export interface MusterSoldier {
  readonly name: string;
  /** Chosen starting tile; null while the soldier is still in the deployment tray. */
  readonly tile: TileId | null;
  readonly held: readonly MusterItem[];
  readonly stowed: readonly MusterItem[];
  /** Worn lightest to heaviest, one layer per type (D14). */
  readonly armor: readonly ArmorId[];
  /** Whole arrows, always a multiple of ARROW_BUNDLE_SIZE. */
  readonly arrows: number;
  /** Whole bullets, always a multiple of BULLET_BUNDLE_SIZE. */
  readonly bullets: number;
  /** Reaction stance set during muster; omitted uses the derived default. */
  readonly stance?: MusterStance;
}

export interface MusterRoster {
  readonly soldiers: readonly MusterSoldier[];
}

export interface RosterEdit {
  readonly roster: MusterRoster;
  readonly changed: boolean;
  /** Where the item ended up when a placement succeeded. */
  readonly placed?: 'held' | 'stowed' | 'armor';
  readonly error?: string;
}

export interface RosterUsage {
  readonly weapons: Readonly<Record<WeaponId, number>>;
  readonly tools: Readonly<Record<ToolId, number>>;
  readonly armor: Readonly<Record<ArmorId, number>>;
  readonly arrows: number;
  readonly bullets: number;
}

export interface RemainingStock {
  readonly weapons: Readonly<Record<WeaponId, number>>;
  readonly tools: Readonly<Record<ToolId, number>>;
  readonly armor: Readonly<Record<ArmorId, number>>;
  readonly arrowBundles: number;
  readonly bulletBundles: number;
}

export interface SoldierStats {
  readonly weight: number;
  readonly encumbrance: number;
  readonly speed: number;
  readonly dodgePercent: number;
  readonly handsUsed: number;
  readonly carried: number;
  readonly cost: number;
}

export interface RosterValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

function coinLabel(count: number): string {
  return `${count} coin${count === 1 ? '' : 's'}`;
}

export function emptySoldier(name: string, tile: TileId | null = null): MusterSoldier {
  return { name, tile, held: [], stowed: [], armor: [], arrows: 0, bullets: 0 };
}

/* ------------------------------------------------------------------ */
/* Stance                                                               */
/* ------------------------------------------------------------------ */

export interface MusterStanceOption<P> {
  readonly preference: P;
  readonly label: string;
  readonly held: boolean;
}

function previewItem(item: SetupItem): Item {
  return item.kind === 'weapon'
    ? makeWeapon('stance-preview', item.id)
    : makeTool('stance-preview', item.id);
}

function sameSetupItem(a: SetupItem, b: SetupItem): boolean {
  return a.kind === b.kind && a.id === b.id;
}

function itemIsCarried(soldier: MusterSoldier, item: SetupItem): boolean {
  return [...soldier.held, ...soldier.stowed].some((entry) =>
    sameSetupItem(entry, item),
  );
}

function isShieldItem(item: SetupItem): boolean {
  return item.kind === 'tool' && item.id === 'shield';
}

export function musterDefenseKey(preference: MusterDefensePreference): string {
  return preference.kind === 'dodge'
    ? 'dodge'
    : `parry:${preference.item.kind}:${preference.item.id}`;
}

export function musterReactionKey(preference: MusterReactionPreference): string {
  const weaponKey =
    preference.weapon.kind === 'fist'
      ? 'fist'
      : `${preference.weapon.kind}:${preference.weapon.id}`;
  const autoLongsword =
    preference.weapon.kind === 'weapon' &&
    preference.weapon.id === 'longsword' &&
    preference.mode === 'melee';
  const damageKey = autoLongsword ? 'auto' : preference.damageType;
  return `attack:${weaponKey}|${preference.mode}|${damageKey}`;
}

export function musterPreferenceKey(
  preference: MusterDefensePreference | MusterReactionPreference,
): string {
  return 'kind' in preference
    ? musterDefenseKey(preference)
    : musterReactionKey(preference);
}

/** Every defensive preference the soldier could set with this gear. */
export function musterDefenseOptions(
  soldier: MusterSoldier,
): MusterStanceOption<MusterDefensePreference>[] {
  const options: MusterStanceOption<MusterDefensePreference>[] = [
    {
      preference: { kind: 'dodge' },
      label: `Dodge (d4 > ${soldierStats(soldier).encumbrance})`,
      held: true,
    },
  ];
  const seen = new Set<string>();
  const add = (items: readonly MusterItem[], held: boolean): void => {
    for (const item of items) {
      if (!canParryWith(previewItem(item))) continue;
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        preference: { kind: 'parry', item: { ...item } },
        label: `Parry with ${itemName(item)}${held ? '' : ' (stowed)'}`,
        held,
      });
    }
  };
  add(soldier.held, true);
  add(soldier.stowed, false);
  return options;
}

/** Every aggressive reaction profile the soldier could set with this gear. */
export function musterReactionOptions(
  soldier: MusterSoldier,
): MusterStanceOption<MusterReactionPreference>[] {
  const options: MusterStanceOption<MusterReactionPreference>[] = [];
  const seen = new Set<string>();
  const add = (items: readonly MusterItem[], held: boolean): void => {
    for (const item of items) {
      if (item.kind !== 'weapon') continue;
      for (const profile of profilesForMode(previewItem(item), 'melee')) {
        const preference: MusterReactionPreference = {
          weapon: { kind: 'weapon', id: item.id },
          mode: profile.mode,
          damageType: profile.versatile ? null : profile.damageType,
        };
        const key = musterReactionKey(preference);
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          preference,
          label: `${profile.label}${held ? '' : ' (stowed)'}`,
          held,
        });
      }
    }
  };
  add(soldier.held, true);
  if (isUnarmed(soldier.held.map(previewItem))) {
    const preference: MusterReactionPreference = {
      weapon: { kind: 'fist' },
      mode: FIST_PROFILE.mode,
      damageType: FIST_PROFILE.damageType,
    };
    const key = musterReactionKey(preference);
    if (!seen.has(key)) {
      seen.add(key);
      options.push({ preference, label: FIST_PROFILE.label, held: true });
    }
  }
  add(soldier.stowed, false);
  return options;
}

function defaultMusterDefenses(soldier: MusterSoldier): MusterDefensePreference[] {
  const defenses: MusterDefensePreference[] = [];
  if (soldier.held.some(isShieldItem)) {
    defenses.push({ kind: 'parry', item: { kind: 'tool', id: 'shield' } });
  }
  defenses.push({ kind: 'dodge' });
  return defenses;
}

/** Default stance: defensive, held shield Parry first or Dodge, all reactions queued. */
export function defaultMusterStance(soldier: MusterSoldier): MusterStance {
  return {
    mode: 'defensive',
    reactions: musterReactionOptions(soldier).map((option) => option.preference),
    defenses: defaultMusterDefenses(soldier),
  };
}

/** Drop preferences that no longer match the soldier's carried gear. */
export function sanitizeMusterStance(
  stance: MusterStance,
  soldier: MusterSoldier,
): MusterStance {
  const validReactions = new Map(
    musterReactionOptions(soldier).map((option) => [
      musterReactionKey(option.preference),
      option.preference,
    ]),
  );
  const reactions: MusterReactionPreference[] = [];
  const seenReactions = new Set<string>();
  for (const preference of stance.reactions) {
    const key = musterReactionKey(preference);
    const canonical = validReactions.get(key);
    if (!canonical || seenReactions.has(key)) continue;
    seenReactions.add(key);
    reactions.push({ ...canonical, weapon: { ...canonical.weapon } });
  }

  const defenses: MusterDefensePreference[] = [];
  const seenDefenses = new Set<string>();
  for (const preference of stance.defenses) {
    if (preference.kind === 'dodge') {
      if (seenDefenses.has('dodge')) continue;
      seenDefenses.add('dodge');
      defenses.push({ kind: 'dodge' });
      continue;
    }
    if (!itemIsCarried(soldier, preference.item)) continue;
    if (!canParryWith(previewItem(preference.item))) continue;
    const key = musterDefenseKey(preference);
    if (seenDefenses.has(key)) continue;
    seenDefenses.add(key);
    defenses.push({ kind: 'parry', item: { ...preference.item } });
  }
  return { mode: stance.mode, reactions, defenses };
}

/** Effective stance shown and exported for this soldier. */
export function musterStanceFor(soldier: MusterSoldier): MusterStance {
  return soldier.stance === undefined
    ? defaultMusterStance(soldier)
    : sanitizeMusterStance(soldier.stance, soldier);
}

/** Normalize an explicit stance after gear changes, promoting a newly held shield. */
function normalizeStanceForGear(
  soldier: MusterSoldier,
  gainedHeld?: MusterItem,
): MusterSoldier {
  if (soldier.stance === undefined) return soldier;
  let stance = sanitizeMusterStance(soldier.stance, soldier);
  if (gainedHeld !== undefined && isShieldItem(gainedHeld)) {
    const shieldPreference: MusterDefensePreference = {
      kind: 'parry',
      item: { kind: 'tool', id: 'shield' },
    };
    stance = {
      ...stance,
      defenses: [
        shieldPreference,
        ...stance.defenses.filter(
          (preference) => musterDefenseKey(preference) !== musterDefenseKey(shieldPreference),
        ),
      ],
    };
  }
  return { ...soldier, stance };
}

export function setMusterStance(
  roster: MusterRoster,
  soldierIndex: number,
  stance: MusterStance,
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  const nextStance = sanitizeMusterStance(stance, soldier);
  if (JSON.stringify(soldier.stance) === JSON.stringify(nextStance)) {
    return { roster, changed: false };
  }
  return {
    roster: replaceSoldier(roster, soldierIndex, { ...soldier, stance: nextStance }),
    changed: true,
  };
}

/** Switch aggressive/defensive, preserving each side's priority list. */
export function setMusterStanceMode(
  roster: MusterRoster,
  soldierIndex: number,
  mode: MusterStance['mode'],
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  const current = musterStanceFor(soldier);
  if (current.mode === mode) return { roster, changed: false };
  const reactions =
    mode === 'aggressive' && current.reactions.length === 0
      ? musterReactionOptions(soldier).map((option) => option.preference)
      : current.reactions;
  const defenses =
    mode === 'defensive' && current.defenses.length === 0
      ? defaultMusterDefenses(soldier)
      : current.defenses;
  return setMusterStance(roster, soldierIndex, { mode, reactions, defenses });
}

/** A fresh roster with four empty soldiers, using that player's default names. */
export function blankRoster(player: PlayerId = 0): MusterRoster {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => emptySoldier(defaultSoldierName(player, index))),
  };
}

/**
 * A draft roster copied from one of the built-in army presets, carrying the
 * preset's default deployment. The interactive muster screen clears tiles
 * when a preset is loaded so the player still deploys every soldier.
 */
export function rosterFromPreset(id: PresetId, player: PlayerId = 0): MusterRoster {
  const preset = getPreset(id);
  const tiles = START_TILES[player]!;
  return {
    soldiers: preset.soldiers.map((soldier, index) => ({
      name: defaultSoldierName(player, index),
      tile: tiles[index]!,
      held: soldier.held.map((item) => ({ ...item })),
      stowed: soldier.stowed.map((item) => ({ ...item })),
      armor: [...soldier.armor],
      arrows: soldier.ammo?.arrow ?? 0,
      bullets: soldier.ammo?.bullet ?? 0,
    })),
  };
}

/** Return every soldier to the deployment tray without touching their kit. */
export function clearDeployment(roster: MusterRoster): MusterRoster {
  return { soldiers: roster.soldiers.map((soldier) => ({ ...soldier, tile: null })) };
}

/**
 * Give each soldier the player's starting tile in card order. This is the
 * conventional deployment used by presets, the AI and test/quick-start helpers;
 * the interactive muster screen always requires the player to place soldiers.
 */
export function defaultDeployment(roster: MusterRoster, player: PlayerId = 0): MusterRoster {
  const tiles = START_TILES[player]!;
  return {
    soldiers: roster.soldiers.map((soldier, index) => ({
      ...soldier,
      tile: tiles[index] ?? null,
    })),
  };
}

/**
 * Make a restored or hand-built draft safe to render: tiles outside the
 * player's zone, duplicates and missing values become unplaced soldiers.
 */
export function normalizeDeployment(roster: MusterRoster, player: PlayerId = 0): MusterRoster {
  const zone = START_TILES[player]!;
  const used = new Set<TileId>();
  return {
    soldiers: roster.soldiers.map((soldier) => {
      const tile =
        typeof soldier.tile === 'number' && zone.includes(soldier.tile) && !used.has(soldier.tile)
          ? soldier.tile
          : null;
      if (tile !== null) used.add(tile);
      const next = { ...soldier, tile };
      return next.stance === undefined
        ? next
        : { ...next, stance: sanitizeMusterStance(next.stance, next) };
    }),
  };
}

export interface DeploymentCheck {
  readonly placed: number;
  readonly unplaced: readonly string[];
  /** Structural problems other than soldiers simply waiting in the tray. */
  readonly errors: readonly string[];
  readonly valid: boolean;
}

/** Inspect deployment progress and report unplaced soldiers separately. */
export function checkDeployment(roster: MusterRoster, player: PlayerId = 0): DeploymentCheck {
  const zone = START_TILES[player]!;
  const unplaced: string[] = [];
  const errors: string[] = [];
  const used = new Map<TileId, number>();
  let placed = 0;
  roster.soldiers.forEach((soldier, index) => {
    const label = soldierDisplayName(soldier, index, player);
    if (soldier.tile === null || soldier.tile === undefined) {
      unplaced.push(label);
      return;
    }
    if (!zone.includes(soldier.tile)) {
      errors.push(`${label} cannot deploy on tile ${soldier.tile}.`);
      return;
    }
    const other = used.get(soldier.tile);
    if (other !== undefined) {
      const otherLabel = soldierDisplayName(roster.soldiers[other]!, other, player);
      errors.push(`${otherLabel} and ${label} cannot share starting tile ${soldier.tile}.`);
      return;
    }
    used.set(soldier.tile, index);
    placed += 1;
  });
  return { placed, unplaced, errors, valid: unplaced.length === 0 && errors.length === 0 };
}

/** Every deployment problem, including soldiers still waiting in the tray. */
export function validateDeployment(roster: MusterRoster, player: PlayerId = 0): string[] {
  const check = checkDeployment(roster, player);
  return [...check.errors, ...check.unplaced.map((label) => `${label} has not been deployed.`)];
}

/**
 * Put a soldier on a starting tile. An unplaced soldier bumps the tile's
 * occupant back to the tray; a placed soldier swaps tiles with the occupant.
 */
export function deploySoldier(
  roster: MusterRoster,
  soldierIndex: number,
  tile: TileId,
  player: PlayerId = 0,
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  if (!START_TILES[player]!.includes(tile)) {
    return reject(roster, `Tile ${tile} is not one of Player ${player + 1}'s starting tiles.`);
  }
  if (soldier.tile === tile) return { roster, changed: false };

  const occupantIndex = roster.soldiers.findIndex(
    (other, index) => index !== soldierIndex && other.tile === tile,
  );
  const displacedTile = soldier.tile;
  const soldiers = roster.soldiers.map((other, index) => {
    if (index === soldierIndex) return { ...other, tile };
    if (index === occupantIndex) return { ...other, tile: displacedTile };
    return other;
  });
  return { roster: { soldiers }, changed: true };
}

/** Return one soldier to the tray, leaving their starting tile empty. */
export function undeploySoldier(roster: MusterRoster, soldierIndex: number): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  if (soldier.tile === null) return { roster, changed: false };
  return {
    roster: replaceSoldier(roster, soldierIndex, { ...soldier, tile: null }),
    changed: true,
  };
}

export function itemName(item: MusterItem): string {
  return item.kind === 'weapon' ? WEAPONS[item.id].name : TOOLS[item.id].name;
}

export function armorName(id: ArmorId): string {
  return ARMOR[id].name;
}

export function shopItemName(item: ShopItem): string {
  return item.kind === 'armor' ? armorName(item.id) : itemName(item);
}

export function itemCost(item: MusterItem): number {
  return item.kind === 'weapon' ? WEAPONS[item.id].cost : TOOLS[item.id].cost;
}

export function itemWeight(item: MusterItem): number {
  return item.kind === 'weapon' ? WEAPONS[item.id].weight : TOOLS[item.id].weight;
}

export function itemHands(item: MusterItem): 1 | 2 {
  return item.kind === 'weapon' ? WEAPONS[item.id].hands : TOOLS[item.id].hands;
}

function handsUsedBy(items: readonly MusterItem[]): number {
  return items.reduce((total, item) => total + itemHands(item), 0);
}

/** Setup-time equivalent of the engine's hand fit check (D14). */
function fitsInSetupHands(held: readonly MusterItem[], item: MusterItem): boolean {
  const used = handsUsedBy(held);
  const needed = itemHands(item);
  if (used + needed > 2) return false;
  // A two-handed item needs both hands free, i.e. nothing else held.
  return needed !== 2 || held.length === 0;
}

export function shopItemCost(item: ShopItem): number {
  if (item.kind === 'armor') return ARMOR[item.id].cost;
  return itemCost(item);
}

export function shopItemWeight(item: ShopItem): number {
  if (item.kind === 'armor') return ARMOR[item.id].weight;
  return itemWeight(item);
}

/** Cost of the weapons, tools, armour and arrow bundles one soldier carries. */
export function soldierCost(soldier: MusterSoldier): number {
  let total = 0;
  for (const item of [...soldier.held, ...soldier.stowed]) total += itemCost(item);
  for (const layer of soldier.armor) total += ARMOR[layer].cost;
  total += (soldier.arrows / ARROW_BUNDLE_SIZE) * ARROW_BUNDLE_COST;
  return total;
}

export function rosterCost(roster: MusterRoster): number {
  return roster.soldiers.reduce((total, soldier) => total + soldierCost(soldier), 0);
}

export function coinsLeft(roster: MusterRoster): number {
  return MUSTER_BUDGET - rosterCost(roster);
}

/** Everything one general's roster draws from their own finite shop. */
export function rosterUsage(roster: MusterRoster): RosterUsage {
  const weapons = Object.fromEntries(
    Object.keys(WEAPONS).map((id) => [id, 0]),
  ) as Record<WeaponId, number>;
  const tools = Object.fromEntries(
    Object.keys(TOOLS).map((id) => [id, 0]),
  ) as Record<ToolId, number>;
  const armor = Object.fromEntries(
    Object.keys(ARMOR).map((id) => [id, 0]),
  ) as Record<ArmorId, number>;
  let arrows = 0;
  let bullets = 0;

  for (const soldier of roster.soldiers) {
    for (const item of [...soldier.held, ...soldier.stowed]) {
      if (item.kind === 'weapon') weapons[item.id] += 1;
      else tools[item.id] += 1;
    }
    for (const layer of soldier.armor) armor[layer] += 1;
    arrows += soldier.arrows;
    bullets += soldier.bullets;
  }

  return { weapons, tools, armor, arrows, bullets };
}

export function stockLimit(item: ShopItem): number {
  if (item.kind === 'weapon') return SHOP_STOCK.eachWeapon;
  if (item.kind === 'tool') return item.id === 'shield' ? SHOP_STOCK.shield : SHOP_STOCK.bolas;
  return SHOP_STOCK.eachArmor;
}

export function stockUsed(roster: MusterRoster, item: ShopItem): number {
  const usage = rosterUsage(roster);
  if (item.kind === 'weapon') return usage.weapons[item.id];
  if (item.kind === 'tool') return usage.tools[item.id];
  return usage.armor[item.id];
}

/** Stock still available in this general's shop. */
export function remainingStock(roster: MusterRoster): RemainingStock {
  const usage = rosterUsage(roster);
  const weapons = Object.fromEntries(
    Object.keys(WEAPONS).map((id) => [id, SHOP_STOCK.eachWeapon - usage.weapons[id as WeaponId]]),
  ) as Record<WeaponId, number>;
  const tools = Object.fromEntries(
    Object.keys(TOOLS).map((id) => [
      id,
      (id === 'shield' ? SHOP_STOCK.shield : SHOP_STOCK.bolas) - usage.tools[id as ToolId],
    ]),
  ) as Record<ToolId, number>;
  const armor = Object.fromEntries(
    Object.keys(ARMOR).map((id) => [id, SHOP_STOCK.eachArmor - usage.armor[id as ArmorId]]),
  ) as Record<ArmorId, number>;

  return {
    weapons,
    tools,
    armor,
    arrowBundles: (SHOP_STOCK.arrows - usage.arrows) / ARROW_BUNDLE_SIZE,
    bulletBundles: (SHOP_STOCK.bullets - usage.bullets) / BULLET_BUNDLE_SIZE,
  };
}

/** Stock left for one shop item. */
export function stockRemaining(roster: MusterRoster, item: ShopItem): number {
  const remaining = remainingStock(roster);
  if (item.kind === 'weapon') return remaining.weapons[item.id];
  if (item.kind === 'tool') return remaining.tools[item.id];
  return remaining.armor[item.id];
}

/** Whether the item can be bought and placed somewhere on this soldier. */
export function canAddItemFromShop(
  roster: MusterRoster,
  soldierIndex: number,
  item: ShopItem,
): boolean {
  if (item.kind === 'armor') return addArmor(roster, soldierIndex, item.id).changed;
  return addItem(roster, soldierIndex, item, 'auto').changed;
}

export function soldierWeight(soldier: MusterSoldier): number {
  let total = 0;
  for (const item of [...soldier.held, ...soldier.stowed]) total += itemWeight(item);
  for (const layer of soldier.armor) total += ARMOR[layer].weight;
  total += soldier.arrows * AMMO.arrow.weight;
  total += soldier.bullets * AMMO.bullet.weight;
  return total;
}

export function soldierStats(soldier: MusterSoldier): SoldierStats {
  const weight = soldierWeight(soldier);
  const encumbrance = encumbranceFromWeight(weight);
  return {
    weight,
    encumbrance,
    speed: encumbranceSpeed(encumbrance),
    dodgePercent: Math.max(0, (4 - encumbrance) * 25),
    handsUsed: handsUsedBy(soldier.held),
    carried: soldier.held.length + soldier.stowed.length,
    cost: soldierCost(soldier),
  };
}

function replaceSoldier(
  roster: MusterRoster,
  soldierIndex: number,
  soldier: MusterSoldier,
): MusterRoster {
  return {
    soldiers: roster.soldiers.map((entry, index) => (index === soldierIndex ? soldier : entry)),
  };
}

function reject(roster: MusterRoster, error: string): RosterEdit {
  return { roster, changed: false, error };
}

function noMoreStock(item: ShopItem): string {
  return `No ${shopItemName(item)} left in your shop.`;
}

function notEnoughCoins(needed: number, available: number, label = ''): string {
  const prefix = label ? `${label} costs ${coinLabel(needed)}` : `${coinLabel(needed)} needed`;
  return `Not enough coins: ${prefix}, and you have ${coinLabel(available)} left.`;
}

function handsError(soldier: MusterSoldier, item: MusterItem): string {
  return itemHands(item) === 2
    ? `${soldier.name} needs both hands free to hold a two-handed ${itemName(item)}.`
    : `${soldier.name} needs a free hand to hold ${itemName(item)}.`;
}

function noRoomError(soldier: MusterSoldier): string {
  return `${soldier.name} already carries ${MAX_CARRIED_ITEMS} items.`;
}

/** Put an already-owned item on a soldier, checking only hands and carried count. */
function placeOwnedItem(
  roster: MusterRoster,
  soldierIndex: number,
  item: MusterItem,
  placement: Placement,
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  const carried = soldier.held.length + soldier.stowed.length;
  if (carried >= MAX_CARRIED_ITEMS) return reject(roster, noRoomError(soldier));

  let target: CarryZone;
  if (placement === 'auto') {
    target = fitsInSetupHands(soldier.held, item) ? 'held' : 'stowed';
  } else if (placement === 'held') {
    if (!fitsInSetupHands(soldier.held, item)) {
      return reject(roster, handsError(soldier, item));
    }
    target = 'held';
  } else {
    target = 'stowed';
  }

  const rawNext: MusterSoldier =
    target === 'held'
      ? { ...soldier, held: [...soldier.held, item] }
      : { ...soldier, stowed: [...soldier.stowed, item] };
  const next = normalizeStanceForGear(rawNext, target === 'held' ? item : undefined);
  return { roster: replaceSoldier(roster, soldierIndex, next), changed: true, placed: target };
}

/**
 * Buy a weapon or tool and put it in hand, in the pack, or let the soldier
 * fit it automatically. Pack drops always stow; hand drops require free hands.
 */
export function addItem(
  roster: MusterRoster,
  soldierIndex: number,
  item: MusterItem,
  placement: Placement = 'auto',
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');

  if (stockRemaining(roster, item) <= 0) return reject(roster, noMoreStock(item));
  const cost = itemCost(item);
  const coins = coinsLeft(roster);
  if (cost > coins) {
    return reject(roster, notEnoughCoins(cost, coins, itemName(item)));
  }
  const placed = placeOwnedItem(roster, soldierIndex, { ...item }, placement);
  return placed;
}

export function removeItem(
  roster: MusterRoster,
  soldierIndex: number,
  zone: CarryZone,
  itemIndex: number,
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  const items = zone === 'held' ? soldier.held : soldier.stowed;
  if (itemIndex < 0 || itemIndex >= items.length) return reject(roster, 'That item is no longer there.');

  const nextItems = items.filter((_, index) => index !== itemIndex);
  const rawNext: MusterSoldier =
    zone === 'held' ? { ...soldier, held: nextItems } : { ...soldier, stowed: nextItems };
  const next = normalizeStanceForGear(rawNext);
  return { roster: replaceSoldier(roster, soldierIndex, next), changed: true };
}

/**
 * Move an owned item between hands and pack, or to another soldier's hands or
 * pack. Stock and coins are unchanged because the item stays in the roster.
 */
export function moveItem(
  roster: MusterRoster,
  fromSoldier: number,
  fromZone: CarryZone,
  itemIndex: number,
  toSoldier: number,
  toPlacement: Placement,
): RosterEdit {
  const source = roster.soldiers[fromSoldier];
  if (!source) return reject(roster, 'Unknown soldier.');
  const items = fromZone === 'held' ? source.held : source.stowed;
  const item = items[itemIndex];
  if (!item) return reject(roster, 'That item is no longer there.');

  if (fromSoldier === toSoldier && fromZone === toPlacement) {
    return { roster, changed: false };
  }

  // Remove without sanitizing the source stance yet. A same-soldier move must
  // keep preferences for the item while placeOwnedItem re-adds it (for
  // example moving a shield from hand to pack), then the final roster is
  // normalized against the real resulting gear.
  const sourceItems = items.filter((_, index) => index !== itemIndex);
  const sourceNext: MusterSoldier =
    fromZone === 'held'
      ? { ...source, held: sourceItems }
      : { ...source, stowed: sourceItems };
  const intermediate: MusterRoster = {
    soldiers: roster.soldiers.map((entry, index) =>
      index === fromSoldier ? sourceNext : entry,
    ),
  };
  const placed = placeOwnedItem(intermediate, toSoldier, item, toPlacement);
  if (!placed.changed) return reject(roster, placed.error ?? 'That item cannot go there.');
  if (fromSoldier === toSoldier) return placed;

  const sourceAfter = placed.roster.soldiers[fromSoldier]!;
  const normalizedSource = normalizeStanceForGear(sourceAfter);
  return {
    ...placed,
    roster: replaceSoldier(placed.roster, fromSoldier, normalizedSource),
  };
}

export function addArmor(roster: MusterRoster, soldierIndex: number, armor: ArmorId): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  const label = armorName(armor);
  if (soldier.armor.includes(armor)) {
    return reject(roster, `${soldier.name} is already wearing ${label}.`);
  }
  if (stockRemaining(roster, { kind: 'armor', id: armor }) <= 0) {
    return reject(roster, `No ${label} left in your shop.`);
  }
  const cost = ARMOR[armor].cost;
  const coins = coinsLeft(roster);
  if (cost > coins) return reject(roster, notEnoughCoins(cost, coins, label));

  const nextArmor = [...soldier.armor, armor].sort(
    (a, b) => ARMOR_ORDER.indexOf(a) - ARMOR_ORDER.indexOf(b),
  );
  const next: MusterSoldier = { ...soldier, armor: nextArmor };
  return {
    roster: replaceSoldier(roster, soldierIndex, next),
    changed: true,
    placed: 'armor',
  };
}

export function removeArmor(roster: MusterRoster, soldierIndex: number, armor: ArmorId): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier || !soldier.armor.includes(armor)) {
    return reject(roster, 'That armour is no longer worn.');
  }
  const next: MusterSoldier = { ...soldier, armor: soldier.armor.filter((layer) => layer !== armor) };
  return { roster: replaceSoldier(roster, soldierIndex, next), changed: true };
}

/** Add or remove whole bundles of ten arrows (1 coin each) or bullets (free). */
export function changeAmmo(
  roster: MusterRoster,
  soldierIndex: number,
  type: 'arrow' | 'bullet',
  deltaBundles: number,
): RosterEdit {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return reject(roster, 'Unknown soldier.');
  if (!Number.isInteger(deltaBundles) || deltaBundles === 0) {
    return { roster, changed: false };
  }

  const bundleSize = type === 'arrow' ? ARROW_BUNDLE_SIZE : BULLET_BUNDLE_SIZE;
  const field = type === 'arrow' ? 'arrows' : 'bullets';
  const label = type === 'arrow' ? 'arrow bundles' : 'bullet bundles';
  const current = soldier[field];
  const nextValue = current + deltaBundles * bundleSize;
  if (nextValue < 0) return reject(roster, `No ${label} to remove.`);

  if (deltaBundles > 0) {
    const usage = rosterUsage(roster);
    const used = type === 'arrow' ? usage.arrows : usage.bullets;
    const limit = type === 'arrow' ? SHOP_STOCK.arrows : SHOP_STOCK.bullets;
    if (used + deltaBundles * bundleSize > limit) {
      return reject(roster, `No more ${label} left in your shop.`);
    }
    if (type === 'arrow') {
      const cost = deltaBundles * ARROW_BUNDLE_COST;
      const coins = coinsLeft(roster);
      if (cost > coins) {
        const subject =
          deltaBundles === 1 ? 'an arrow bundle' : `${deltaBundles} arrow bundles`;
        return reject(
          roster,
          `Not enough coins: ${subject} cost${deltaBundles === 1 ? 's' : ''} ${coinLabel(cost)}, and you have ${coinLabel(coins)} left.`,
        );
      }
    }
  }

  const next: MusterSoldier = { ...soldier, [field]: nextValue };
  return { roster: replaceSoldier(roster, soldierIndex, next), changed: true };
}

export function renameSoldier(roster: MusterRoster, soldierIndex: number, name: string): MusterRoster {
  const soldier = roster.soldiers[soldierIndex];
  if (!soldier) return roster;
  const nextName = name.slice(0, MAX_NAME_LENGTH);
  if (nextName === soldier.name) return roster;
  return replaceSoldier(roster, soldierIndex, { ...soldier, name: nextName });
}

/** Trimmed, non-empty display name used at deployment. */
export function soldierDisplayName(
  soldier: MusterSoldier,
  index: number,
  player: PlayerId = 0,
): string {
  const trimmed = soldier.name.trim().slice(0, MAX_NAME_LENGTH);
  return trimmed || defaultSoldierName(player, index);
}

/** Trim names and replace blanks with their defaults before deployment. */
export function finalizeRoster(roster: MusterRoster, player: PlayerId = 0): MusterRoster {
  return {
    soldiers: roster.soldiers.map((soldier, index) => ({
      ...soldier,
      name: soldierDisplayName(soldier, index, player),
    })),
  };
}

export function validateRoster(roster: MusterRoster, player: PlayerId = 0): RosterValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const usage = rosterUsage(roster);
  const cost = rosterCost(roster);

  if (roster.soldiers.length !== 4) errors.push('A roster must contain exactly four soldiers.');
  if (cost > MUSTER_BUDGET) {
    errors.push(`The roster costs ${coinLabel(cost)}; the budget is ${coinLabel(MUSTER_BUDGET)}.`);
  }

  for (const id of Object.keys(WEAPONS) as WeaponId[]) {
    if (usage.weapons[id] > SHOP_STOCK.eachWeapon) {
      errors.push(`Too many ${WEAPONS[id].name} items in the roster (limit ${SHOP_STOCK.eachWeapon}).`);
    }
  }
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    const limit = id === 'shield' ? SHOP_STOCK.shield : SHOP_STOCK.bolas;
    if (usage.tools[id] > limit) errors.push(`Too many ${TOOLS[id].name} items in the roster (limit ${limit}).`);
  }
  for (const id of Object.keys(ARMOR) as ArmorId[]) {
    if (usage.armor[id] > SHOP_STOCK.eachArmor) {
      errors.push(`Too many ${ARMOR[id].name} layers in the roster (limit ${SHOP_STOCK.eachArmor}).`);
    }
  }
  if (usage.arrows > SHOP_STOCK.arrows) errors.push(`Too many arrows in the roster (limit ${SHOP_STOCK.arrows}).`);
  if (usage.bullets > SHOP_STOCK.bullets) errors.push(`Too many bullets in the roster (limit ${SHOP_STOCK.bullets}).`);
  if (usage.arrows % ARROW_BUNDLE_SIZE !== 0) errors.push('Arrows must be issued in bundles of 10.');
  if (usage.bullets % BULLET_BUNDLE_SIZE !== 0) errors.push('Bullets must be issued in bundles of 10.');

  const nameCounts = new Map<string, number>();
  roster.soldiers.forEach((soldier, index) => {
    const label = soldierDisplayName(soldier, index, player);
    const carried = soldier.held.length + soldier.stowed.length;
    if (carried > MAX_CARRIED_ITEMS) {
      errors.push(`${label} carries more than ${MAX_CARRIED_ITEMS} items.`);
    }
    if (handsUsedBy(soldier.held) > 2) {
      errors.push(`${label} cannot hold that much at once.`);
    }
    if (new Set(soldier.armor).size !== soldier.armor.length) {
      errors.push(`${label} wears more than one layer of the same armour type.`);
    }
    if (soldier.arrows < 0 || soldier.bullets < 0) {
      errors.push(`${label} has a negative ammunition count.`);
    }
    if (soldier.arrows % ARROW_BUNDLE_SIZE !== 0 || soldier.bullets % BULLET_BUNDLE_SIZE !== 0) {
      errors.push(`${label} has a partial ammunition bundle.`);
    }

    if (soldier.name.trim() === '') {
      const fallback = defaultSoldierName(player, index);
      warnings.push(`Soldier ${index + 1} has no name and will be called ${fallback}.`);
    } else {
      const trimmed = soldier.name.trim();
      nameCounts.set(trimmed, (nameCounts.get(trimmed) ?? 0) + 1);
    }

    if (soldier.held.length === 0) {
      warnings.push(`${label} has empty hands and will fight unarmed.`);
    }
    const carries = [...soldier.held, ...soldier.stowed];
    const hasLongbow = carries.some((item) => item.kind === 'weapon' && item.id === 'longbow');
    const hasSling = carries.some((item) => item.kind === 'weapon' && item.id === 'sling');
    if (hasLongbow && soldier.arrows === 0) {
      warnings.push(`${label} carries a Longbow but no arrows.`);
    }
    if (hasSling && soldier.bullets === 0) {
      warnings.push(`${label} carries a Sling but no bullets.`);
    }
    if (soldier.arrows > 0 && !hasLongbow) {
      warnings.push(`${label} carries arrows but no Longbow.`);
    }
    if (soldier.bullets > 0 && !hasSling) {
      warnings.push(`${label} carries bullets but no Sling.`);
    }
    if (soldier.stance !== undefined) {
      const stanceError = validateMusterStance(soldier.stance, soldier.held, soldier.stowed);
      if (stanceError !== null) {
        errors.push(`${label} has an invalid stance: ${stanceError}.`);
      }
    }
  });

  for (const [name, count] of nameCounts) {
    if (count > 1) warnings.push(`The name "${name}" is used more than once.`);
  }

  const unspent = MUSTER_BUDGET - cost;
  if (unspent > 0) {
    warnings.unshift(`${coinLabel(unspent)} will be lost when the battle begins.`);
  } else if (unspent === 0) {
    // Exact spend: nothing to warn about.
  }

  return { valid: errors.length === 0, errors, warnings };
}

/** Build the committed online roster payload from a fully deployed draft. */
export function toMusterRosterData(roster: MusterRoster): MusterRosterData {
  return {
    soldiers: roster.soldiers.map((soldier, index) => {
      if (soldier.tile === null) {
        throw new Error(`${soldierDisplayName(soldier, index)} has not been deployed to a starting tile.`);
      }
      return {
        name: soldier.name,
        tile: soldier.tile,
        held: soldier.held.map((item) => ({ ...item })),
        stowed: soldier.stowed.map((item) => ({ ...item })),
        armor: [...soldier.armor],
        arrows: soldier.arrows,
        bullets: soldier.bullets,
        ...(soldier.stance !== undefined
          ? { stance: cloneMusterStance(sanitizeMusterStance(soldier.stance, soldier)) }
          : {}),
      };
    }),
  };
}

/** Build the engine's PlayerSetup from a drafted, fully deployed roster. */
export function toPlayerSetup(roster: MusterRoster, player: PlayerId): PlayerSetup {
  const facing = player === 0 ? SOUTH : NORTH;
  const soldiers: SoldierSetup[] = roster.soldiers.map((soldier, index) => {
    const name = soldierDisplayName(soldier, index, player);
    if (soldier.tile === null) {
      throw new Error(`${name} has not been deployed to a starting tile.`);
    }
    return {
      tile: soldier.tile,
      facing,
      name,
      held: soldier.held.map((item) => ({ ...item })),
      stowed: soldier.stowed.map((item) => ({ ...item })),
      armor: [...soldier.armor],
      ...(soldier.arrows > 0 || soldier.bullets > 0
        ? { ammo: { arrow: soldier.arrows, bullet: soldier.bullets } }
        : {}),
      ...(soldier.stance !== undefined
        ? { stance: cloneMusterStance(sanitizeMusterStance(soldier.stance, soldier)) }
        : {}),
    };
  });
  return { soldiers };
}
