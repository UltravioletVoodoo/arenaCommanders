import { describe, expect, it } from 'vitest';
import {
  createGame,
  makeWeapon,
  profilesForMode,
  type AttackModeKind,
  type AttackRollTask,
  type DefensePrompt,
  type GameState,
} from '@arena/engine';
import {
  attackIndicatorKind,
  pendingDefenseAttack,
} from '../src/match/attackIndicator';
import { makeSetups } from '../src/match/presets';

function fixture() {
  const state = createGame(makeSetups('men-at-arms', 'archers'), 9);
  const attacker = state.soldiers.find((soldier) => soldier.owner === 0)!;
  const defender = state.soldiers.find((soldier) => soldier.owner === 1)!;
  attacker.tile = 11;
  defender.tile = 13;
  const prompt: DefensePrompt = {
    kind: 'defense',
    chooser: defender.owner,
    defenderId: defender.id,
    attackerId: attacker.id,
    options: [],
  };
  return { state, attacker, defender, prompt };
}

function pushAttackRoll(
  state: GameState,
  attackerId: string,
  defenderId: string,
  mode: AttackModeKind,
): void {
  const weapon =
    mode === 'ranged' || mode === 'improvised'
      ? makeWeapon('w1', 'longbow')
      : makeWeapon('w1', mode === 'thrown' ? 'dagger' : 'longsword');
  const profile = profilesForMode(weapon, mode)[0]!;
  const task: AttackRollTask = {
    kind: 'attackRoll',
    attackerId,
    intendedTargetId: defenderId,
    profile,
    blockers: [],
    isFlurryAttack: false,
    stage: 'defense',
    actualTargetId: defenderId,
    defense: 'none',
    thrownItem: null,
    landingTile: null,
  };
  state.stack.push(task);
}

describe('pending defense attack indicator', () => {
  it('classifies ranged and thrown attacks as ranged, melee and bashes as melee', () => {
    expect(attackIndicatorKind('ranged')).toBe('ranged');
    expect(attackIndicatorKind('thrown')).toBe('ranged');
    expect(attackIndicatorKind('melee')).toBe('melee');
    expect(attackIndicatorKind('improvised')).toBe('melee');
  });

  it('reads the pending attack and soldier tiles from the engine state', () => {
    for (const [mode, expected] of [
      ['melee', 'melee'],
      ['improvised', 'melee'],
      ['ranged', 'ranged'],
      ['thrown', 'ranged'],
    ] as const) {
      const { state, attacker, defender, prompt } = fixture();
      pushAttackRoll(state, attacker.id, defender.id, mode);
      const pending = pendingDefenseAttack(state, prompt);
      expect(pending).toEqual({
        attackerId: attacker.id,
        defenderId: defender.id,
        attackerTile: 11,
        defenderTile: 13,
        kind: expected,
        mode,
      });
    }
  });

  it('returns null when the attack task or a soldier is missing', () => {
    const { state, attacker, defender, prompt } = fixture();
    expect(pendingDefenseAttack(state, prompt)).toBeNull();
    expect(
      pendingDefenseAttack(state, { ...prompt, attackerId: 'missing' }),
    ).toBeNull();
    expect(
      pendingDefenseAttack(state, { ...prompt, defenderId: 'missing' }),
    ).toBeNull();

    pushAttackRoll(state, attacker.id, defender.id, 'melee');
    expect(
      pendingDefenseAttack(state, { ...prompt, defenderId: 'other' }),
    ).toBeNull();
  });
});
