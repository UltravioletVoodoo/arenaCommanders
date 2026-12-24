import type {
  AttackModeKind,
  AttackPrompt,
  GameState,
  TileId,
} from '@arena/engine';
import {
  attackOptionForTarget,
  attackTargetsFor,
  legalAttackPrompt,
} from './attackTargets';

/** Coarse attack class shown on the board while previewing an attack. */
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
