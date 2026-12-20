import {
  DEATH_THRESHOLDS,
  countInjury,
  hasConcussion,
  hasPuncturedOrgan,
  injurySeverityCounts,
  isBleeding,
  type GameState,
  type SoldierState,
} from '@arena/engine';

/**
 * Shared presentation state for one soldier.
 *
 * Everything here is derived from the engine's `SoldierState` / `GameState`
 * using engine selectors and rules constants, so the token badges, roster
 * chips, hover callout and inspector can never disagree with the engine.
 */

export type WoundState = 'healthy' | 'wounded' | 'grave' | 'dead';

/** Compact state snapshot stored on a board token for at-a-glance marks. */
export interface SoldierStatusSnapshot {
  readonly alive: boolean;
  readonly bleeding: boolean;
  readonly grapple: 'melee' | 'bolas' | null;
  readonly dazed: boolean;
  readonly blindLeft: boolean;
  readonly blindRight: boolean;
  readonly reactionAvailable: boolean;
  readonly woundState: WoundState;
}

export type StatusMarkKind =
  | 'bleeding'
  | 'grapple'
  | 'bolas'
  | 'dazed'
  | 'blinded'
  | 'wounded'
  | 'grave'
  | 'noReaction';

export interface StatusMark {
  readonly kind: StatusMarkKind;
  readonly label: string;
}

export type ConditionTone = 'danger' | 'warn' | 'info' | 'muted';

export interface ConditionView {
  readonly kind: string;
  readonly label: string;
  readonly detail?: string;
  readonly tone: ConditionTone;
}

/**
 * How close a soldier is to the injury death threshold (D12): dead at
 * 4 minor / 3 major / 2 critical. "grave" means one matching injury away.
 */
export function woundState(soldier: SoldierState): WoundState {
  if (!soldier.alive) return 'dead';
  const counts = injurySeverityCounts(soldier);
  if (
    counts.minor >= DEATH_THRESHOLDS.minor - 1 ||
    counts.major >= DEATH_THRESHOLDS.major - 1 ||
    counts.critical >= DEATH_THRESHOLDS.critical - 1
  ) {
    return 'grave';
  }
  if (counts.minor + counts.major + counts.critical > 0) return 'wounded';
  return 'healthy';
}

export function statusSnapshot(soldier: SoldierState): SoldierStatusSnapshot {
  return {
    alive: soldier.alive,
    bleeding: isBleeding(soldier),
    grapple: soldier.grapple ? soldier.grapple.kind : null,
    dazed: countInjury(soldier, 'dazed') > 0,
    blindLeft: soldier.blindness.left,
    blindRight: soldier.blindness.right,
    reactionAvailable: soldier.reactionAvailable,
    woundState: woundState(soldier),
  };
}

/** Ordered at-a-glance marks for a soldier token, roster chip and aria label. */
export function statusMarks(status: SoldierStatusSnapshot | undefined): StatusMark[] {
  if (!status || !status.alive) return [];
  const marks: StatusMark[] = [];
  if (status.bleeding) marks.push({ kind: 'bleeding', label: 'Bleeding' });
  if (status.grapple === 'melee') marks.push({ kind: 'grapple', label: 'Grappled' });
  if (status.grapple === 'bolas') marks.push({ kind: 'bolas', label: 'Snared' });
  if (status.dazed) marks.push({ kind: 'dazed', label: 'Dazed' });
  if (status.blindLeft || status.blindRight) {
    const label =
      status.blindLeft && status.blindRight
        ? 'Blinded (both sides)'
        : status.blindLeft
          ? 'Blinded (left)'
          : 'Blinded (right)';
    marks.push({ kind: 'blinded', label });
  }
  if (status.woundState === 'grave') marks.push({ kind: 'grave', label: 'Near death' });
  else if (status.woundState === 'wounded') marks.push({ kind: 'wounded', label: 'Wounded' });
  if (!status.reactionAvailable) marks.push({ kind: 'noReaction', label: 'Reaction spent' });
  return marks;
}

/** Dynamic conditions shown in the inspector, roster tooltips and hover peek. */
export function activeConditions(state: GameState, soldier: SoldierState): ConditionView[] {
  if (!soldier.alive) {
    return [{ kind: 'dead', label: 'Fallen', detail: 'Out of the battle', tone: 'danger' }];
  }

  const conditions: ConditionView[] = [];

  if (soldier.bleedingFromRound !== null) {
    conditions.push({
      kind: 'bleeding',
      label: 'Bleeding',
      detail: 'Adds one Bleeding card at the end of each activation until stopped',
      tone: 'danger',
    });
  }

  const grapple = soldier.grapple;
  if (grapple) {
    if (grapple.kind === 'bolas') {
      conditions.push({
        kind: 'bolas',
        label: 'Snared',
        detail: 'Bolas — must Break Free',
        tone: 'danger',
      });
    } else {
      const grappler = state.soldiers.find((s) => s.id === grapple.grapplerId);
      conditions.push({
        kind: 'grapple',
        label: 'Grappled',
        detail: grappler ? `Held by ${grappler.name}` : 'Held in melee',
        tone: 'danger',
      });
    }
  }

  const victims = state.soldiers
    .filter(
      (other) =>
        other.alive &&
        other.id !== soldier.id &&
        other.grapple?.kind === 'melee' &&
        other.grapple.grapplerId === soldier.id,
    )
    .map((other) => other.name);
  if (victims.length > 0) {
    conditions.push({
      kind: 'grappling',
      label: 'Grappling',
      detail: victims.join(', '),
      tone: 'info',
    });
  }

  const dazed = soldier.injuries.filter((card) => card.kind === 'dazed');
  if (dazed.length > 0) {
    const queued = dazed.some((card) => card.expiresRound === undefined);
    const expiring = dazed
      .map((card) => card.expiresRound)
      .filter((round): round is number => round !== undefined);
    const parts: string[] = [];
    if (queued) parts.push('Orders swap on next activation');
    if (expiring.length > 0) {
      parts.push(`Orders swap until end of round ${Math.max(...expiring)}`);
    }
    conditions.push({
      kind: 'dazed',
      label: 'Dazed',
      detail: parts.join('; '),
      tone: 'warn',
    });
  }

  if (soldier.blindness.left || soldier.blindness.right) {
    const detail =
      soldier.blindness.left && soldier.blindness.right
        ? 'Both outer vision sectors lost'
        : soldier.blindness.left
          ? 'Left outer vision sector lost'
          : 'Right outer vision sector lost';
    conditions.push({ kind: 'blinded', label: 'Blinded', detail, tone: 'warn' });
  }

  if (hasConcussion(soldier)) {
    conditions.push({ kind: 'concussed', label: 'Concussed', detail: 'Cannot react', tone: 'danger' });
  }

  if (hasPuncturedOrgan(soldier)) {
    conditions.push({
      kind: 'puncturedOrgan',
      label: 'Punctured Organ',
      detail: 'Only one order per activation',
      tone: 'danger',
    });
  }

  if (!soldier.reactionAvailable && !hasConcussion(soldier)) {
    conditions.push({
      kind: 'reactionSpent',
      label: 'Reaction spent',
      detail: 'Already reacted this round',
      tone: 'muted',
    });
  }

  return conditions;
}
