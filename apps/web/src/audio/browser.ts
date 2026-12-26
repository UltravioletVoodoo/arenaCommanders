import type { CombatSoundPlayer } from './player';

export const SOUND_MUTED_STORAGE_KEY = 'arena-commanders.sound-muted';

type SoundStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): SoundStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Saved mute preference; sound is on by default. */
export function loadSoundMuted(storage: SoundStorage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(SOUND_MUTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSoundMuted(
  muted: boolean,
  storage: SoundStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(SOUND_MUTED_STORAGE_KEY, String(muted));
  } catch {
    // A private/disabled storage area just means the preference is not saved.
  }
}

/**
 * Browsers only allow audio output after a gesture. Unlock on the first
 * pointer or key press anywhere; later calls resume a suspended context, so
 * the listener intentionally stays installed.
 */
export function installSoundUnlock(
  player: Pick<CombatSoundPlayer, 'unlock'>,
  target: Document = document,
): () => void {
  const unlock = (): void => player.unlock();
  target.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  target.addEventListener('keydown', unlock, { capture: true });
  return () => {
    target.removeEventListener('pointerdown', unlock, { capture: true });
    target.removeEventListener('keydown', unlock, { capture: true });
  };
}
