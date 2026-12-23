import type { ActivationPrompt, GameState, TileId } from '@arena/engine';

/**
 * Tiles of the soldiers an activation prompt allows choosing. Only living
 * soldiers that have not yet acted this round are selectable; anything stale
 * in the prompt options is skipped.
 */
export function activationTargetsFor(
  state: GameState,
  prompt: ActivationPrompt,
): TileId[] {
  const tiles: TileId[] = [];
  for (const soldierId of prompt.options) {
    const soldier = state.soldiers.find((candidate) => candidate.id === soldierId);
    if (!soldier || !soldier.alive || soldier.actedThisRound) continue;
    tiles.push(soldier.tile);
  }
  return tiles;
}
