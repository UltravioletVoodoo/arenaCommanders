import type { GameEvent } from '@arena/engine';
import { createSoundCueScorer, type SoundKind } from './cues';
import { SOUND_VARIANTS } from './manifest';
import type { SoundBackend } from './webAudio';

/** The part of the combat sound system match presenters drive per frame. */
export interface FrameSoundPlayer {
  /** Offer one presented engine event; delay offsets follow playback speed. */
  play(event: GameEvent, speed?: number): void;
  /** Stop tails, drop scheduled starts and forget injury/death adjacency. */
  cancel(): void;
}

export interface CombatSoundPlayer extends FrameSoundPlayer {
  /** Call from a user gesture to satisfy browser autoplay policy. */
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  dispose(): void;
}

export interface CombatSoundPlayerOptions {
  readonly backend: SoundBackend;
  readonly random?: () => number;
}

/** Shuffled bags avoid repeating a variant while keeping runs unpredictable. */
function createVariantPicker(
  variants: Readonly<Record<SoundKind, readonly string[]>>,
  random: () => number,
): (kind: SoundKind) => string | null {
  const bags = {} as Record<SoundKind, string[]>;
  const last: Partial<Record<SoundKind, string>> = {};

  const refill = (kind: SoundKind): void => {
    const shuffled = [...variants[kind]];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    if (shuffled.length > 1 && shuffled[shuffled.length - 1] === last[kind]) {
      const lastIndex = shuffled.length - 1;
      [shuffled[lastIndex], shuffled[lastIndex - 1]] = [
        shuffled[lastIndex - 1]!,
        shuffled[lastIndex]!,
      ];
    }
    bags[kind] = shuffled;
  };

  return (kind) => {
    const bag = bags[kind];
    if (!bag || bag.length === 0) refill(kind);
    const picked = bags[kind]!.pop() ?? null;
    if (picked !== null) last[kind] = picked;
    return picked;
  };
}

export function createCombatSoundPlayer(
  options: CombatSoundPlayerOptions,
): CombatSoundPlayer {
  const backend = options.backend;
  const random = options.random ?? Math.random;
  const scorer = createSoundCueScorer();
  const nextVariant = createVariantPicker(SOUND_VARIANTS, random);
  let muted = false;

  backend.setMuted(muted);

  return {
    play(event, speed = 1) {
      const cues = scorer.cuesForEvent(event);
      if (muted) return;
      const pace = Number.isFinite(speed) && speed > 0 ? speed : 1;
      for (const cue of cues) {
        const url = nextVariant(cue.kind);
        if (url !== null) backend.play(cue.kind, url, cue.at / pace);
      }
    },

    cancel() {
      scorer.reset();
      backend.cancel();
    },

    unlock() {
      backend.unlock();
    },

    setMuted(next) {
      muted = next;
      backend.setMuted(muted);
    },

    isMuted() {
      return muted;
    },

    dispose() {
      scorer.reset();
      backend.dispose();
    },
  };
}
