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
  | 'guarding'
  | 'evading'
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
  /** The rare outright-kill result: gets the longest beat and a camera push. */
  readonly instantDeath?: boolean;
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
  /**
   * Extra pause once the animation has settled and its state is committed,
   * before the next frame starts. Heavy moments get a longer hold so the
   * result can be read before the fight moves on.
   */
  readonly hold: number;
}

/** Length of assets/audio/instant-death.wav in milliseconds. */
export const INSTANT_DEATH_AUDIO_MS = 4455;
/**
 * The instant-death hit reaction hands over to the death fall this much before
 * the clip ends, so the soldier collapses on the clip's final grunt instead of
 * waiting out the whole sound first.
 */
const INSTANT_DEATH_FALL_LEAD_MS = 1000;

/**
 * Rhythm of the presentation layer. An attack telegraph is a single
 * draw-and-hold pose: `attackDeclared` plays the windup (drawing back, then
 * holding the pose), and `attackResolved` picks that pose up again for a short
 * lead before releasing the blow. Impact times (`meleeImpactDelay`,
 * `rangedImpactDelay`) are measured from the start of the strike frame and are
 * shared with the combat sound cues.
 */
export const CUE_TIMING = {
  moveStep: 150,
  turn: 140,
  /** `attackDeclared`: draw back over `windupDraw`, then hold the pose. */
  windup: 320,
  windupDraw: 150,
  /** Strike frame: hold the drawn pose briefly before releasing. */
  meleeLead: 90,
  meleeSwing: 160,
  meleeStrike: 250,
  meleeImpactDelay: 160,
  rangedLead: 120,
  rangedTravel: 180,
  rangedStrike: 340,
  rangedImpactDelay: 300,
  hit: 340,
  hitMajor: 460,
  hitCritical: 720,
  /** Hit-reaction beat only; the clip's last second overlaps the death fall. */
  instantDeath: INSTANT_DEATH_AUDIO_MS - INSTANT_DEATH_FALL_LEAD_MS,
  dodge: 320,
  parry: 300,
  /** Guard-raised / evasive-coil tell shown when a defense is committed. */
  tell: 200,
  armor: 300,
  unharmed: 220,
  miss: 170,
  stumble: 200,
  death: 560,
  severArm: 680,
  /** Floating text stays up for at least this long, never in a quick flash. */
  labelMin: 1800,
  /** ...and for at least this multiple of the effect it belongs to. */
  labelFactor: 4,
  holdMajor: 140,
  holdCritical: 260,
  holdInstantDeath: 520,
  holdDeath: 340,
  holdSeverArm: 220,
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

/** How long an injury reaction plays: worse wounds get a longer, heavier beat. */
export function hitDuration(severity: number, instantDeath = false): number {
  if (instantDeath) return CUE_TIMING.instantDeath;
  if (severity >= 3) return CUE_TIMING.hitCritical;
  if (severity === 2) return CUE_TIMING.hitMajor;
  return CUE_TIMING.hit;
}

function holdForHit(severity: number, instantDeath: boolean): number {
  if (instantDeath) return CUE_TIMING.holdInstantDeath;
  if (severity >= 3) return CUE_TIMING.holdCritical;
  if (severity === 2) return CUE_TIMING.holdMajor;
  return 0;
}

/** How long floating combat text stays readable, independent of the animation. */
export function labelLifetime(effectDuration: number): number {
  return Math.max(CUE_TIMING.labelMin, effectDuration * CUE_TIMING.labelFactor);
}

/** Build the declarative animation plan for one event frame. */
export function cuesForFrame(
  event: GameEvent,
  before: GameState,
  _after: GameState,
): CuePlan {
  const cues: AnimationCue[] = [];
  let hold = 0;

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
      // The windup telegraph already played on attackDeclared; the miss frame
      // is only the release and its consequence.
      cues.push({
        kind: 'attack',
        phase: 'strike',
        attackerId,
        targetId,
        mode,
        at: 0,
        duration: strikeDuration(mode),
      });
      cues.push({
        kind: 'reaction',
        soldierId: targetId,
        towardId: attackerId,
        outcome: 'missed',
        label: 'Miss',
        at: impact,
        duration: CUE_TIMING.miss,
      });
      break;
    }

    case 'dodge': {
      const soldierId = event.soldierId;
      const towardId = event.targetId;
      if (!soldierId) break;
      // The defense is committed before the attack roll. Show the defender's
      // choice right away: a coil for a dodge that will work, a stumble for
      // one that will not. The result itself plays with the strike.
      if (event.success === true) {
        cues.push({
          kind: 'reaction',
          soldierId,
          ...(towardId ? { towardId } : {}),
          outcome: 'evading',
          at: 0,
          duration: CUE_TIMING.tell,
        });
        break;
      }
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
      const soldierId = event.soldierId;
      const towardId = event.targetId;
      if (!soldierId) break;
      // Raise the guard as soon as the parry is committed; whether the blow is
      // turned (and whether the item breaks) plays on attackResolved.
      cues.push({
        kind: 'reaction',
        soldierId,
        ...(towardId ? { towardId } : {}),
        outcome: 'guarding',
        ...(event.destroyed === true ? { itemBroken: true } : {}),
        at: 0,
        duration: CUE_TIMING.tell,
      });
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
            ? `Parried — ${instantDeath ? 'Instant Death' : (SEVERITY_LABELS[severity] ?? 'Injured')}`
            : 'Parried';
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'parried',
          label,
          itemBroken: broken,
          ...(wounded ? { severity } : {}),
          ...(instantDeath ? { instantDeath: true } : {}),
          at: impact,
          duration: wounded ? hitDuration(severity, instantDeath) : CUE_TIMING.parry,
        });
        if (wounded) hold = Math.max(hold, holdForHit(severity, instantDeath));
        break;
      }

      if (severity > 0 || instantDeath) {
        cues.push({
          kind: 'reaction',
          soldierId: targetId,
          towardId: attackerId,
          outcome: 'hit',
          label: instantDeath ? 'Instant Death' : (SEVERITY_LABELS[severity] ?? 'Injured'),
          severity,
          ...(instantDeath ? { instantDeath: true } : {}),
          armorHit: armorReduced,
          armorFailed: armorFailed && armorReduced,
          at: impact,
          duration: hitDuration(severity, instantDeath),
        });
        hold = holdForHit(severity, instantDeath);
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
        hold = CUE_TIMING.holdDeath;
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
        hold = CUE_TIMING.holdSeverArm;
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
  return { cues, duration, hold };
}
