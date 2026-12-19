/**
 * Counter-based deterministic RNG.
 *
 * There is no mutable generator: a roll is a pure function of the seed and a
 * cursor that lives in the game state. Two peers holding the same state
 * therefore derive the same dice, and a replay reproduces every roll exactly.
 */
export interface RngState {
  readonly seed: number;
  readonly cursor: number;
}

export interface Rolled {
  readonly value: number;
  readonly state: RngState;
}

function mix(value: number): number {
  let h = value >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** Derive the next round's seed from the current one (D8). */
export function hashSeed(seed: number): number {
  return mix(seed >>> 0);
}

export function roll(state: RngState, sides: number): Rolled {
  if (!Number.isInteger(sides) || sides < 1) {
    throw new RangeError(`Dice must have a positive integer side count, got ${sides}`);
  }
  const mixed = mix((state.seed + Math.imul(state.cursor + 1, 0x9e3779b1)) >>> 0);
  return {
    value: (mixed % sides) + 1,
    state: { seed: state.seed, cursor: state.cursor + 1 },
  };
}

export function rollD20(state: RngState): Rolled {
  return roll(state, 20);
}

export function rollD4(state: RngState): Rolled {
  return roll(state, 4);
}
