import type { GameEvent } from '@arena/engine';
import { attackImpactDelay } from '../animation/cues';

export type SoundKind =
  | 'clash'
  | 'death'
  | 'dodge'
  | 'footstep'
  | 'instantDeath'
  | 'itemBreak'
  | 'whoosh'
  | 'woundLight'
  | 'woundMedium'
  | 'woundCritical';

export interface SoundCue {
  readonly kind: SoundKind;
  /** Milliseconds from the start of the owning presentation frame. */
  readonly at: number;
}

export interface SoundCueScorer {
  /** Cues for one engine event, in presentation order. */
  cuesForEvent(event: GameEvent): readonly SoundCue[];
  /** Forget the adjacency windows (new match or reset). */
  reset(): void;
}

function isRangedMode(mode: unknown): boolean {
  return mode === 'ranged' || mode === 'thrown';
}

function woundKindFor(severity: unknown): SoundKind {
  if (severity === 2) return 'woundMedium';
  if (typeof severity === 'number' && severity >= 3) return 'woundCritical';
  return 'woundLight';
}

/**
 * Derive combat sounds from engine events.
 *
 * - `attackResolved` marks physical weapon contact (clash) at impact for every
 *   outcome except a successful dodge, which plays the evasion set at impact.
 * - Ranged and thrown strikes play a whoosh as the missile leaves the attacker;
 *   the whoosh runs through the strike frame's travel time to the impact.
 * - Wounds play their severity set at impact, derived from `attackResolved`:
 *   the immediately following `injury` event for the same soldier is the same
 *   hurt event and must not voice a second time. Injuries outside attacks
 *   (bleeding ticks, Fist recoil) play on their `injury` event instead.
 * - `death` plays the death set for any death except the special instant-death
 *   mechanic (`cause: 'attack'`), whose exclusive, extended sound plays at
 *   impact on `attackResolved` instead.
 * - Item breaks play at impact when the resolved attack carries `armorFailed`
 *   or `parryBroken`; the paired `itemDestroyed` event after a parry does not
 *   double it. Orphan destructions (an improvised weapon wearing out) play on
 *   `itemDestroyed`.
 * - Every `moveStep` is one footfall.
 * - A lethal injury suppresses its wound set: death is voiced by the `death`
 *   event that immediately follows.
 */
export function createSoundCueScorer(): SoundCueScorer {
  /** Soldier whose attack wound was already voiced at impact. */
  let pendingAttackInjury: string | null = null;
  /** Previous event type, for pairing parry with its itemDestroyed event. */
  let previousType: string | null = null;

  return {
    cuesForEvent(event) {
      const cues: SoundCue[] = [];
      const alreadyVoicedAtImpact = pendingAttackInjury;
      pendingAttackInjury = null;

      switch (event.type) {
        case 'attackResolved': {
          const impact = attackImpactDelay(event.attackMode);
          const instantDeath = event.instantDeath === true;
          const severity = typeof event.severity === 'number' ? event.severity : 0;

          if (isRangedMode(event.attackMode)) {
            cues.push({ kind: 'whoosh', at: 0 });
          }

          if (event.defense === 'dodge') {
            cues.push({ kind: 'dodge', at: impact });
          } else {
            cues.push({ kind: 'clash', at: impact });
            if (instantDeath) {
              cues.push({ kind: 'instantDeath', at: impact });
            } else if (severity > 0) {
              cues.push({ kind: woundKindFor(severity), at: impact });
              pendingAttackInjury = event.targetId ?? null;
            }
          }

          if (typeof event.armorFailed === 'string' || event.parryBroken === true) {
            cues.push({ kind: 'itemBreak', at: impact });
          }
          break;
        }

        case 'attackMissed': {
          if (isRangedMode(event.attackMode)) {
            cues.push({ kind: 'whoosh', at: 0 });
          }
          break;
        }

        case 'injury': {
          const voicedAtImpact =
            alreadyVoicedAtImpact !== null && event.soldierId === alreadyVoicedAtImpact;
          if (!voicedAtImpact && event.lethal !== true) {
            cues.push({ kind: woundKindFor(event.severity), at: 0 });
          }
          break;
        }

        case 'death': {
          if (event.cause !== 'attack') {
            cues.push({ kind: 'death', at: 0 });
          }
          break;
        }

        case 'moveStep': {
          cues.push({ kind: 'footstep', at: 0 });
          break;
        }

        case 'itemDestroyed': {
          // A parry break is voiced at impact by the attackResolved that
          // follows; its itemDestroyed event must not sound it twice.
          if (previousType !== 'parry') {
            cues.push({ kind: 'itemBreak', at: 0 });
          }
          break;
        }

        default:
          break;
      }

      previousType = event.type;
      return cues;
    },

    reset() {
      pendingAttackInjury = null;
      previousType = null;
    },
  };
}
