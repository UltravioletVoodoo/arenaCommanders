import type { GameState, PlayerId, Prompt } from '@arena/engine';
import { attackTargetsFor } from './attackTargets';
import type { PlanValidation } from './planning';
import type { MatchView } from './session';

/** Visual family of a state: who is expected to do something. */
export type StatusTone = 'act' | 'wait' | 'watch' | 'paused' | 'over';

/** The concrete game state behind one ribbon rendering. */
export type StatusKind =
  | 'planning'
  | 'decision'
  | 'resolving'
  | 'opponent-plan'
  | 'opponent-decision'
  | 'paused'
  | 'over'
  | 'waiting';

/** Live planning summary for the local player, computed from the UI draft. */
export interface PlanProgress {
  readonly ready: boolean;
  readonly readySoldiers: number;
  readonly totalSoldiers: number;
}

export interface GameStatus {
  readonly tone: StatusTone;
  readonly kind: StatusKind;
  /** Short act/wait label, e.g. "Your move" or "Waiting". */
  readonly badge: string;
  /** Phase line, e.g. "Planning phase · Round 2". */
  readonly kicker: string;
  /** Main instruction or statement of what is happening. */
  readonly headline: string;
  /** Supporting line: how to act, progress, or why the player waits. */
  readonly detail: string;
  /** Screen-reader announcement for this state. */
  readonly announcement: string;
  /**
   * Stable identity of the meaningful state. Two renders with the same key
   * differ only in volatile detail (such as planning counts) and must not
   * re-announce.
   */
  readonly key: string;
}

export interface GameStatusContext {
  /** Present while the local player is in the planning phase. */
  readonly planning?: PlanProgress;
}

const BADGES: Readonly<Record<StatusTone, string>> = {
  act: 'Your move',
  wait: 'Waiting',
  watch: 'Resolving',
  paused: 'Paused',
  over: 'Battle over',
};

function speak(text: string): string {
  return text.replace(/\s*·\s*/g, ', ');
}

function makeStatus(
  tone: StatusTone,
  kind: StatusKind,
  round: number,
  kicker: string,
  headline: string,
  detail: string,
  extra: { readonly announcement?: string; readonly key?: string } = {},
): GameStatus {
  const badge = BADGES[tone];
  return {
    tone,
    kind,
    badge,
    kicker,
    headline,
    detail,
    announcement: extra.announcement ?? speak(`${badge}. ${kicker}. ${headline}. ${detail}`),
    key: extra.key ?? `${kind}|${round}|${headline}`,
  };
}

/** How many living local soldiers already have a legal two-order plan. */
export function planProgressFor(
  state: GameState,
  player: PlayerId,
  validation: PlanValidation,
): PlanProgress {
  const soldiers = state.soldiers.filter(
    (soldier) => soldier.alive && soldier.owner === player,
  );
  let readySoldiers = 0;
  for (const soldier of soldiers) {
    const errors = validation.errors[soldier.id];
    if (!errors || (errors[0] === null && errors[1] === null)) {
      readySoldiers += 1;
    }
  }
  return { ready: validation.valid, readySoldiers, totalSoldiers: soldiers.length };
}

function soldierName(state: GameState, soldierId: string): string {
  const name = state.soldiers.find((soldier) => soldier.id === soldierId)?.name.trim();
  return name && name.length > 0 ? name : 'Soldier';
}

interface PromptCopy {
  readonly headline: string;
  readonly detail: string;
}

/** Concise ribbon copy for a local decision, keeping decision-bar wording. */
function promptCopy(state: GameState, prompt: Prompt): PromptCopy {
  switch (prompt.kind) {
    case 'activation':
      return {
        headline: 'Choose a soldier to activate',
        detail: 'Click a highlighted soldier that has not acted this round.',
      };

    case 'chooseOrder':
      return {
        headline: `Choose which order ${soldierName(state, prompt.soldierId)} executes`,
        detail: 'A Punctured Organ allows only one of this soldier’s two orders this activation.',
      };

    case 'stopBleeding':
      return {
        headline: `${soldierName(state, prompt.soldierId)} is bleeding — stop it?`,
        detail:
          'Stopping bleeding spends this soldier’s reaction. Otherwise they take a Bleeding card at the end of this activation.',
      };

    case 'attack': {
      const name = soldierName(state, prompt.soldierId);
      if (attackTargetsFor(state, prompt).length > 1) {
        return {
          headline: `Choose a target for ${name}’s attack`,
          detail: 'Right-click a highlighted enemy soldier on the board.',
        };
      }
      return {
        headline: `Choose an attack for ${name}`,
        detail: 'Pick the weapon, mode and target for this Attack order.',
      };
    }

    case 'severedArm':
      return {
        headline: `${soldierName(state, prompt.soldierId)}’s arm is severed — choose which arm is lost`,
        detail: 'Choose which arm is lost; it drops what that arm holds, or releases its grapple.',
      };

    case 'grapple':
      return {
        headline: `Choose a grapple for ${soldierName(state, prompt.soldierId)}`,
        detail: 'Pick what to grapple and how: a free-hand melee hold or a thrown bolas.',
      };

    case 'loot':
      return {
        headline: `Choose what ${soldierName(state, prompt.soldierId)} loots`,
        detail: 'Retrieve one item or ammunition pile from an adjacent corpse or the ground.',
      };

    case 'give':
      return {
        headline: `Choose what ${soldierName(state, prompt.soldierId)} gives`,
        detail: 'Transfer one weapon/tool item or some ammunition to an adjacent visible ally.',
      };

    case 'receiveGive': {
      const receiver = soldierName(state, prompt.receiverId);
      const giver = soldierName(state, prompt.giverId);
      return {
        headline: `${receiver} receives ${prompt.itemName}`,
        detail: `${giver} is giving ${prompt.itemName}. Draw it into a free hand or stow it.`,
      };
    }
  }
}

function planningStatus(view: MatchView, progress: PlanProgress | undefined): GameStatus {
  const round = view.round;
  const kicker = `Planning phase · Round ${round}`;
  if (progress?.ready) {
    return makeStatus(
      'act',
      'planning',
      round,
      kicker,
      'Orders ready — lock them in',
      'All soldiers are ready. Lock Orders to start the round.',
    );
  }
  let detail = 'Assign orders to every soldier, then lock them in.';
  if (progress && progress.totalSoldiers > 0) {
    detail = `${progress.readySoldiers} of ${progress.totalSoldiers} ${progress.totalSoldiers === 1 ? 'soldier' : 'soldiers'} ready.`;
  }
  return makeStatus('act', 'planning', round, kicker, 'Send orders to your soldiers', detail);
}

function decisionStatus(view: MatchView, prompt: Prompt): GameStatus {
  const round = view.round;
  const copy = promptCopy(view.state, prompt);
  return makeStatus(
    'act',
    'decision',
    round,
    `Your decision · Round ${round}`,
    copy.headline,
    copy.detail,
  );
}

function resolvingStatus(view: MatchView): GameStatus {
  const round = view.round;
  return makeStatus(
    'watch',
    'resolving',
    round,
    `Resolving · Round ${round}`,
    'Orders are resolving',
    'Watch the action — no input needed.',
  );
}

function pausedReason(notice: string | null | undefined): string {
  const text = notice?.trim() ?? '';
  const reason = text.replace(/^Match paused:\s*/i, '').trim();
  return reason.length > 0 ? reason : 'The match cannot continue until this is resolved.';
}

function waitingStatus(view: MatchView): GameStatus {
  const round = view.round;
  const local = view.localSeat ?? 0;
  const opponent = `Player ${(local === 0 ? 1 : 0) + 1}`;
  const detail = 'No action needed — play resumes automatically.';

  if (view.waitKind === 'paused') {
    const reason = pausedReason(view.notice);
    return makeStatus(
      'paused',
      'paused',
      round,
      `Match paused · Round ${round}`,
      'Match paused',
      reason,
      { announcement: `Paused. ${reason}`, key: `paused|${round}|${reason}` },
    );
  }

  if (view.waitKind === 'opponent-plan') {
    return makeStatus(
      'wait',
      'opponent-plan',
      round,
      `Planning phase · Round ${round}`,
      `Waiting for ${opponent} to lock their orders`,
      'Your orders are locked. The round starts once both plans are in.',
    );
  }

  if (view.waitKind === 'opponent-decision') {
    return makeStatus(
      'wait',
      'opponent-decision',
      round,
      `Resolving · Round ${round}`,
      `Waiting for ${opponent} to make a decision`,
      detail,
    );
  }

  return makeStatus(
    'wait',
    'waiting',
    round,
    `Waiting · Round ${round}`,
    view.notice ?? 'Waiting for your opponent…',
    detail,
  );
}

function overStatus(view: MatchView): GameStatus {
  const winner = view.result !== undefined ? view.result : view.state.winner;
  const local = view.localSeat ?? 0;
  let headline: string;
  if (winner === null) {
    headline = 'Battle concluded';
  } else if (winner === 'draw') {
    headline = 'The battle is a draw';
  } else if (winner === local) {
    headline = 'You win';
  } else {
    headline = `Player ${winner + 1} wins`;
  }
  const detail = 'Start a rematch or return to the main menu.';
  return makeStatus('over', 'over', view.round, 'Battle over', headline, detail, {
    announcement: `Battle over. ${headline}. ${detail}`,
  });
}

/** Derive the ribbon state for the current match view. */
export function gameStatusFor(
  view: MatchView,
  context: GameStatusContext = {},
): GameStatus {
  if (view.screen === 'victory') return overStatus(view);
  if (view.screen === 'prompt' && view.prompt) return decisionStatus(view, view.prompt);
  if (view.screen === 'planning') return planningStatus(view, context.planning);
  if (view.screen === 'presenting') return resolvingStatus(view);
  return waitingStatus(view);
}
