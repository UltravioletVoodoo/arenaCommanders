import type { GameState, GrappleOption, GrapplePrompt, TileId } from '@arena/engine';

export interface GrappleTarget {
  readonly soldierId: string;
  readonly tile: TileId;
  /** Every legal grapple option against this soldier, in engine order. */
  readonly options: readonly GrappleOption[];
}

/** Group a Grapple order's legal options by the enemy soldier they target. */
export function grappleTargetsFor(
  state: GameState,
  prompt: GrapplePrompt,
): GrappleTarget[] {
  const bySoldier = new Map<string, { tile: TileId; options: GrappleOption[] }>();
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

/** Find the highlighted grapple target on `tile`, if any. */
export function grappleTargetAt(
  state: GameState,
  prompt: GrapplePrompt,
  tile: TileId,
): GrappleTarget | undefined {
  return grappleTargetsFor(state, prompt).find((target) => target.tile === tile);
}
