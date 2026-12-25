import { describe, expect, it } from 'vitest';
import {
  ARMOR,
  NORTH,
  SHOP_STOCK,
  SOUTH,
  START_TILES,
  TOOLS,
  WEAPONS,
  type ArmorId,
  type ToolId,
  type WeaponId,
} from '@arena/engine';
import {
  DEFAULT_P1_PRESET,
  DEFAULT_P2_PRESET,
  PRESETS,
  PRESET_IDS,
  getPreset,
  makePresetSetup,
  makeSetups,
  aiPresetForSeed,
  presetCost,
  presetStockUsage,
  randomAiPreset,
  type Preset,
} from '../src/match/presets';

function items(preset: Preset) {
  return preset.soldiers.flatMap((soldier) => [...soldier.held, ...soldier.stowed]);
}

describe('army presets', () => {
  it('ships four legal preset armies within the default matchup ids', () => {
    expect(PRESET_IDS).toEqual(['men-at-arms', 'archers', 'duelists', 'levy']);
    expect(getPreset(DEFAULT_P1_PRESET).name).toBe('Men-at-Arms');
    expect(getPreset(DEFAULT_P2_PRESET).name).toBe('Archers');
    expect(() => getPreset('nope' as never)).toThrow(/Unknown preset/);
    expect(PRESETS).toHaveLength(4);
  });

  it('keeps every preset within the 50 coin budget', () => {
    const costs: Record<string, number> = {
      'men-at-arms': 38,
      archers: 50,
      duelists: 46,
      levy: 33,
    };
    for (const preset of PRESETS) {
      expect(presetCost(preset)).toBe(costs[preset.id]);
      expect(presetCost(preset)).toBeLessThanOrEqual(50);
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.description.length).toBeGreaterThan(0);
    }
  });

  it('keeps every preset within shop stock, hand limits and armour rules', () => {
    for (const preset of PRESETS) {
      expect(preset.soldiers).toHaveLength(4);
      const usage = presetStockUsage(preset);

      for (const soldier of preset.soldiers) {
        expect(soldier.held.length).toBeLessThanOrEqual(2);
        expect(soldier.held.length + soldier.stowed.length).toBeLessThanOrEqual(3);
        expect(new Set(soldier.armor).size).toBe(soldier.armor.length);
        expect(soldier.ammo?.arrow ?? 0).toBeGreaterThanOrEqual(0);
        expect((soldier.ammo?.arrow ?? 0) % SHOP_STOCK.arrowsPerBundle).toBe(0);
        expect((soldier.ammo?.bullet ?? 0) % 10).toBe(0);
      }

      for (const id of Object.keys(WEAPONS) as WeaponId[]) {
        expect(usage.weapons[id]).toBeLessThanOrEqual(SHOP_STOCK.eachWeapon);
        expect(usage.weapons[id]).toBe(
          items(preset).filter((item) => item.kind === 'weapon' && item.id === id).length,
        );
      }
      for (const id of Object.keys(TOOLS) as ToolId[]) {
        const limit = id === 'shield' ? SHOP_STOCK.shield : SHOP_STOCK.bolas;
        expect(usage.tools[id]).toBeLessThanOrEqual(limit);
        expect(usage.tools[id]).toBe(
          items(preset).filter((item) => item.kind === 'tool' && item.id === id).length,
        );
      }
      for (const id of Object.keys(ARMOR) as ArmorId[]) {
        expect(usage.armor[id]).toBeLessThanOrEqual(SHOP_STOCK.eachArmor);
      }
      expect(usage.arrows).toBeLessThanOrEqual(SHOP_STOCK.arrows);
      expect(usage.bullets).toBeLessThanOrEqual(SHOP_STOCK.bullets);
    }
  });

  it('picks a random AI preset, clamping odd rolls safely', () => {
    expect(randomAiPreset(() => 0)).toBe(PRESET_IDS[0]);
    expect(randomAiPreset(() => 0.3)).toBe(PRESET_IDS[1]);
    expect(randomAiPreset(() => 0.6)).toBe(PRESET_IDS[2]);
    expect(randomAiPreset(() => 0.999999)).toBe(PRESET_IDS[3]);
    expect(randomAiPreset(() => 1)).toBe(PRESET_IDS[3]);
    expect(randomAiPreset(() => -2)).toBe(PRESET_IDS[0]);
    expect(randomAiPreset(() => Number.NaN)).toBe(PRESET_IDS[0]);
    for (let i = 0; i < 30; i += 1) expect(PRESET_IDS).toContain(randomAiPreset());
  });

  it('derives the AI preset independently and repeatably from the battle seed', () => {
    for (const seed of [0, 1, 7, 42, 123, 0xffff_ffff]) {
      expect(aiPresetForSeed(seed)).toBe(aiPresetForSeed(seed));
      expect(PRESET_IDS).toContain(aiPresetForSeed(seed));
    }
    // Adjacent seeds should not all collapse onto the same preset.
    const presets = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => aiPresetForSeed(seed)));
    expect(presets.size).toBeGreaterThan(1);
  });

  it('builds per-player setups on the correct deployment tiles and facings', () => {
    const p1 = makePresetSetup('archers', 0);
    const p2 = makePresetSetup('archers', 1);
    expect(p1.soldiers.map((s) => s.tile)).toEqual(START_TILES[0]);
    expect(p2.soldiers.map((s) => s.tile)).toEqual(START_TILES[1]);
    expect(p1.soldiers.every((s) => s.facing === SOUTH)).toBe(true);
    expect(p2.soldiers.every((s) => s.facing === NORTH)).toBe(true);
    expect(p1.soldiers[0]?.ammo).toEqual({ arrow: 10 });
    expect(p2.soldiers[2]?.ammo).toBeUndefined();

    const [setup0, setup1] = makeSetups('levy', 'duelists');
    expect(setup0.soldiers[0]?.held).toEqual(makePresetSetup('levy', 0).soldiers[0]?.held);
    expect(setup1.soldiers[0]?.tile).toBe(START_TILES[1]?.[0]);
  });
});
