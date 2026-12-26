import type { GameState, GiveOption, GivePrompt, TileId } from '@arena/engine';

export interface GiveTarget {
  readonly soldierId: string;
  readonly tile: TileId;
  /** Every legal give option aimed at this ally, in engine order. */
  readonly options: readonly GiveOption[];
}

/** Group a Give order's legal options by the adjacent allied receiver. */
export function giveTargetsFor(state: GameState, prompt: GivePrompt): GiveTarget[] {
  const bySoldier = new Map<string, { tile: TileId; options: GiveOption[] }>();
  for (const option of prompt.options) {
    let entry = bySoldier.get(option.targetId);
    if (!entry) {
      const soldier = state.soldiers.find((candidate) => candidate.id === option.targetId);
      if (!soldier) continue;
      entry = { tile: soldier.tile, options: [] };
      bySoldier.set(option.targetId, entry);
    }
    entry.options.push(option);
  }
  return [...bySoldier].map(([soldierId, entry]) => ({
    soldierId,
    tile: entry.tile,
    options: entry.options,
  }));
}
