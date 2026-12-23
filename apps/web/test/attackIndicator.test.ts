import { describe, expect, it } from 'vitest';
import {
  SOUTH,
  attackOptionsForAction,
  createGame,
  makeWeapon,
  profilesForMode,
  type AttackModeKind,
  type AttackPrompt,
  type AttackRollTask,
  type DefensePrompt,
  type GameState,
  type TileId,
} from '@arena/engine';
import {
  attackIndicatorKind,
  hoverAttackIndicator,
  pendingDefenseAttack,
} from '../src/match/attackIndicator';
import { makeSetups, type PresetId } from '../src/match/presets';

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

function attackPromptFixture(
  p1Preset: PresetId,
  p2Preset: PresetId,
  attackerTile: TileId,
  targetTile: TileId,
) {
  const state = createGame(makeSetups(p1Preset, p2Preset), 11);
  const attacker = state.soldiers.find((soldier) => soldier.owner === 0)!;
  const defender = state.soldiers.find((soldier) => soldier.owner === 1)!;
  attacker.tile = attackerTile;
  attacker.facing = SOUTH;
  defender.tile = targetTile;
  const options = attackOptionsForAction(state, attacker);
  const prompt: AttackPrompt = {
    kind: 'attack',
    chooser: 0,
    soldierId: attacker.id,
    options,
  };
  return { state, attacker, defender, prompt };
}

describe('hover attack indicator during target choice', () => {
  it('previews a melee attack when hovering a highlighted adjacent enemy', () => {
    const { state, attacker, defender, prompt } = attackPromptFixture(
      'men-at-arms',
      'archers',
      5,
      6,
    );
    expect(prompt.options.length).toBeGreaterThan(0);

    const preview = hoverAttackIndicator(state, prompt, 6);
    expect(preview).toEqual({
      attackerId: attacker.id,
      defenderId: defender.id,
      attackerTile: 5,
      defenderTile: 6,
      kind: 'melee',
      mode: 'melee',
    });
  });

  it('previews a ranged attack when only a shot can reach the enemy', () => {
    const { state, attacker, defender, prompt } = attackPromptFixture(
      'archers',
      'levy',
      5,
      7,
    );
    expect(prompt.options.length).toBeGreaterThan(0);

    const preview = hoverAttackIndicator(state, prompt, 7);
    expect(preview).toEqual({
      attackerId: attacker.id,
      defenderId: defender.id,
      attackerTile: 5,
      defenderTile: 7,
      kind: 'ranged',
      mode: 'ranged',
    });
  });

  it('prefers melee when a weapon can both stab and be thrown at the target', () => {
    const { state, prompt } = attackPromptFixture('levy', 'levy', 5, 7);
    expect(prompt.options.some((option) => option.profile.mode === 'melee')).toBe(true);
    expect(prompt.options.some((option) => option.profile.mode === 'thrown')).toBe(true);

    const preview = hoverAttackIndicator(state, prompt, 7);
    expect(preview?.kind).toBe('melee');
    expect(preview?.mode).toBe('melee');
  });

  it('returns null for tiles that are not legal attack targets', () => {
    const { state, prompt } = attackPromptFixture(
      'men-at-arms',
      'archers',
      5,
      6,
    );
    // The attacker's own tile, an empty tile, and an out-of-range enemy.
    expect(hoverAttackIndicator(state, prompt, 5)).toBeNull();
    expect(hoverAttackIndicator(state, prompt, 20)).toBeNull();
    expect(
      hoverAttackIndicator(
        state,
        { ...prompt, options: prompt.options.filter(() => false) },
        6,
      ),
    ).toBeNull();
  });
});
