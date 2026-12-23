import type {
  AttackModeKind,
  AttackRollTask,
  DefensePrompt,
  GameState,
  TileId,
} from '@arena/engine';

/** Coarse attack class shown on the board during a defense prompt. */
export type AttackIndicatorKind = 'melee' | 'ranged';

export interface PendingAttackIndicator {
  readonly attackerId: string;
  readonly defenderId: string;
  readonly attackerTile: TileId;
  readonly defenderTile: TileId;
  readonly kind: AttackIndicatorKind;
  readonly mode: AttackModeKind;
}

/** Ranged and thrown attacks use a distance indicator; melee and bashes do not. */
export function attackIndicatorKind(mode: AttackModeKind): AttackIndicatorKind {
  return mode === 'ranged' || mode === 'thrown' ? 'ranged' : 'melee';
}

/**
 * Resolve the attacker, victim and attack class while a Defense prompt waits.
 * The top of the engine stack holds the pending attack roll, whose profile
 * tells melee apart from ranged. Returns null when the view is stale.
 */
export function pendingDefenseAttack(
  state: GameState,
  prompt: DefensePrompt,
): PendingAttackIndicator | null {
  const attacker = state.soldiers.find((soldier) => soldier.id === prompt.attackerId);
  const defender = state.soldiers.find((soldier) => soldier.id === prompt.defenderId);
  if (!attacker || !defender) return null;
  const task = [...state.stack]
    .reverse()
    .find(
      (entry): entry is AttackRollTask =>
        entry.kind === 'attackRoll' &&
        entry.attackerId === prompt.attackerId &&
        entry.actualTargetId === prompt.defenderId,
    );
  if (!task) return null;
  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    attackerTile: attacker.tile,
    defenderTile: defender.tile,
    kind: attackIndicatorKind(task.profile.mode),
    mode: task.profile.mode,
  };
}
