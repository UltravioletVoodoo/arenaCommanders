import { START_TILES } from './board';
import { UNARMORED, canWear, wear, type ArmorStack } from './combat/armor';
import { Severity } from './combat/severity';
import { ARMOR_ORDER } from './data/armor';
import { TOOLS } from './data/tools';
import { WEAPONS } from './data/weapons';
import { handsUsed, makeTool, makeWeapon, type Item } from './inventory';
import { resolveMusterStance, validateMusterStance } from './muster';
import {
  cloneStance,
  orderSummary,
  sanitizeStance,
  validateDistinctMoveDestinations,
  validateOrders,
  validateStance,
  type Order,
} from './orders';
import { hashSeed } from './rng';
import {
  applyAttackDecision,
  applySeveredArmDecision,
  stepAttackAction,
  stepAttackOrder,
  stepAttackRoll,
  stepInjury,
} from './attacks';
import {
  stepBolasThrow,
  stepMove,
  stepTriggerWindow,
} from './movement';
import {
  applyGiveDecision,
  applyGrappleDecision,
  applyLootDecision,
  applyReceiveGiveDecision,
  stepExecuteOrder,
  stepGiveOrder,
  stepGrappleOrder,
  stepLootOrder,
} from './ordersExec';
import { emit, rollValue, topTask } from './runtime';
import {
  defaultStance,
  ordersEquivalentForActivation,
  shortestPath,
} from './selectors';
import {
  hasConcussion,
  hasPuncturedOrgan,
  isBleeding,
  livingSoldiers,
  soldierById,
  soldierLogLabel,
} from './soldier';
import type {
  ActivationTask,
  Decision,
  GameEvent,
  GameState,
  InjuryCard,
  PlayerId,
  PlayerSetup,
  Prompt,
  SetupItem,
  SoldierState,
  Stance,
  Task,
} from './types';

/* ------------------------------------------------------------------ */
/* Game creation                                                       */
/* ------------------------------------------------------------------ */

function makeSetupItem(item: SetupItem, uid: string): Item {
  if (item.kind === 'weapon') {
    if (!(item.id in WEAPONS)) throw new Error(`Unknown weapon ${String(item.id)}`);
    return makeWeapon(uid, item.id);
  }
  if (!(item.id in TOOLS)) throw new Error(`Unknown tool ${String(item.id)}`);
  return makeTool(uid, item.id);
}

const FACINGS = new Set<number>([0, 1, 2, 3, 4, 5]);

/**
 * Create a fresh game from both generals' deployments. Player 0 is Player 1
 * (start tiles 5, 10, 11, 16) and Player 1 is Player 2 (9, 14, 15, 20).
 */
export function createGame(setups: readonly [PlayerSetup, PlayerSetup], seed = 1): GameState {
  const state: GameState = {
    version: 1,
    seed: seed >>> 0,
    cursor: 0,
    round: 1,
    phase: 'planning',
    soldiers: [],
    locked: [false, false],
    stack: [],
    pending: null,
    events: [],
    groundItems: [],
    groundAmmo: [],
    activeSoldierId: null,
    winner: null,
    nextInjuryUid: 1,
  };

  for (const player of [0, 1] as const) {
    const setup = setups[player];
    if (setup.soldiers.length !== 4) {
      throw new Error(`Player ${player + 1} must deploy exactly 4 soldiers`);
    }
    const startTiles = START_TILES[player]!;
    const usedTiles = new Set<number>();

    setup.soldiers.forEach((soldierSetup, index) => {
      const label = `Player ${player + 1} soldier ${index + 1}`;
      if (!startTiles.includes(soldierSetup.tile)) {
        throw new Error(`${label}: tile ${soldierSetup.tile} is not in the player's deployment zone`);
      }
      if (usedTiles.has(soldierSetup.tile)) {
        throw new Error(`${label}: tile ${soldierSetup.tile} is already occupied`);
      }
      usedTiles.add(soldierSetup.tile);
      if (!FACINGS.has(soldierSetup.facing)) {
        throw new Error(`${label}: invalid facing ${soldierSetup.facing}`);
      }

      const id = `p${player + 1}-s${index + 1}`;
      const held = soldierSetup.held.map((s, i) => makeSetupItem(s, `${id}-h${i + 1}`));
      const stowed = soldierSetup.stowed.map((s, i) => makeSetupItem(s, `${id}-t${i + 1}`));
      if (handsUsed(held) > 2) {
        throw new Error(`${label}: cannot hold more than two hands of equipment`);
      }

      let armor: ArmorStack = UNARMORED;
      for (const armorId of soldierSetup.armor) {
        if (!ARMOR_ORDER.includes(armorId)) {
          throw new Error(`${label}: unknown armour ${String(armorId)}`);
        }
        if (!canWear(armor, armorId)) {
          throw new Error(`${label}: cannot wear two layers of ${armorId}`);
        }
        armor = wear(armor, armorId);
      }

      const arrows = soldierSetup.ammo?.arrow ?? 0;
      const bullets = soldierSetup.ammo?.bullet ?? 0;
      if (!Number.isInteger(arrows) || arrows < 0 || !Number.isInteger(bullets) || bullets < 0) {
        throw new Error(`${label}: ammunition must be non-negative integers`);
      }

      const fallbackName = `P${player + 1} Soldier ${index + 1}`;
      const name = soldierSetup.name?.trim() || fallbackName;
      const soldier: SoldierState = {
        id,
        owner: player,
        index,
        name,
        alive: true,
        tile: soldierSetup.tile,
        facing: soldierSetup.facing,
        armsLost: 0,
        lostArm: null,
        held,
        stowed,
        ammo: { arrow: arrows, bullet: bullets },
        armor,
        injuries: [],
        bleedingFromRound: null,
        grapple: null,
        blindness: { left: false, right: false },
        reactionAvailable: true,
        actedThisRound: false,
        orders: null,
        stance: { mode: 'defensive', reactions: [], defenses: [{ kind: 'dodge' }] },
      };
      if (soldierSetup.stance !== undefined) {
        const setupStanceError = validateMusterStance(
          soldierSetup.stance,
          soldierSetup.held,
          soldierSetup.stowed,
        );
        if (setupStanceError !== null) {
          throw new Error(`${label}: ${setupStanceError}`);
        }
        const resolved = resolveMusterStance(soldierSetup.stance, held, stowed);
        const stanceError = validateStance(resolved, soldier);
        if (stanceError !== null) {
          throw new Error(`${label}: ${stanceError}`);
        }
        soldier.stance = resolved;
      } else {
        // D56: soldiers start defensive (shield Parry or Dodge first); sticky between rounds.
        soldier.stance = defaultStance(soldier);
      }
      state.soldiers.push(soldier);
    });
  }

  emit(state, { type: 'gameStart', text: 'The battle begins. Round 1 planning.' });
  return state;
}

/* ------------------------------------------------------------------ */
/* Planning                                                            */
/* ------------------------------------------------------------------ */

/** One soldier's round plan: their orders and optional reaction stance. */
export interface SoldierPlan {
  /** Two orders normally; one for a soldier with a Punctured Organ. */
  readonly orders: readonly Order[];
  /** Omitted keeps the soldier's current sticky stance from the last round. */
  readonly stance?: Stance;
}

export type OrderPlan = Readonly<Record<string, SoldierPlan>>;

function cloneOrder(order: Order): Order {
  switch (order.kind) {
    case 'move':
      return {
        kind: 'move',
        tile: order.tile,
        ...(order.path !== undefined ? { path: [...order.path] } : {}),
        ...(order.facing !== undefined ? { facing: order.facing } : {}),
      };
    case 'switch': {
      const copy: { kind: 'switch'; stow?: string; draw?: string } = { kind: 'switch' };
      if (order.stow !== undefined) copy.stow = order.stow;
      if (order.draw !== undefined) copy.draw = order.draw;
      return copy;
    }
    default:
      return { kind: order.kind };
  }
}

/** Store a player's secret plan: two orders for every living soldier. */
export function setOrders(state: GameState, player: PlayerId, orders: OrderPlan): void {
  if (state.phase !== 'planning') {
    throw new Error('Orders can only be set during the planning phase');
  }
  if (state.locked[player]) {
    throw new Error(`Player ${player + 1}'s plan is already locked`);
  }
  const mine = livingSoldiers(state, player);
  const ids = new Set(mine.map((s) => s.id));
  for (const key of Object.keys(orders)) {
    if (!ids.has(key)) {
      throw new Error(`Unknown or dead soldier ${key} for Player ${player + 1}`);
    }
  }
  const validated = mine.map((soldier) => {
    const entry = orders[soldier.id];
    if (!entry) {
      throw new Error(`Missing orders for ${soldier.id}`);
    }
    const pair = entry.orders;
    const error = validateOrders(pair, soldier);
    if (error) {
      throw new Error(`${soldier.id}: ${error}`);
    }
    // The stance is part of the secret plan; an omitted stance keeps the
    // soldier's sticky posture from the previous round (D56).
    const stance = entry.stance ?? soldier.stance;
    const stanceError = validateStance(stance, soldier);
    if (stanceError) {
      throw new Error(`${soldier.id}: ${stanceError}`);
    }
    return { soldier, pair, stance };
  });
  const duplicateError = validateDistinctMoveDestinations(
    validated.map(({ soldier, pair }) => ({ soldierId: soldier.id, orders: pair })),
  );
  if (duplicateError) {
    throw new Error(duplicateError);
  }
  for (const { soldier, pair, stance } of validated) {
    // The path and final facing are part of the written order (D52, D53).
    // Resolve omitted fields now, while the board is still in its planning
    // state, and store them with the order.
    const resolved = pair.map((order) => {
      if (order.kind !== 'move') return order;
      const path =
        order.path !== undefined
          ? [...order.path]
          : shortestPath(state, soldier, order.tile).steps;
      const facing = order.facing ?? soldier.facing;
      // A zero-step Move that keeps the current facing does nothing at all:
      // store it as the default Attack order so it cannot masquerade as a
      // rotation order.
      if (path.length === 0 && facing === soldier.facing) {
        return { kind: 'attack' as const };
      }
      return { ...order, path, facing };
    }) as Order[];
    // Punctured Organ plans carry a single order. Mirror it into the unused
    // slot so the activation pair stays complete and the equivalent-order
    // check skips the redundant choose-order prompt.
    const first = cloneOrder(resolved[0]!);
    const second = resolved[1] !== undefined ? cloneOrder(resolved[1]) : cloneOrder(resolved[0]!);
    soldier.orders = [first, second];
    soldier.stance = cloneStance(stance);
  }
  emit(state, { type: 'ordersSet', player, text: `Player ${player + 1} has written orders` });
}

/** Lock a player's plan. When both are locked the round seed is revealed and execution starts. */
export function lockPlan(state: GameState, player: PlayerId): void {
  if (state.phase !== 'planning') {
    throw new Error('Plans can only be locked during the planning phase');
  }
  if (state.locked[player]) {
    throw new Error(`Player ${player + 1}'s plan is already locked`);
  }
  const entries = livingSoldiers(state, player).map((soldier) => {
    if (!soldier.orders) {
      throw new Error(`No orders have been set for ${soldier.id}`);
    }
    const error = validateOrders(soldier.orders, soldier);
    if (error) {
      throw new Error(`${soldier.id}: ${error}`);
    }
    const stanceError = validateStance(soldier.stance, soldier);
    if (stanceError) {
      throw new Error(`${soldier.id}: ${stanceError}`);
    }
    return { soldierId: soldier.id, orders: soldier.orders };
  });
  const duplicateError = validateDistinctMoveDestinations(entries);
  if (duplicateError) {
    throw new Error(duplicateError);
  }
  state.locked[player] = true;
  emit(state, { type: 'planLocked', player, text: `Player ${player + 1} has locked orders` });

  if (state.locked[0] && state.locked[1]) {
    emit(state, {
      type: 'seedRevealed',
      value: state.seed,
      round: state.round,
      text: `Round ${state.round} execution begins`,
    });
    state.phase = 'execution';
    run(state);
  }
}

/** Convenience: write and lock a player's plan in one call. */
export function submitPlan(state: GameState, player: PlayerId, orders: OrderPlan): void {
  setOrders(state, player, orders);
  lockPlan(state, player);
}

/* ------------------------------------------------------------------ */
/* Execution loop                                                      */
/* ------------------------------------------------------------------ */

export function run(state: GameState): GameState {
  let guard = 0;
  while (!state.pending && state.phase !== 'finished') {
    guard += 1;
    if (guard > 200000) {
      throw new Error('Engine did not settle');
    }
    if (state.stack.length === 0) {
      if (state.phase === 'execution') {
        beginNextActivation(state);
        continue;
      }
      break;
    }
    stepTask(state);
  }
  return state;
}

function stepTask(state: GameState): void {
  const top = topTask(state);
  switch (top.kind) {
    case 'activation':
      stepActivation(state, top);
      return;
    case 'executeOrder':
      stepExecuteOrder(state, top);
      return;
    case 'move':
      stepMove(state, top);
      return;
    case 'attackOrder':
      stepAttackOrder(state, top);
      return;
    case 'attackAction':
      stepAttackAction(state, top);
      return;
    case 'attackRoll':
      stepAttackRoll(state, top);
      return;
    case 'injury':
      stepInjury(state, top);
      return;
    case 'triggerWindow':
      stepTriggerWindow(state, top);
      return;
    case 'bolasThrow':
      stepBolasThrow(state, top);
      return;
    case 'grappleOrder':
      stepGrappleOrder(state, top);
      return;
    case 'lootOrder':
      stepLootOrder(state, top);
      return;
    case 'giveOrder':
      stepGiveOrder(state, top);
      return;
  }
}

function beginNextActivation(state: GameState): void {
  const unacted = state.soldiers.filter((s) => s.alive && !s.actedThisRound);
  if (unacted.length === 0) {
    finishRound(state);
    return;
  }
  const p0 = unacted.filter((s) => s.owner === 0);
  const p1 = unacted.filter((s) => s.owner === 1);

  let chooser: PlayerId;
  let pool: SoldierState[];
  if (p0.length > 0 && p1.length > 0) {
    const value = rollValue(state, 2);
    chooser = value === 1 ? 0 : 1;
    pool = chooser === 0 ? p0 : p1;
    emit(state, {
      type: 'coinFlip',
      value,
      roll: value,
      chooser,
      text: `Turn coin: Player ${chooser + 1} chooses the next activation`,
    });
  } else {
    // D21: one side is exhausted; the other activates its soldiers without flipping.
    chooser = p0.length > 0 ? 0 : 1;
    pool = chooser === 0 ? p0 : p1;
    emit(state, {
      type: 'activationSkippedFlip',
      chooser,
      text: `Player ${chooser + 1} activates remaining soldiers without a flip`,
    });
  }
  // A single eligible soldier has nothing to choose: activate automatically.
  if (pool.length === 1) {
    startActivation(state, pool[0]!.id);
    return;
  }
  state.pending = { kind: 'activation', chooser, options: pool.map((s) => s.id) };
}

function startActivation(state: GameState, soldierId: string): void {
  const soldier = soldierById(state, soldierId);
  soldier.actedThisRound = true;
  state.activeSoldierId = soldierId;
  emit(state, {
    type: 'activationStart',
    soldierId,
    text: `${soldierLogLabel(soldier)} activates`,
  });

  // A melee grapple lasts until the start of the grappler's next turn (D17, D51).
  for (const victim of state.soldiers) {
    if (
      victim.alive &&
      victim.grapple &&
      victim.grapple.kind === 'melee' &&
      victim.grapple.grapplerId === soldierId
    ) {
      victim.grapple = null;
      emit(state, {
        type: 'grappleEnded',
        targetId: victim.id,
        soldierId,
        text: `${soldierLogLabel(victim)} is released from ${soldierLogLabel(soldier)}'s grapple`,
      });
    }
  }

  state.stack.push({
    kind: 'activation',
    soldierId,
    stage: 'init',
    queue: [],
    idx: 0,
  });
}

function stepActivation(state: GameState, task: ActivationTask): void {
  const soldier = soldierById(state, task.soldierId);

  switch (task.stage) {
    case 'init': {
      state.stack.pop();
      const orders = soldier.orders;
      if (!orders) {
        throw new Error(`No orders for ${soldier.id}`);
      }
      let pair: [Order, Order] = [orders[0], orders[1]];

      // Dazed swaps the pair on the soldier's next full activation (D27).
      const dazedIdx = soldier.injuries.findIndex(
        (c) => c.kind === 'dazed' && c.expiresRound === undefined,
      );
      if (dazedIdx >= 0) {
        pair = [pair[1], pair[0]];
        const card = soldier.injuries[dazedIdx]!;
        soldier.injuries[dazedIdx] = { ...card, expiresRound: state.round };
        soldier.orders = pair;
        emit(state, {
          type: 'dazedSwapped',
          soldierId: soldier.id,
          round: state.round,
          notable: true,
          text: `${soldierLogLabel(soldier)} is Dazed: the two orders are swapped`,
        });
      }

      const punctured = hasPuncturedOrgan(soldier);
      const choiceIsRedundant =
        punctured && ordersEquivalentForActivation(state, soldier, pair[0], pair[1]);
      const revealSummary = choiceIsRedundant
        ? [orderSummary(pair[0])]
        : pair.map(orderSummary);
      emit(state, {
        type: 'ordersRevealed',
        soldierId: soldier.id,
        orders: revealSummary,
        text: choiceIsRedundant
          ? `${soldierLogLabel(soldier)}: ${orderSummary(pair[0])}`
          : `${soldierLogLabel(soldier)}: ${orderSummary(pair[0])}, then ${orderSummary(pair[1])}`,
      });

      if (punctured) {
        // Equivalent orders (or two no-ops) leave nothing to choose.
        if (choiceIsRedundant) {
          state.stack.push({ ...task, stage: 'executing', queue: [0], idx: 0 });
        } else {
          state.stack.push({ ...task, stage: 'chooseOrder', queue: [], idx: 0 });
          state.pending = {
            kind: 'chooseOrder',
            chooser: soldier.owner,
            soldierId: soldier.id,
            options: [0, 1],
          };
        }
      } else {
        state.stack.push({ ...task, stage: 'executing', queue: [0, 1], idx: 0 });
      }
      return;
    }

    case 'chooseOrder':
      // Waiting for the chooseOrder decision.
      return;

    case 'executing': {
      state.stack.pop();
      if (!soldier.alive || task.idx >= task.queue.length) {
        state.stack.push({ ...task, stage: 'ending' });
        return;
      }
      const orderIndex = task.queue[task.idx]!;
      const order = soldier.orders![orderIndex]!;
      state.stack.push({ ...task, stage: 'afterOrder' });
      state.stack.push({ kind: 'executeOrder', soldierId: soldier.id, order, stage: 'init' });
      return;
    }

    case 'afterOrder': {
      state.stack.pop();
      if (!soldier.alive) {
        state.stack.push({ ...task, stage: 'ending' });
        return;
      }
      const nextIdx = task.idx + 1;
      if (nextIdx < task.queue.length) {
        state.stack.push({ ...task, stage: 'executing', idx: nextIdx });
      } else {
        state.stack.push({ ...task, stage: 'ending', idx: nextIdx });
      }
      return;
    }

    case 'ending': {
      state.stack.pop();
      if (!soldier.alive) {
        completeActivation(state, soldier);
        return;
      }
      if (isBleeding(soldier) && soldier.reactionAvailable && !hasConcussion(soldier)) {
        state.stack.push(task);
        state.pending = {
          kind: 'stopBleeding',
          chooser: soldier.owner,
          soldierId: soldier.id,
        };
        return;
      }
      finishActivation(state, soldier, task);
      return;
    }

    case 'bleeding': {
      // Resumed after the bleeding-tick InjuryTask finished.
      state.stack.pop();
      completeActivation(state, soldier);
      return;
    }
  }
}

/** End-of-activation step: one last Stop Bleeding chance, then the bleeding tick. */
function finishActivation(state: GameState, soldier: SoldierState, task: ActivationTask): void {
  if (!soldier.alive) {
    completeActivation(state, soldier);
    return;
  }
  if (
    isBleeding(soldier) &&
    soldier.bleedingFromRound !== null &&
    soldier.bleedingFromRound <= state.round
  ) {
    emit(state, {
      type: 'bleedingTick',
      soldierId: soldier.id,
      notable: true,
      text: `${soldierLogLabel(soldier)} takes a Bleeding card at the end of the activation`,
    });
    state.stack.push({ ...task, stage: 'bleeding' });
    state.stack.push({
      kind: 'injury',
      targetId: soldier.id,
      damageType: 'slashing',
      severity: Severity.Minor,
      stage: 'apply',
    });
    return;
  }
  completeActivation(state, soldier);
}

function completeActivation(state: GameState, soldier: SoldierState): void {
  emit(state, {
    type: 'activationEnd',
    soldierId: soldier.id,
    text: `${soldierLogLabel(soldier)} finishes activating`,
  });
  state.activeSoldierId = null;
}

/* ------------------------------------------------------------------ */
/* Round end / victory (D18)                                           */
/* ------------------------------------------------------------------ */

function finishRound(state: GameState): void {
  // Consumed Dazed cards expire at the end of the round of their swapped activation.
  for (const soldier of state.soldiers) {
    let changed = false;
    const kept: InjuryCard[] = [];
    for (const card of soldier.injuries) {
      if (
        card.kind === 'dazed' &&
        card.expiresRound !== undefined &&
        card.expiresRound <= state.round
      ) {
        changed = true;
        emit(state, {
          type: 'dazedExpired',
          soldierId: soldier.id,
          text: `${soldierLogLabel(soldier)}'s Dazed card expires`,
        });
      } else {
        kept.push(card);
      }
    }
    if (changed) soldier.injuries = kept;
  }

  const alive0 = livingSoldiers(state, 0);
  const alive1 = livingSoldiers(state, 1);
  if (alive0.length === 0 || alive1.length === 0) {
    state.phase = 'finished';
    state.activeSoldierId = null;
    if (alive0.length === 0 && alive1.length === 0) {
      state.winner = 'draw';
      emit(state, { type: 'gameOver', winner: 'draw', notable: true, text: 'Both armies are destroyed: draw' });
    } else {
      const winner: PlayerId = alive0.length === 0 ? 1 : 0;
      state.winner = winner;
      emit(state, {
        type: 'gameOver',
        winner,
        notable: true,
        text: `Player ${winner + 1} wins`,
      });
    }
    return;
  }

  state.round += 1;
  state.seed = hashSeed(state.seed);
  state.cursor = 0;
  state.phase = 'planning';
  state.locked = [false, false];
  state.activeSoldierId = null;
  for (const soldier of state.soldiers) {
    soldier.orders = null;
    if (soldier.alive) {
      soldier.actedThisRound = false;
      soldier.reactionAvailable = true;
      // Sticky stance carries over, minus preferences for gear no longer carried.
      soldier.stance = sanitizeStance(soldier.stance, soldier);
    }
  }
  emit(state, {
    type: 'roundStart',
    round: state.round,
    text: `Round ${state.round}: planning begins`,
  });
}

/* ------------------------------------------------------------------ */
/* Decision handlers                                                   */
/* ------------------------------------------------------------------ */

function applyActivation(
  state: GameState,
  pending: Extract<Prompt, { kind: 'activation' }>,
  decision: Extract<Decision, { kind: 'activation' }>,
): void {
  if (!pending.options.includes(decision.soldierId)) {
    throw new Error(`Soldier ${decision.soldierId} cannot be chosen to activate now`);
  }
  if (state.stack.length !== 0) {
    throw new Error('Activation decision while other tasks are still running');
  }
  const soldier = soldierById(state, decision.soldierId);
  if (!soldier.alive || soldier.actedThisRound) {
    throw new Error(`${soldier.name} cannot activate again`);
  }
  startActivation(state, decision.soldierId);
}

function applyChooseOrder(
  state: GameState,
  pending: Extract<Prompt, { kind: 'chooseOrder' }>,
  decision: Extract<Decision, { kind: 'chooseOrder' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'activation' || top.stage !== 'chooseOrder') {
    throw new Error('Order choice without a pending Punctured Organ choice');
  }
  if (!pending.options.includes(decision.orderIndex)) {
    throw new Error(`Illegal order index ${String(decision.orderIndex)}`);
  }
  state.stack.pop();
  state.stack.push({ ...top, queue: [decision.orderIndex], idx: 0, stage: 'executing' });
}

function applyStopBleeding(
  state: GameState,
  pending: Extract<Prompt, { kind: 'stopBleeding' }>,
  decision: Extract<Decision, { kind: 'stopBleeding' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'activation' || top.stage !== 'ending') {
    throw new Error('Stop Bleeding decision without a pending activation ending');
  }
  if (top.soldierId !== pending.soldierId) {
    throw new Error('Stop Bleeding decision does not match the activating soldier');
  }
  state.stack.pop();
  const soldier = soldierById(state, top.soldierId);
  if (decision.use && soldier.alive && isBleeding(soldier)) {
    soldier.reactionAvailable = false;
    soldier.bleedingFromRound = null;
    emit(state, {
      type: 'stopBleeding',
      soldierId: soldier.id,
      notable: true,
      text: `${soldierLogLabel(soldier)} stops bleeding`,
    });
  }
  finishActivation(state, soldier, { ...top, stage: 'ending' });
}

/** Answer the current prompt. Illegal decisions throw and leave the state untouched. */
export function decide(state: GameState, decision: Decision): GameState {
  const pending = state.pending;
  if (!pending) {
    throw new Error('There is no pending prompt to answer');
  }
  if (pending.kind !== decision.kind) {
    throw new Error(`Decision ${decision.kind} does not match pending prompt ${pending.kind}`);
  }
  state.pending = null;

  try {
    switch (pending.kind) {
      case 'activation':
        applyActivation(state, pending, decision as Extract<Decision, { kind: 'activation' }>);
        break;
      case 'chooseOrder':
        applyChooseOrder(state, pending, decision as Extract<Decision, { kind: 'chooseOrder' }>);
        break;
      case 'stopBleeding':
        applyStopBleeding(state, pending, decision as Extract<Decision, { kind: 'stopBleeding' }>);
        break;
      case 'attack':
        applyAttackDecision(state, pending, decision as Extract<Decision, { kind: 'attack' }>);
        break;
      case 'severedArm':
        applySeveredArmDecision(state, pending, decision as Extract<Decision, { kind: 'severedArm' }>);
        break;
      case 'grapple':
        applyGrappleDecision(state, pending, decision as Extract<Decision, { kind: 'grapple' }>);
        break;
      case 'loot':
        applyLootDecision(state, pending, decision as Extract<Decision, { kind: 'loot' }>);
        break;
      case 'give':
        applyGiveDecision(state, pending, decision as Extract<Decision, { kind: 'give' }>);
        break;
      case 'receiveGive':
        applyReceiveGiveDecision(state, pending, decision as Extract<Decision, { kind: 'receiveGive' }>);
        break;
    }
  } catch (error) {
    // Illegal decisions should leave the prompt in place so the caller can retry.
    state.pending = pending;
    throw error;
  }
  run(state);
  return state;
}

/** The prompt awaiting an answer, or null. */
export function currentPrompt(state: GameState): Prompt | null {
  return state.pending;
}

export type { GameEvent, GameState, Order, Prompt, Task };
