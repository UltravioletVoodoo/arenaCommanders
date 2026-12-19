import { distance } from './board';
import { emit, cleanupGrapples, rollValue, topTask } from './runtime';
import { legalPaths, opponentOf, reactionOptionsFor } from './selectors';
import { livingAt, livingSoldiers, soldierById } from './soldier';
import type {
  BolasThrowTask,
  Decision,
  GameState,
  MoveTask,
  Prompt,
  ReactionChoice,
  TriggerWindowTask,
} from './types';

/* ------------------------------------------------------------------ */
/* Move                                                                */
/* ------------------------------------------------------------------ */

export function stepMove(state: GameState, task: MoveTask): void {
  const soldier = soldierById(state, task.soldierId);

  switch (task.stage) {
    case 'choosePath': {
      state.stack.pop();
      if (!soldier.alive) return;
      if (soldier.grapple !== null) {
        // D30, D48: a grappled soldier's Move is a no-op with no facing change.
        emit(state, {
          type: 'moveNoOp',
          soldierId: soldier.id,
          text: `${soldier.name} is grappled and cannot move or turn`,
        });
        return;
      }
      const options = legalPaths(state, soldier, task.destination);
      if (options.length === 1) {
        const only = options[0]!;
        state.stack.push({
          ...task,
          stage: 'walking',
          steps: [...only.steps],
          index: 0,
          nextTile: null,
        });
        return;
      }
      state.stack.push(task);
      state.pending = {
        kind: 'path',
        chooser: soldier.owner,
        soldierId: soldier.id,
        destination: task.destination,
        options,
      };
      return;
    }

    case 'walking': {
      state.stack.pop();
      if (!soldier.alive) return;
      if (task.index >= task.steps.length) {
        // Path complete: the final facing is a separate choice (D9, D48).
        state.stack.push({ ...task, stage: 'facing', nextTile: null });
        return;
      }
      const nextTile = task.steps[task.index]!;
      const prevTile = soldier.tile;
      const occupant = livingAt(state, nextTile);
      if (occupant && occupant.id !== soldier.id) {
        // Defensive: the path was legal when chosen. Stop where we are.
        emit(state, {
          type: 'moveBlocked',
          soldierId: soldier.id,
          tile: nextTile,
          text: `${soldier.name}'s path is blocked`,
        });
        state.stack.push({ ...task, stage: 'facing', nextTile: null });
        return;
      }
      const triggers = reactionOptionsFor(state, soldier, prevTile, nextTile);
      if (triggers.length > 0) {
        state.stack.push({ ...task, stage: 'afterTriggers', nextTile });
        state.stack.push({
          kind: 'triggerWindow',
          moverId: soldier.id,
          prevTile,
          nextTile,
          stage: 'prompt',
        });
        return;
      }
      completeStep(state, task, soldier, nextTile);
      return;
    }

    case 'afterTriggers': {
      state.stack.pop();
      if (!soldier.alive) {
        // D23, D48: a reaction killed the mover; the move stops on this tile.
        return;
      }
      completeStep(state, task, soldier, task.nextTile!);
      return;
    }

    case 'facing': {
      state.stack.pop();
      if (!soldier.alive) return;
      state.stack.push(task);
      state.pending = {
        kind: 'facing',
        chooser: soldier.owner,
        soldierId: soldier.id,
        tile: soldier.tile,
        options: [0, 1, 2, 3, 4, 5],
      };
      return;
    }
  }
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

export function applyPathDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'path' }>,
  decision: Extract<Decision, { kind: 'path' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'move' || top.stage !== 'choosePath') {
    throw new Error('Path decision without a pending Move path');
  }
  const option = pending.options.find((o) => sameSteps(o.steps, decision.steps));
  if (!option) {
    throw new Error('That path is not one of the legal options');
  }
  state.stack.pop();
  state.stack.push({
    ...top,
    stage: 'walking',
    steps: [...option.steps],
    index: 0,
    nextTile: null,
  });
}

function sameSteps(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export function applyFacingDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'facing' }>,
  decision: Extract<Decision, { kind: 'facing' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'move' || top.stage !== 'facing') {
    throw new Error('Facing decision without a pending facing choice');
  }
  if (!pending.options.includes(decision.direction)) {
    throw new Error('Illegal facing');
  }
  state.stack.pop();
  const soldier = soldierById(state, top.soldierId);
  if (!soldier.alive) return;
  soldier.facing = decision.direction;
  emit(state, {
    type: 'facingSet',
    soldierId: soldier.id,
    tile: soldier.tile,
    direction: decision.direction,
    text: `${soldier.name} faces a new direction`,
  });
}

/* ------------------------------------------------------------------ */
/* Opportunity Attack / Pre-Emptive Strike window                      */
/* ------------------------------------------------------------------ */

export function stepTriggerWindow(state: GameState, task: TriggerWindowTask): void {
  if (task.stage === 'waiting') {
    return;
  }
  state.stack.pop();
  const mover = soldierById(state, task.moverId);
  if (!mover.alive) return;
  const triggers = reactionOptionsFor(state, mover, task.prevTile, task.nextTile);
  if (triggers.length === 0) return;

  const options: ReactionChoice[] = triggers.map((t, i) => ({
    id: `r-${i}`,
    label: t.option.label,
    reactorId: t.reactorId,
    option: t.option,
  }));
  options.push({ id: 'decline', label: 'Decline reactions', decline: true });

  state.stack.push({ ...task, stage: 'waiting' });
  state.pending = {
    kind: 'reaction',
    chooser: opponentOf(mover.owner),
    moverId: mover.id,
    prevTile: task.prevTile,
    nextTile: task.nextTile,
    options,
  };
}

export function applyReactionDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'reaction' }>,
  decision: Extract<Decision, { kind: 'reaction' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'triggerWindow') {
    throw new Error('Reaction decision without a pending trigger window');
  }
  const choice = pending.options.find((o) => o.id === decision.optionId);
  if (!choice) {
    throw new Error(`Unknown reaction option ${decision.optionId}`);
  }
  state.stack.pop();

  if (choice.decline || !choice.option || !choice.reactorId) {
    // Declined: the Move task resumes and completes the step.
    return;
  }

  const reactor = soldierById(state, choice.reactorId);
  if (!reactor.alive || !reactor.reactionAvailable) {
    throw new Error(`${reactor.name} cannot react`);
  }
  reactor.reactionAvailable = false;
  emit(state, {
    type: 'reaction',
    soldierId: reactor.id,
    targetId: pending.moverId,
    text: choice.label,
    notable: true,
  });

  // Re-open the trigger window after the reaction attack resolves, so other
  // reactors (or other weapons) can still respond to the same step (D26).
  state.stack.push({
    kind: 'triggerWindow',
    moverId: top.moverId,
    prevTile: top.prevTile,
    nextTile: top.nextTile,
    stage: 'prompt',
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
