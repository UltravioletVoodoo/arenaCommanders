import type { LootOption, LootPrompt, TileId } from '@arena/engine';

export interface LootTarget {
  readonly tile: TileId;
  readonly options: readonly LootOption[];
}

/** Group a Loot order's legal options by the adjacent tile they come from. */
export function lootTargetsFor(prompt: LootPrompt): LootTarget[] {
  const byTile = new Map<TileId, LootOption[]>();
  for (const option of prompt.options) {
    let options = byTile.get(option.targetTile);
    if (!options) {
      options = [];
      byTile.set(option.targetTile, options);
    }
    options.push(option);
  }
  return [...byTile].map(([tile, options]) => ({ tile, options }));
}
