import {
  ARMOR,
  DEFAULT_SOLDIER_NAMES,
  NORTH,
  SHOP_STOCK,
  SOUTH,
  START_TILES,
  TOOLS,
  WEAPONS,
  hashSeed,
  type ArmorId,
  type Direction,
  type PlayerId,
  type PlayerSetup,
  type SetupItem,
  type SoldierSetup,
  type ToolId,
  type WeaponId,
} from '@arena/engine';

export type PresetId = 'men-at-arms' | 'archers' | 'duelists' | 'levy';

export const PRESET_IDS: readonly PresetId[] = ['men-at-arms', 'archers', 'duelists', 'levy'];

export interface PresetSoldier {
  readonly held: readonly SetupItem[];
  readonly stowed: readonly SetupItem[];
  readonly armor: readonly ArmorId[];
  readonly ammo?: { readonly arrow?: number; readonly bullet?: number };
}

export interface Preset {
  readonly id: PresetId;
  readonly name: string;
  readonly description: string;
  readonly soldiers: readonly [PresetSoldier, PresetSoldier, PresetSoldier, PresetSoldier];
}

const weapon = (id: WeaponId): SetupItem => ({ kind: 'weapon', id });
const tool = (id: ToolId): SetupItem => ({ kind: 'tool', id });
const none: readonly SetupItem[] = [];
const noArmor: readonly ArmorId[] = [];

export const PRESETS: readonly Preset[] = [
  {
    id: 'men-at-arms',
    name: 'Men-at-Arms',
    description: 'Shield wall with a warhammer, spear and longsword; armoured where it counts.',
    soldiers: [
      {
        held: [weapon('longsword'), tool('shield')],
        stowed: [weapon('dagger')],
        armor: noArmor,
      },
      {
        held: [weapon('warhammer')],
        stowed: none,
        armor: ['gambeson'],
      },
      {
        held: [weapon('spear')],
        stowed: [tool('shield')],
        armor: noArmor,
      },
      {
        held: [weapon('axe'), tool('shield')],
        stowed: none,
        armor: ['chainmail'],
      },
    ],
  },
  {
    id: 'archers',
    name: 'Archers',
    description: 'Two longbows with arrows, a spear guard and a slinger behind a shield.',
    soldiers: [
      {
        held: [weapon('longbow')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
        ammo: { arrow: 10 },
      },
      {
        held: [weapon('longbow')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
        ammo: { arrow: 10 },
      },
      {
        held: [weapon('spear')],
        stowed: [tool('shield')],
        armor: ['chainmail'],
      },
      {
        held: [weapon('sling'), tool('shield')],
        stowed: none,
        armor: ['chainmail'],
        ammo: { bullet: 10 },
      },
    ],
  },
  {
    id: 'duelists',
    name: 'Duelists',
    description: 'Two katana duellists with backup daggers, plus a pair of shielded knife fighters.',
    soldiers: [
      {
        held: [weapon('katana')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
      },
      {
        held: [weapon('katana')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
      },
      {
        held: [weapon('dagger'), tool('shield')],
        stowed: [weapon('dagger')],
        armor: ['chainmail'],
      },
      {
        held: [weapon('axe'), tool('shield')],
        stowed: none,
        armor: ['chainmail'],
      },
    ],
  },
  {
    id: 'levy',
    name: 'Levy',
    description: 'Cheap spears and shields with a slinger; light on coin, heavy on bodies.',
    soldiers: [
      {
        held: [weapon('spear')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
      },
      {
        held: [weapon('spear')],
        stowed: [weapon('dagger')],
        armor: ['gambeson'],
      },
      {
        held: [weapon('sling'), tool('shield')],
        stowed: [weapon('dagger')],
        armor: noArmor,
        ammo: { bullet: 10 },
      },
      {
        held: [weapon('axe'), tool('shield')],
        stowed: [weapon('dagger')],
        armor: ['chainmail'],
      },
    ],
  },
];

export const DEFAULT_P1_PRESET: PresetId = 'men-at-arms';
export const DEFAULT_P2_PRESET: PresetId = 'archers';

/** Pick one of the built-in armies at random for the AI. */
export function randomAiPreset(random: () => number = Math.random): PresetId {
  const roll = random();
  const safe = Number.isFinite(roll) ? Math.min(Math.max(roll, 0), 1 - Number.EPSILON) : 0;
  return PRESET_IDS[Math.floor(safe * PRESET_IDS.length)]!;
}

/**
 * The AI army is an independent pseudorandom choice derived from the battle
 * seed: a fixed seed always faces the same preset, a random seed varies it.
 * It never depends on the human's draft.
 */
export function aiPresetForSeed(seed: number): PresetId {
  const roll = hashSeed((seed ^ 0x6d2b79f5) >>> 0) / 0x1_0000_0000;
  return randomAiPreset(() => roll);
}

export function getPreset(id: PresetId): Preset {
  const found = PRESETS.find((preset) => preset.id === id);
  if (!found) {
    throw new Error(`Unknown preset ${String(id)}`);
  }
  return found;
}

export function makePresetSetup(id: PresetId, player: PlayerId): PlayerSetup {
  const preset = getPreset(id);
  const tiles = START_TILES[player]!;
  const facing: Direction = player === 0 ? SOUTH : NORTH;
  const soldiers: SoldierSetup[] = preset.soldiers.map((soldier, index) => ({
    tile: tiles[index]!,
    facing,
    name: DEFAULT_SOLDIER_NAMES[index] ?? `Soldier ${index + 1}`,
    held: soldier.held,
    stowed: soldier.stowed,
    armor: soldier.armor,
    ...(soldier.ammo !== undefined ? { ammo: soldier.ammo } : {}),
  }));
  return { soldiers };
}

export function makeSetups(
  p1Preset: PresetId,
  p2Preset: PresetId,
): [PlayerSetup, PlayerSetup] {
  return [makePresetSetup(p1Preset, 0), makePresetSetup(p2Preset, 1)];
}

export interface PresetStockUsage {
  readonly weapons: Readonly<Record<WeaponId, number>>;
  readonly tools: Readonly<Record<ToolId, number>>;
  readonly armor: Readonly<Record<ArmorId, number>>;
  readonly arrows: number;
  readonly bullets: number;
}

/** Total shop cost of one preset (arrows in bundles of 10 at 1 coin each). */
export function presetCost(preset: Preset): number {
  let cost = 0;
  for (const soldier of preset.soldiers) {
    for (const item of [...soldier.held, ...soldier.stowed]) {
      cost += item.kind === 'weapon' ? WEAPONS[item.id].cost : TOOLS[item.id].cost;
    }
    for (const armor of soldier.armor) {
      cost += ARMOR[armor].cost;
    }
    cost += ((soldier.ammo?.arrow ?? 0) / SHOP_STOCK.arrowsPerBundle) * SHOP_STOCK.arrowBundleCost;
  }
  return cost;
}

/** Shop stock consumed by one preset (one general's purchases). */
export function presetStockUsage(preset: Preset): PresetStockUsage {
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

  for (const soldier of preset.soldiers) {
    for (const item of [...soldier.held, ...soldier.stowed]) {
      if (item.kind === 'weapon') weapons[item.id] += 1;
      else tools[item.id] += 1;
    }
    for (const layer of soldier.armor) armor[layer] += 1;
    arrows += soldier.ammo?.arrow ?? 0;
    bullets += soldier.ammo?.bullet ?? 0;
  }

  return { weapons, tools, armor, arrows, bullets };
}
