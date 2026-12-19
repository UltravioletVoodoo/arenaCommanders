import { describe, expect, it } from 'vitest';
import { roll, rollD20, rollD4, type RngState } from '../src/rng';

describe('deterministic rng', () => {
  it('is a pure function of seed and cursor', () => {
    const state: RngState = { seed: 12345, cursor: 0 };
    const first = rollD20(state);
    const again = rollD20(state);
    expect(first).toEqual(again);

    const second = rollD20(first.state);
    expect(second.value).not.toBe(first.value);
    expect(first.state.cursor).toBe(1);
    expect(second.state.cursor).toBe(2);
  });

  it('stays within range', () => {
    let state: RngState = { seed: 7, cursor: 0 };
    for (let i = 0; i < 2000; i += 1) {
      const d20 = rollD20(state);
      expect(d20.value).toBeGreaterThanOrEqual(1);
      expect(d20.value).toBeLessThanOrEqual(20);
      const d4 = rollD4(state);
      expect(d4.value).toBeGreaterThanOrEqual(1);
      expect(d4.value).toBeLessThanOrEqual(4);
      state = d4.state;
    }
  });

  it('produces a roughly uniform d20', () => {
    const counts = new Array<number>(21).fill(0);
    let state: RngState = { seed: 0xdeadbeef, cursor: 0 };
    for (let i = 0; i < 20000; i += 1) {
      const r = rollD20(state);
      counts[r.value]! += 1;
      state = r.state;
    }
    for (let face = 1; face <= 20; face += 1) {
      expect(counts[face]!).toBeGreaterThan(800);
      expect(counts[face]!).toBeLessThan(1200);
    }
  });

  it('gives different sequences for different seeds', () => {
    const a = Array.from({ length: 10 }, (_, i) => roll({ seed: 1, cursor: i }, 20).value);
    const b = Array.from({ length: 10 }, (_, i) => roll({ seed: 2, cursor: i }, 20).value);
    expect(a).not.toEqual(b);
  });

  it('rejects silly dice', () => {
    expect(() => roll({ seed: 1, cursor: 0 }, 0)).toThrow();
    expect(() => roll({ seed: 1, cursor: 0 }, 1.5)).toThrow();
  });
});
