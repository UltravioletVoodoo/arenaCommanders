import type { GameEvent } from '@arena/engine';
import { attackImpactDelay } from '../animation/cues';

export type SoundKind = 'clash' | 'grunt';

export interface SoundCue {
  readonly kind: SoundKind;
  /** Milliseconds from the start of the owning presentation frame. */
  readonly at: number;
}

export interface SoundCueScorer {
  /** Cues for one engine event, in presentation order. */
  cuesForEvent(event: GameEvent): readonly SoundCue[];
  /** Forget the injury/death adjacency window (new match or reset). */
  reset(): void;
}

/**
 * Derive combat sounds from engine events.
 *
 * A clash marks physical weapon contact: every resolved attack except a
 * successful dodge. A grunt marks an injury or an outright slaying attack.
 * A lethal injury emits `injury` immediately followed by `death`; those are
 * one hurt event and produce one grunt, never two.
 */
export function createSoundCueScorer(): SoundCueScorer {
  /** Soldier whose immediately preceding event was an injury. */
  let injuredSoldier: string | null = null;

  return {
    cuesForEvent(event) {
      const cues: SoundCue[] = [];

      if (event.type === 'attackResolved' && event.defense !== 'dodge') {
        cues.push({ kind: 'clash', at: attackImpactDelay(event.attackMode) });
      }

      if (event.type === 'injury') {
        injuredSoldier = event.soldierId ?? null;
        cues.push({ kind: 'grunt', at: 0 });
        return cues;
      }

      const deathFollowsInjury =
        event.type === 'death' &&
        event.soldierId !== undefined &&
        event.soldierId === injuredSoldier;
      if (event.type === 'death' && !deathFollowsInjury) {
        cues.push({ kind: 'grunt', at: 0 });
      }

      // Any event other than its injury ends the one-event adjacency window.
      injuredSoldier = null;
      return cues;
    },

    reset() {
      injuredSoldier = null;
    },
  };
}
