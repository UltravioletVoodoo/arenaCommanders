import { describe, expect, it } from 'vitest';
import {
  SOUTH,
  attackOptionsForAction,
  createGame,
  type AttackOption,
  type AttackPrompt,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  attackOptionForTarget,
  attackTargetsFor,
  legalAttackPrompt,
} from '../src/match/attackTargets';

function option(id: string, targets: string[]): AttackOption {
  return {
    id,
    label: id,
    weaponUid: 'w1',
    profile: {} as AttackOption['profile'],
    targets,
    blockerVariants: [],
  };
}

function fixture() {
  const state = createGame(makeSetups('men-at-arms', 'archers'), 7);
  const first = state.soldiers.find((soldier) => soldier.owner === 1)!;
  const second = state.soldiers.filter((soldier) => soldier.owner === 1)[1]!;
  first.tile = 12;
  second.tile = 13;
  const prompt: AttackPrompt = {
    kind: 'attack',
    chooser: 0,
    soldierId: state.soldiers[0]!.id,
    options: [
      option('pair-a-b', [first.id, second.id]),
      option('same-a', [first.id, first.id]),
      option('single-a', [first.id]),
      option('single-b', [second.id]),
    ],
  };
  return { state, prompt, first, second };
}

describe('attack target helpers', () => {
  it('groups options by target soldier in first-mentioned order with their tiles', () => {
    const { state, prompt, first, second } = fixture();
    const targets = attackTargetsFor(state, prompt);
    expect(targets.map((target) => target.soldierId)).toEqual([first.id, second.id]);
    expect(targets.map((target) => target.tile)).toEqual([12, 13]);
    expect(targets[0]!.options.map((entry) => entry.id)).toEqual([
      'pair-a-b',
      'same-a',
      'single-a',
    ]);
    expect(targets[1]!.options.map((entry) => entry.id)).toEqual(['pair-a-b', 'single-b']);
  });

  it('prefers a same-target or single-target option when right-clicking a target', () => {
    const { prompt, first, second } = fixture();
    expect(attackOptionForTarget(prompt, first.id)?.id).toBe('same-a');
    expect(attackOptionForTarget(prompt, second.id)?.id).toBe('single-b');
    expect(attackOptionForTarget(prompt, 'missing')).toBeUndefined();

    // Without an option aimed solely at the clicked soldier, use one naming them first.
    expect(
      attackOptionForTarget({ ...prompt, options: [option('pair-b-a', [second.id, first.id])] }, first.id)
        ?.id,
    ).toBe('pair-b-a');
  });

  it('re-checks pending attack options against the live board range', () => {
    const state = createGame(makeSetups('levy', 'levy'), 3);
    const attacker = state.soldiers[0]!;
    const inRange = state.soldiers[4]!;
    const outOfRange = state.soldiers[5]!;
    attacker.tile = 5;
    attacker.facing = SOUTH;
    inRange.tile = 7;
    outOfRange.tile = 14;

    const legal = attackOptionsForAction(state, attacker);
    expect(legal.length).toBeGreaterThan(0);
    const pending: AttackPrompt = {
      kind: 'attack',
      chooser: 0,
      soldierId: attacker.id,
      options: [...legal, option('out-of-range', [outOfRange.id])],
    };

    const filtered = legalAttackPrompt(state, pending);
    expect(filtered?.options.map((entry) => entry.id)).toEqual(
      legal.map((entry) => entry.id),
    );
    const targets = attackTargetsFor(state, filtered!);
    expect(targets.map((target) => target.soldierId)).toEqual([inRange.id]);
    expect(targets.some((target) => target.soldierId === outOfRange.id)).toBe(false);

    expect(legalAttackPrompt(state, { ...pending, soldierId: 'missing' })).toBeNull();
    expect(legalAttackPrompt(state, { ...pending, options: [option('illegal', [inRange.id])] })).toBeNull();
  });
});
