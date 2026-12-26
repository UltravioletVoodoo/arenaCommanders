import type { ArmSide, Direction, GameEvent, GameState, TileId } from '@arena/engine';

/**
 * Domain-level animation cues derived from engine events. Cues never touch
 * the DOM: the web board animator interprets them, and tests can assert on
 * them directly. New animations only need another builder here (and, if a
 * genuinely new visual is required, a matching interpretation in the board).
 */

export type AttackCueMode = 'melee' | 'ranged' | 'thrown';

export type ReactionOutcome =
  | 'hit'
  | 'dodged'
  | 'parried'
  | 'armor-held'
  | 'unharmed'
  | 'missed'
  | 'stumbled'
  | 'died';

interface CueTiming {
  /** Milliseconds from the start of the frame that owns the cue. */
  readonly at: number;
  readonly duration: number;
}

export interface MoveCue extends CueTiming {
  readonly kind: 'move';
  readonly soldierId: string;
  readonly from: TileId;
  readonly to: TileId;
}

export interface TurnCue extends CueTiming {
  readonly kind: 'turn';
  readonly soldierId: string;
  readonly fromFacing: Direction;
  readonly toFacing: Direction;
}

export interface AttackCue extends CueTiming {
  readonly kind: 'attack';
  readonly phase: 'windup' | 'strike';
  readonly attackerId: string;
  readonly targetId: string;
  readonly mode: AttackCueMode;
}

export interface ReactionCue extends CueTiming {
  readonly kind: 'reaction';
  readonly soldierId: string;
  /** The opponent supplying the direction of the blow, when known. */
  readonly towardId?: string;
  readonly outcome: ReactionOutcome;
  readonly label?: string;
  readonly severity?: number;
  readonly armorHit?: boolean;
  readonly armorFailed?: boolean;
  readonly itemBroken?: boolean;
}

export interface SeveredArmCue extends CueTiming {
  readonly kind: 'severedArm';
  readonly soldierId: string;
  readonly side: ArmSide;
  /** Ground item whose marker waits until the arm has fallen away. */
  readonly dropUid?: string;
}

export type AnimationCue = MoveCue | TurnCue | AttackCue | ReactionCue | SeveredArmCue;

export interface CuePlan {
  readonly cues: readonly AnimationCue[];
  /** Total wall-clock length of the frame's animation. */
  readonly duration: number;
}

export const CUE_TIMING = {
  moveStep: 150,
  turn: 140,
  windup: 170,
  meleeStrike: 190,
  rangedStrike: 260,
  rangedImpactDelay: 130,
  meleeImpactDelay: 60,
  hit: 300,
  dodge: 250,
  parry: 230,
  armor: 240,
  unharmed: 160,
  miss: 130,
  stumble: 160,
  death: 320,
  severArm: 560,
} as const;

const SEVERITY_LABELS: Readonly<Record<number, string>> = {
  1: 'Minor injury',
  2: 'Major injury',
  3: 'Critical injury',
  4: 'Slain',
};

export function normalizeAttackMode(mode: unknown): AttackCueMode {
  return mode === 'ranged' || mode === 'thrown' ? mode : 'melee';
}

function isTile(value: unknown): value is TileId {
  return typeof value === 'number';
}

function isDirection(value: unknown): value is Direction {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 5;
}

function strikeDuration(mode: AttackCueMode): number {
  return mode === 'melee' ? CUE_TIMING.meleeStrike : CUE_TIMING.rangedStrike;
}

/** Milliseconds from the start of a strike frame until the blow lands. */
export function attackImpactDelay(mode: unknown): number {
  return normalizeAttackMode(mode) === 'melee'
    ? CUE_TIMING.meleeImpactDelay
    : CUE_TIMING.rangedImpactDelay;
}

/** Build the declarative animation plan for one event frame. */
export function cuesForFrame(
  event: GameEvent,
  before: GameState,
  _after: GameState,
): CuePlan {
  const cues: AnimationCue[] = [];

  switch (event.type) {
    case 'moveStep': {
      const soldierId = event.soldierId;
      const from = event.from;
      const to = event.tile;
      if (soldierId && isTile(from) && isTile(to) && from !== to) {
        cues.push({ kind: 'move', soldierId, from, to, at: 0, duration: CUE_TIMING.moveStep });
      }
      break;
    }

    case 'facingSet': {
      const soldierId = event.soldierId;
      const toFacing = event.direction;
      const soldier = before.soldiers.find((entry) => entry.id === soldierId);
      if (soldierId && isDirection(toFacing) && soldier && soldier.facing !== toFacing) {
        cues.push({
          kind: 'turn',
          soldierId,
          fromFacing: soldier.facing,
          toFacing,
          at: 0,
          duration: CUE_TIMING.turn,
        });
      }
      break;
    }

    case 'attackDeclared': {
      const attackerId = event.soldierId;
      const targetId = event.targetId;
      if (attackerId && targetId) {
        cues.push({
          kind: 'attack',
          phase: 'windup',
          attackerId,
          targetId,
          mode: normalizeAttackMode(event.attackMode),
          at: 0,
          duration: CUE_TIMING.windup,
        });
      }
      break;
    }

    case 'attackMissed': {
      const attackerId = event.soldierId;
      const targetId = event.targetId;
      if (!attackerId || !targetId) break;
      const mode = normalizeAttackMode(event.attackMode);
      const impact = attackImpactDelay(mode);
      cues.push({
        kind: 'attack',
        phase: 'windup',
        attackerId,
        targetId,
        mode,
        at: 0,
        duration: CUE_TIMING.windup,
      });
      cues.push({
        kind: 'attack',
        phase: 'strike',
        attackerId,
        targetId,
        mode,
        at: CUE_TIMING.windup,
        duration: strikeDuration(mode),
      });
      cues.push({
        kind: 'reaction',
        soldierId: targetId,
        towardId: attackerId,
        outcome: 'missed',
        label: 'Miss',
        at: CUE_TIMING.windup + impact,
        duration: CUE_TIMING.miss,
      });
      break;
    }

    case 'dodge': {
      const soldierId = event.soldierId;
      const towardId = event.targetId;
      if (!soldierId) break;
      // A successful dodge plays with the strike itself (attackResolved); a
      // failed attempt still shows the off-balance tell before the hit.
      if (event.success === true) break;
      cues.push({
        kind: 'reaction',
        soldierId,
        ...(towardId ? { towardId } : {}),
        outcome: 'stumbled',
        label: 'Dodge failed',
        at: 0,
        duration: CUE_TIMING.stumble,
      });
      break;
    }

    case 'parry': {
      // The parry reaction plays with the strike (attackResolved), which by
      // then carries whether the parrying item broke. Nothing to animate here.
      break;
    }

    case 'attackResolved': {
      const attackerId = event.soldierId;
      const targetId = event.targetId;
      if (!attackerId || !targetId) break;
      const mode = normalizeAttackMode(event.attackMode);
      const defense = event.defense === 'dodge' || event.defense === 'parry' ? event.defense : 'none';
      const severity = typeof event.severity === 'number' ? event.severity : 0;
      const instantDeath = event.instantDeath === true;
      const armorReduced = event.armorReduced === true;
      const armorFailed = typeof event.armorFailed === 'string';
      const impact = attackImpactDelay(mode);

      // The attack is already declared and animated earlier; this frame is the
      // physical strike/impact itself.
      cues.push({
        kind: 'attack',
        phase: 'strike',
        attackerId,
        targetId,
        mode,
        at: 0,
        duration: strikeDuration(mode),
      });

      if (defense === 'dodge') {
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'dodged',
          label: 'Dodged',
          at: impact,
          duration: CUE_TIMING.dodge,
        });
        break;
      }

      if (defense === 'parry') {
        const broken = event.parryBroken === true;
        const wounded = severity > 0 || instantDeath;
        const label = broken
          ? 'Parried — weapon breaks'
          : wounded
            ? `Parried — ${instantDeath ? 'Slain' : (SEVERITY_LABELS[severity] ?? 'Injured')}`
            : 'Parried';
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'parried',
          label,
          itemBroken: broken,
          ...(wounded ? { severity } : {}),
          at: impact,
          duration: wounded ? CUE_TIMING.hit : CUE_TIMING.parry,
        });
        break;
      }

      if (severity > 0 || instantDeath) {
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'hit',
          label: instantDeath ? 'Slain' : (SEVERITY_LABELS[severity] ?? 'Injured'),
          severity,
          armorHit: armorReduced,
          armorFailed: armorFailed && armorReduced,
          at: impact,
          duration: CUE_TIMING.hit,
        });
      } else if (armorReduced) {
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'armor-held',
          label: armorFailed ? 'Armor breaks' : 'Armor holds',
          armorHit: true,
          armorFailed,
          at: impact,
          duration: CUE_TIMING.armor,
        });
      } else {
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'unharmed',
          label: 'Unharmed',
          at: impact,
          duration: CUE_TIMING.unharmed,
        });
      }
      break;
    }

    case 'death': {
      const soldierId = event.soldierId;
      if (soldierId) {
        cues.push({
          kind: 'reaction',
          soldierId,
          outcome: 'died',
          label: 'Fallen',
          at: 0,
          duration: CUE_TIMING.death,
        });
      }
      break;
    }

    case 'severedArm': {
      const soldierId = event.soldierId;
      const side = event.side === 'left' || event.side === 'right' ? event.side : null;
      if (soldierId && side) {
        cues.push({
          kind: 'severedArm',
          soldierId,
          side,
          ...(typeof event.dropUid === 'string' ? { dropUid: event.dropUid } : {}),
          at: 0,
          duration: CUE_TIMING.severArm,
        });
      }
      break;
    }

    default:
      // Unmapped events simply commit their state change with no delay.
      break;
  }

  let duration = 0;
  for (const cue of cues) {
    duration = Math.max(duration, cue.at + cue.duration);
  }
  return { cues, duration };
}
