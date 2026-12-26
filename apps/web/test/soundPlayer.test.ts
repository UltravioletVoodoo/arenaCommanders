import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '@arena/engine';
import { CUE_TIMING } from '../src/animation/cues';
import { SOUND_VARIANTS } from '../src/audio/manifest';
import { createCombatSoundPlayer } from '../src/audio/player';
import type { SoundBackend } from '../src/audio/webAudio';

function fakeBackend() {
  const calls: Array<{ kind: string; url: string; delayMs: number }> = [];
  const backend: SoundBackend = {
    unlock: vi.fn(),
    play: vi.fn((kind, url, delayMs) => calls.push({ kind, url, delayMs })),
    cancel: vi.fn(),
    setMuted: vi.fn(),
    dispose: vi.fn(),
  };
  return { backend, calls };
}

const hit: GameEvent = {
  type: 'attackResolved',
  soldierId: 'p1-s1',
  targetId: 'p2-s1',
  attackMode: 'melee',
  defense: 'none',
  severity: 1,
};

const injury: GameEvent = { type: 'injury', soldierId: 'p2-s1' };
const death: GameEvent = { type: 'death', soldierId: 'p2-s1', cause: 'injury' };

describe('combat sound player', () => {
  it('schedules a clash at impact scaled by speed and then an injury grunt', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend, random: () => 0.5 });
    player.play(hit, 2);
    player.play(injury, 2);

    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      kind: 'clash',
      delayMs: CUE_TIMING.meleeImpactDelay / 2,
    });
    expect(SOUND_VARIANTS.clash).toContain(calls[0]?.url);
    expect(calls[1]).toMatchObject({ kind: 'grunt', delayMs: 0 });
    expect(SOUND_VARIANTS.grunt).toContain(calls[1]?.url);
  });

  it('never repeats a variant back-to-back within a kind, including bag refills', () => {
    const { backend, calls } = fakeBackend();
    let seed = 17;
    const random = (): number => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const player = createCombatSoundPlayer({ backend, random });
    for (let i = 0; i < 40; i += 1) {
      player.play({ type: 'injury', soldierId: 'p2-s1' });
    }
    for (let i = 1; i < calls.length; i += 1) {
      expect(calls[i]?.url).not.toBe(calls[i - 1]?.url);
    }
    expect(new Set(calls.map((call) => call.url)).size).toBeGreaterThan(1);
    expect(backend.play).toHaveBeenCalledTimes(40);
  });

  it('plays only one grunt when a lethal injury is immediately followed by death', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend, random: () => 0.2 });
    player.play({ ...hit, severity: 3 });
    player.play(injury);
    player.play(death);
    expect(calls.map((call) => call.kind)).toEqual(['clash', 'grunt']);
  });

  it('keeps scoring while muted so unmuting cannot voice an old hurt event', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend, random: () => 0.4 });
    player.setMuted(true);
    expect(player.isMuted()).toBe(true);
    expect(backend.setMuted).toHaveBeenLastCalledWith(true);

    player.play(injury);
    player.play(death);
    expect(calls).toEqual([]);
    expect(backend.play).not.toHaveBeenCalled();

    player.setMuted(false);
    expect(player.isMuted()).toBe(false);
    expect(backend.setMuted).toHaveBeenLastCalledWith(false);
    player.play({ type: 'death', soldierId: 'p2-s1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.kind).toBe('grunt');
  });

  it('cancels output and forgets injury/death adjacency', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend });
    player.play(injury);
    player.cancel();
    expect(backend.cancel).toHaveBeenCalledTimes(1);
    player.play(death);
    expect(calls.map((call) => call.kind)).toEqual(['grunt', 'grunt']);
  });

  it('falls back to normal speed for invalid values and delegates lifecycle calls', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend });
    player.play({ ...hit, attackMode: 'thrown' }, 0);
    expect(calls[0]?.delayMs).toBe(CUE_TIMING.rangedImpactDelay);
    player.unlock();
    player.dispose();
    expect(backend.unlock).toHaveBeenCalledTimes(1);
    expect(backend.dispose).toHaveBeenCalledTimes(1);
  });
});
