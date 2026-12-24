import { areAdjacent, distance } from './board';
import { profileSatisfiesPreference } from './inventory';
import { emit, cleanupGrapples, rollValue } from './runtime';
import { reactionOptionsFor, type ReactionOption } from './selectors';
import { livingAt, livingSoldiers, soldierById } from './soldier';
import type {
  BolasThrowTask,
  GameState,
  MoveTask,
  TriggerWindowTask,
} from './types';

/* ------------------------------------------------------------------ */
/* Move                                                                */
/* ------------------------------------------------------------------ */

export function stepMove(state: GameState, task: MoveTask): void {
  const soldier = soldierById(state, task.soldierId);

  switch (task.stage) {
    case 'walking': {
      state.stack.pop();
      if (!soldier.alive) return;
      if (task.index === 0 && soldier.grapple !== null) {
        // D30, D52: a grappled soldier's Move is a no-op with no facing change.
        emit(state, {
          type: 'moveNoOp',
          soldierId: soldier.id,
          text: `${soldier.name} is grappled and cannot move or turn`,
        });
        return;
      }
      if (task.index >= task.steps.length) {
        // Path complete: apply the facing committed with the Move order (D9, D52, D53).
        applyCommittedFacing(state, soldier, task.facing);
        return;
      }
      const nextTile = task.steps[task.index]!;
      const prevTile = soldier.tile;
      const occupant = livingAt(state, nextTile);
      if (!areAdjacent(prevTile, nextTile) || (occupant && occupant.id !== soldier.id)) {
        // D52, D53: the board changed since orders were written. Stop where we
        // are and apply the facing committed with the Move order.
        emit(state, {
          type: 'moveBlocked',
          soldierId: soldier.id,
          tile: nextTile,
          text: `${soldier.name}'s path is blocked`,
        });
        applyCommittedFacing(state, soldier, task.facing);
        return;
      }

      // The next tile is clear and adjacent: open the reaction window for this
      // step; `afterTriggers` completes the step once the window settles.
      state.stack.push({ ...task, stage: 'afterTriggers', nextTile });
      state.stack.push({
        kind: 'triggerWindow',
        moverId: soldier.id,
        prevTile,
        nextTile,
      });
      return;
    }

    case 'afterTriggers': {
      state.stack.pop();
      if (!soldier.alive) {
        // D23, D48: a reaction killed the mover; the move stops on this tile
        // and the committed facing is not applied.
        return;
      }
      completeStep(state, task, soldier, task.nextTile!);
      return;
    }
  }
}

function applyCommittedFacing(
  state: GameState,
  soldier: ReturnType<typeof soldierById>,
  facing: MoveTask['facing'],
): void {
  if (!soldier.alive) return;
  soldier.facing = facing;
  emit(state, {
    type: 'facingSet',
    soldierId: soldier.id,
    tile: soldier.tile,
    direction: facing,
    text: `${soldier.name} faces a new direction`,
  });
}

function completeStep(
  state: GameState,
  task: MoveTask,
  soldier: ReturnType<typeof soldierById>,
  nextTile: number,
): void {
  const prevTile = soldier.tile;
  soldier.tile = nextTile;
  emit(state, {
    type: 'moveStep',
    soldierId: soldier.id,
    from: prevTile,
    tile: nextTile,
    text: `${soldier.name} moves`,
  });
  state.stack.push({
    ...task,
    stage: 'walking',
    index: task.index + 1,
    nextTile: null,
  });
  cleanupGrapples(state);
}

/* ------------------------------------------------------------------ */
/* Opportunity Attack / Pre-Emptive Strike window                      */
/* ------------------------------------------------------------------ */

/**
 * Resolve the reaction window for one step without prompting (D56). Only
 * aggressive reactors with an unspent reaction act; each picks the first
 * committed preference that triggered. Reactors act in fixed soldier order.
 * The window re-opens after each reaction so multiple reactors can answer the
 * same step (D26) and stops if the mover dies.
 */
export function stepTriggerWindow(state: GameState, task: TriggerWindowTask): void {
  state.stack.pop();
  const mover = soldierById(state, task.moverId);
  if (!mover.alive) return;
  const triggers = reactionOptionsFor(state, mover, task.prevTile, task.nextTile);
  if (triggers.length === 0) return;
  const choice = nextCommittedReaction(state, triggers);
  if (!choice) return;

  const reactor = soldierById(state, choice.reactorId);
  if (!reactor.alive || !reactor.reactionAvailable) return;
  reactor.reactionAvailable = false;
  emit(state, {
    type: 'reaction',
    soldierId: reactor.id,
    targetId: mover.id,
    text: choice.option.label,
    notable: true,
  });

  // Re-open the trigger window after the reaction attack resolves, so other
  // committed reactors can still respond to the same step (D26, D56).
  state.stack.push({
    kind: 'triggerWindow',
    moverId: mover.id,
    prevTile: task.prevTile,
    nextTile: task.nextTile,
  });
  state.stack.push({
    kind: 'attackAction',
    attackerId: reactor.id,
    profile: choice.option.profile,
    targets: [...choice.option.targets],
    blockers: [],
    isReaction: true,
    reactorId: reactor.id,
    stage: 'ready',
    index: 0,
  });
}

/**
 * The next committed reaction for this step: iterate soldiers in their fixed
 * order, and for the first aggressive one whose preference list matches a
 * trigger, return the matched trigger option.
 */
function nextCommittedReaction(
  state: GameState,
  triggers: readonly ReactionOption[],
): ReactionOption | null {
  for (const soldier of state.soldiers) {
    if (!soldier.alive || soldier.stance.mode !== 'aggressive') continue;
    const own = triggers.filter((t) => t.reactorId === soldier.id);
    if (own.length === 0) continue;
    for (const preference of soldier.stance.reactions) {
      const match = own.find((t) =>
        profileSatisfiesPreference(t.option.profile, preference),
      );
      if (match) return match;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Bolas throw (D31, D35)                                              */
/* ------------------------------------------------------------------ */

export function stepBolasThrow(state: GameState, task: BolasThrowTask): void {
  switch (task.stage) {
    case 'inMelee': {
      state.stack.pop();
      const thrower = soldierById(state, task.throwerId);
      if (!thrower.alive) {
        state.groundItems.push({ tile: thrower.tile, item: task.bolas });
        return;
      }
      const inMelee = livingSoldiers(state).some(
        (s) => s.owner !== thrower.owner && distance(s.tile, thrower.tile) === 1,
      );
      if (inMelee) {
        const r = rollValue(state, 4);
        emit(state, {
          type: 'inMeleeRoll',
          soldierId: thrower.id,
          roll: r,
          text: `Throwing bolas from melee: d4 = ${r}`,
        });
        if (r <= 2) {
          state.groundItems.push({ tile: thrower.tile, item: task.bolas });
          emit(state, {
            type: 'bolasDropped',
            tile: thrower.tile,
            item: task.bolas.uid,
            text: `The bolas drop at ${thrower.name}'s feet`,
          });
          return;
        }
      }
      state.stack.push({ ...task, stage: 'blocking' });
      return;
    }

    case 'blocking': {
      state.stack.pop();
      const thrower = soldierById(state, task.throwerId);
      const blockers = task.blockers
        .map((id) => soldierById(state, id))
        .filter((s) => s.alive);
      let actualTargetId = task.intendedTargetId;
      if (blockers.length > 0) {
        const r = rollValue(state, 4);
        actualTargetId =
          r <= blockers.length ? blockers[r - 1]!.id : task.intendedTargetId;
        emit(state, {
          type: 'blockingRoll',
          soldierId: thrower.id,
          roll: r,
          blockers: blockers.map((b) => b.id),
          targetId: actualTargetId,
          text: `Bolas blocking roll: ${r}`,
        });
      }
      const actual = soldierById(state, actualTargetId);
      if (!actual.alive) {
        state.groundItems.push({ tile: actual.tile, item: task.bolas });
        return;
      }
      if (actual.grapple !== null) {
        // A blocker who is already grappled cannot be grappled again; the bolas
        // fall on that tile (D30; tracked in rules-questions).
        state.groundItems.push({ tile: actual.tile, item: task.bolas });
        emit(state, {
          type: 'bolasDropped',
          tile: actual.tile,
          item: task.bolas.uid,
          targetId: actual.id,
          text: `${actual.name} is already grappled; the bolas fall on their tile`,
        });
        return;
      }
      actual.grapple = { kind: 'bolas', bolas: task.bolas };
      emit(state, {
        type: 'grappled',
        soldierId: thrower.id,
        targetId: actual.id,
        mode: 'bolas',
        notable: true,
        text: `${actual.name} is entangled by bolas from ${thrower.name}`,
      });
      return;
    }
  }
}
