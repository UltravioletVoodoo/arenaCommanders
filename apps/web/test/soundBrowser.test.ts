import { describe, expect, it, vi } from 'vitest';
import {
  SOUND_MUTED_STORAGE_KEY,
  installSoundUnlock,
  loadSoundMuted,
  saveSoundMuted,
} from '../src/audio/browser';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('sound browser helpers', () => {
  it('defaults to unmuted, saves, and restores the preference', () => {
    const storage = memoryStorage();
    expect(loadSoundMuted(storage)).toBe(false);
    saveSoundMuted(true, storage);
    expect(storage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('true');
    expect(loadSoundMuted(storage)).toBe(true);
    saveSoundMuted(false, storage);
    expect(loadSoundMuted(storage)).toBe(false);
    expect(loadSoundMuted(null)).toBe(false);
  });

  it('treats unavailable or throwing storage as an unsaved preference', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSoundMuted(broken)).toBe(false);
    expect(() => saveSoundMuted(true, broken)).not.toThrow();
  });

  it('unlocks on pointer and key gestures until uninstalled', () => {
    const unlock = vi.fn();
    const remove = installSoundUnlock({ unlock });
    document.dispatchEvent(new Event('pointerdown'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(unlock).toHaveBeenCalledTimes(2);
    remove();
    document.dispatchEvent(new Event('pointerdown'));
    expect(unlock).toHaveBeenCalledTimes(2);
  });
});
