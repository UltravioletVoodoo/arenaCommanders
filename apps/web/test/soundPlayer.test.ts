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
  it('schedules clash and wound at scaled impact and voices death when the soldier falls', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend, random: () => 0.5 });
    player.play(hit, 2);
    // The injury frame is the same hurt event already voiced by attackResolved.
    player.play({ type: 'injury', soldierId: 'p2-s1', severity: 1 }, 2);
    player.play(death, 2);

    expect(calls.map((call) => call.kind)).toEqual(['clash', 'woundLight', 'death']);
    expect(calls[0]).toMatchObject({
      kind: 'clash',
      delayMs: CUE_TIMING.meleeImpactDelay / 2,
    });
    expect(calls[1]).toMatchObject({
      kind: 'woundLight',
      delayMs: CUE_TIMING.meleeImpactDelay / 2,
    });
    expect(calls[2]).toMatchObject({ kind: 'death', delayMs: 0 });
    expect(SOUND_VARIANTS.clash).toContain(calls[0]?.url);
    expect(SOUND_VARIANTS.woundLight).toContain(calls[1]?.url);
    expect(SOUND_VARIANTS.death).toContain(calls[2]?.url);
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

  it('uses the death set after a lethal attack wound and the exclusive instant-death sound', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend, random: () => 0.2 });
    player.play({ ...hit, severity: 3 });
    player.play({ type: 'injury', soldierId: 'p2-s1', severity: 3, lethal: true });
    player.play(death);
    expect(calls.map((call) => call.kind)).toEqual(['clash', 'woundCritical', 'death']);

    const instant = fakeBackend();
    const instantPlayer = createCombatSoundPlayer({ backend: instant.backend, random: () => 0.3 });
    instantPlayer.play({ ...hit, severity: 4, instantDeath: true });
    instantPlayer.play({ type: 'death', soldierId: 'p2-s1', cause: 'attack' });
    expect(instant.calls.map((call) => call.kind)).toEqual(['clash', 'instantDeath']);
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
    expect(calls[0]?.kind).toBe('death');
  });

  it('cancels output and forgets pending pairings', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend });
    player.play(hit);
    player.cancel();
    expect(backend.cancel).toHaveBeenCalledTimes(1);
    // The pending attack injury was cleared by cancel, so this injury voices.
    player.play({ type: 'injury', soldierId: 'p2-s1', severity: 1 });
    expect(calls.map((call) => call.kind)).toEqual(['clash', 'woundLight', 'woundLight']);
  });

  it('falls back to normal speed for invalid values and delegates lifecycle calls', () => {
    const { backend, calls } = fakeBackend();
    const player = createCombatSoundPlayer({ backend });
    player.play({ ...hit, attackMode: 'thrown' }, 0);
    const clash = calls.find((call) => call.kind === 'clash');
    expect(clash?.delayMs).toBe(CUE_TIMING.rangedImpactDelay);
    expect(calls[0]).toMatchObject({ kind: 'whoosh', delayMs: 0 });
    player.unlock();
    player.dispose();
    expect(backend.unlock).toHaveBeenCalledTimes(1);
    expect(backend.dispose).toHaveBeenCalledTimes(1);
  });
});
