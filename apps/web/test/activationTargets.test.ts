import { describe, expect, it } from 'vitest';
import { createGame, type ActivationPrompt } from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import { activationTargetsFor } from '../src/match/activationTargets';

describe('activation target helpers', () => {
  function fixture() {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 7);
    const [first, second, third] = state.soldiers;
    first!.tile = 11;
    second!.tile = 12;
    third!.tile = 13;
    const prompt: ActivationPrompt = {
      kind: 'activation',
      chooser: 0,
      options: [first!.id, second!.id, third!.id],
    };
    return { state, prompt, first: first!, second: second!, third: third! };
  }

  it('maps selectable soldiers to their tiles in prompt order', () => {
    const { state, prompt, first, second, third } = fixture();
    expect(activationTargetsFor(state, prompt)).toEqual([11, 12, 13]);
    expect(activationTargetsFor(state, { ...prompt, options: [third.id, first.id] })).toEqual([
      13, 11,
    ]);
  });

  it('skips soldiers that have acted, are dead, or are unknown', () => {
    const { state, prompt, first, second, third } = fixture();
    first.actedThisRound = true;
    second.alive = false;
    const tiles = activationTargetsFor(state, {
      ...prompt,
      options: [first.id, second.id, 'missing', third.id],
    });
    expect(tiles).toEqual([13]);
  });
});
