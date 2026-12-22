import {
  attackOptionsForAction,
  type AttackOption,
  type AttackPrompt,
  type GameState,
  type TileId,
} from '@arena/engine';

export interface AttackTarget {
  readonly soldierId: string;
  readonly tile: TileId;
  /** Every attack option that can hit this soldier, in engine order. */
  readonly options: readonly AttackOption[];
}

/**
 * Re-check the prompt's options against the current board state so only
 * attacks that are still legal (range, visibility, ammunition) can be chosen.
 * Returns null when no legal prompt options remain.
 */
export function legalAttackPrompt(
  state: GameState,
  prompt: AttackPrompt,
): AttackPrompt | null {
  const attacker = state.soldiers.find((soldier) => soldier.id === prompt.soldierId);
  if (!attacker) return null;
  const pendingIds = new Set(prompt.options.map((option) => option.id));
  const options = attackOptionsForAction(state, attacker).filter((option) =>
    pendingIds.has(option.id),
  );
  return options.length > 0 ? { ...prompt, options } : null;
}

/**
 * Group an Attack order's legal options by the enemy soldiers they target.
 * Targets keep the order in which the engine first mentions them.
 */
export function attackTargetsFor(
  state: GameState,
  prompt: AttackPrompt,
): AttackTarget[] {
  const bySoldier = new Map<string, { tile: TileId; options: AttackOption[] }>();
  for (const option of prompt.options) {
    const added = new Set<string>();
    for (const soldierId of option.targets) {
      if (added.has(soldierId)) continue;
      added.add(soldierId);
      let entry = bySoldier.get(soldierId);
      if (!entry) {
        const soldier = state.soldiers.find((candidate) => candidate.id === soldierId);
        if (!soldier) continue;
        entry = { tile: soldier.tile, options: [] };
        bySoldier.set(soldierId, entry);
      }
      entry.options.push(option);
    }
  }
  return [...bySoldier].map(([soldierId, entry]) => ({
    soldierId,
    tile: entry.tile,
    options: entry.options,
  }));
}

/**
 * Pick the attack option a right-click on `soldierId` declares. Prefer an
 * option aimed solely at that soldier (including a same-target Flurry), then
 * one that names them first, then any legal option that includes them.
 */
export function attackOptionForTarget(
  prompt: AttackPrompt,
  soldierId: string,
): AttackOption | undefined {
  const matching = prompt.options.filter((option) => option.targets.includes(soldierId));
  return (
    matching.find((option) => option.targets.every((target) => target === soldierId)) ??
    matching.find((option) => option.targets[0] === soldierId) ??
    matching[0]
  );
}
