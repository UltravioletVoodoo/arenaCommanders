import type {
  AttackModeKind,
  AttackPrompt,
  AttackRollTask,
  DefensePrompt,
  GameState,
  TileId,
} from '@arena/engine';
import {
  attackOptionForTarget,
  attackTargetsFor,
  legalAttackPrompt,
} from './attackTargets';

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

/**
 * Preview the attack that hovering `tile` would choose during an Attack
 * prompt. Only highlighted targets preview, and the preferred option for that
 * target decides whether the arrow reads as melee or ranged.
 */
export function hoverAttackIndicator(
  state: GameState,
  prompt: AttackPrompt,
  tile: TileId,
): PendingAttackIndicator | null {
  const legal = legalAttackPrompt(state, prompt);
  if (!legal) return null;
  const target = attackTargetsFor(state, legal).find(
    (candidate) => candidate.tile === tile,
  );
  if (!target) return null;
  const option = attackOptionForTarget(legal, target.soldierId);
  if (!option) return null;
  const attacker = state.soldiers.find((soldier) => soldier.id === legal.soldierId);
  const defender = state.soldiers.find((soldier) => soldier.id === target.soldierId);
  if (!attacker || !defender) return null;
  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    attackerTile: attacker.tile,
    defenderTile: defender.tile,
    kind: attackIndicatorKind(option.profile.mode),
    mode: option.profile.mode,
  };
}
