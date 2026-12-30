import { AMMO } from './data/tools';
import { fitsInHands, itemName, type Item } from './inventory';
import { preferHeldShield, type Order } from './orders';
import { emit, pickBlockerVariant, placeReceivedItem, topTask } from './runtime';
import {
  giveOptionsFor,
  grappleOptionsFor,
  lootOptionsFor,
} from './selectors';
import {
  freeHands,
  itemInStowed,
  removeFromAnywhere,
  removeFromHeld,
  removeFromStowed,
  soldierById,
  soldierLogLabel,
} from './soldier';
import type {
  Decision,
  ExecuteOrderTask,
  GameState,
  GiveOption,
  GiveOrderTask,
  GrappleOption,
  GrappleOrderTask,
  LootOption,
  LootOrderTask,
  Prompt,
  SoldierState,
} from './types';

/* ------------------------------------------------------------------ */
/* Order dispatch                                                      */
/* ------------------------------------------------------------------ */

export function stepExecuteOrder(state: GameState, task: ExecuteOrderTask): void {
  state.stack.pop();
  const soldier = soldierById(state, task.soldierId);
  if (!soldier.alive) return;
  const order = task.order;
  switch (order.kind) {
    case 'move':
      state.stack.push({
        kind: 'move',
        soldierId: soldier.id,
        destination: order.tile,
        facing: order.facing ?? soldier.facing,
        stage: 'walking',
        steps: [...(order.path ?? [])],
        index: 0,
        nextTile: null,
      });
      return;
    case 'attack':
      state.stack.push({ kind: 'attackOrder', soldierId: soldier.id, stage: 'choose' });
      return;
    case 'grapple':
      state.stack.push({ kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' });
      return;
    case 'loot':
      state.stack.push({ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' });
      return;
    case 'give':
      state.stack.push({ kind: 'giveOrder', soldierId: soldier.id, stage: 'choose' });
      return;
    case 'breakFree':
      resolveBreakFree(state, soldier);
      return;
    case 'switch':
      resolveSwitch(state, soldier, order);
      return;
  }
}

/* ------------------------------------------------------------------ */
/* Break Free                                                          */
/* ------------------------------------------------------------------ */

function resolveBreakFree(state: GameState, soldier: SoldierState): void {
  const grapple = soldier.grapple;
  if (!grapple) {
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} is not grappled`,
    });
    return;
  }
  soldier.grapple = null;
  if (grapple.kind === 'bolas') {
    state.groundItems.push({ tile: soldier.tile, item: grapple.bolas });
    emit(state, {
      type: 'brokeFree',
      soldierId: soldier.id,
      tile: soldier.tile,
      text: `${soldierLogLabel(soldier)} breaks free; the bolas drop on the tile`,
      notable: true,
    });
  } else {
    emit(state, {
      type: 'brokeFree',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} breaks free of the grapple`,
      notable: true,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Switch Equipment                                                    */
/* ------------------------------------------------------------------ */

function resolveSwitch(
  state: GameState,
  soldier: SoldierState,
  order: Extract<Order, { kind: 'switch' }>,
): void {
  let stowedUid: string | null = null;
  let drawnUid: string | null = null;
  let stowFailed = false;
  let drawFailed = false;
  const failures: string[] = [];

  if (order.stow !== undefined) {
    const item = removeFromHeld(soldier, order.stow);
    if (item) {
      soldier.stowed.push(item);
      stowedUid = item.uid;
    } else {
      stowFailed = true;
      failures.push('cannot stow an item they no longer hold');
    }
  }
  if (order.draw !== undefined) {
    const item = itemInStowed(soldier, order.draw);
    if (!item) {
      drawFailed = true;
      failures.push('cannot draw an item that is not stowed');
    } else if (fitsInHands(soldier.held, item, freeHands(state, soldier))) {
      removeFromStowed(soldier, order.draw);
      soldier.held.push(item);
      preferHeldShield(soldier, item);
      drawnUid = item.uid;
    } else {
      drawFailed = true;
      failures.push(`does not have the hands free to draw ${itemName(item)}`);
    }
  }
  const failedParts = [
    ...(stowFailed ? ['stow failed'] : []),
    ...(drawFailed ? ['draw failed'] : []),
  ];
  if (stowedUid !== null || drawnUid !== null) {
    const failureSuffix = failedParts.length > 0 ? ` — ${failedParts.join(' and ')}` : '';
    emit(state, {
      type: 'switchEquipment',
      soldierId: soldier.id,
      stowed: stowedUid,
      drawn: drawnUid,
      text: `${soldierLogLabel(soldier)} switches equipment${stowedUid ? ' (stows)' : ''}${
        drawnUid ? ' (draws)' : ''
      }${failureSuffix}`,
    });
  } else if (failures.length > 0) {
    emit(state, {
      type: 'switchFailed',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} cannot switch equipment: ${failures.join('; ')}`,
    });
  } else {
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} switches nothing`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Grapple order                                                       */
/* ------------------------------------------------------------------ */

export function stepGrappleOrder(state: GameState, task: GrappleOrderTask): void {
  const soldier = soldierById(state, task.soldierId);
  const options = grappleOptionsFor(state, soldier);
  if (options.length === 0) {
    state.stack.pop();
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} has no legal grapple`,
    });
    return;
  }
  if (options.length === 1) {
    state.stack.pop();
    chooseGrapple(state, soldier, options[0]!);
    return;
  }
  state.pending = {
    kind: 'grapple',
    chooser: soldier.owner,
    soldierId: soldier.id,
    options,
  };
}

function chooseGrapple(state: GameState, soldier: SoldierState, option: GrappleOption): void {
  if (option.mode === 'melee') {
    const target = soldierById(state, option.targetId);
    target.grapple = { kind: 'melee', grapplerId: soldier.id };
    emit(state, {
      type: 'grappled',
      soldierId: soldier.id,
      targetId: target.id,
      mode: 'melee',
      notable: true,
      text: `${soldierLogLabel(soldier)} grapples ${soldierLogLabel(target)}`,
    });
    return;
  }
  const item = option.itemUid ? removeFromHeld(soldier, option.itemUid) : null;
  if (!item) {
    throw new Error('Bolas option has no held bolas');
  }
  state.stack.push({
    kind: 'bolasThrow',
    throwerId: soldier.id,
    intendedTargetId: option.targetId,
    blockers: pickBlockerVariant(state, option.blockerVariants),
    bolas: item,
  });
}

export function applyGrappleDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'grapple' }>,
  decision: Extract<Decision, { kind: 'grapple' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'grappleOrder') {
    throw new Error('Grapple decision without a pending Grapple order');
  }
  const option = pending.options.find((o) => o.id === decision.optionId);
  if (!option) {
    throw new Error(`Unknown grapple option ${decision.optionId}`);
  }
  const soldier = soldierById(state, top.soldierId);
  state.stack.pop();
  chooseGrapple(state, soldier, option);
}

/* ------------------------------------------------------------------ */
/* Loot order                                                          */
/* ------------------------------------------------------------------ */

export function stepLootOrder(state: GameState, task: LootOrderTask): void {
  const soldier = soldierById(state, task.soldierId);
  const options = lootOptionsFor(state, soldier);
  if (options.length === 0) {
    state.stack.pop();
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} has nothing to loot`,
    });
    return;
  }
  if (options.length === 1) {
    state.stack.pop();
    chooseLoot(state, soldier, options[0]!);
    return;
  }
  state.pending = {
    kind: 'loot',
    chooser: soldier.owner,
    soldierId: soldier.id,
    options,
  };
}

function chooseLoot(state: GameState, soldier: SoldierState, option: LootOption): void {
  const source = option.source;
  if (source.kind === 'corpseAmmo') {
    const corpse = soldierById(state, source.corpseId);
    const count = corpse.ammo[source.ammo];
    if (count <= 0) {
      emit(state, {
        type: 'orderWasted',
        soldierId: soldier.id,
        text: 'No ammunition left to loot',
      });
      return;
    }
    corpse.ammo[source.ammo] = 0;
    soldier.ammo[source.ammo] += count;
    emit(state, {
      type: 'looted',
      soldierId: soldier.id,
      targetId: corpse.id,
      ammo: source.ammo,
      amount: count,
      notable: true,
      text: `${soldierLogLabel(soldier)} loots ${count} ${AMMO[source.ammo].name} from ${soldierLogLabel(corpse)}`,
    });
    return;
  }

  let item: Item | null = null;
  let from = '';
  if (source.kind === 'corpseItem') {
    const corpse = soldierById(state, source.corpseId);
    item = removeFromAnywhere(corpse, source.itemUid);
    from = `from ${soldierLogLabel(corpse)}`;
  } else {
    const idx = state.groundItems.findIndex((g) => g.item.uid === source.itemUid);
    if (idx >= 0) {
      item = state.groundItems.splice(idx, 1)[0]!.item;
    }
    from = 'from the ground';
  }
  if (!item) {
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: 'Nothing left to loot',
    });
    return;
  }
  const placed = placeReceivedItem(state, soldier, item, option.place === 'draw' ? 'draw' : 'stow');
  emit(state, {
    type: 'looted',
    soldierId: soldier.id,
    item: item.uid,
    itemName: itemName(item),
    placed,
    notable: true,
    text: `${soldierLogLabel(soldier)} loots ${itemName(item)} ${from} (${placed})`,
  });
}

export function applyLootDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'loot' }>,
  decision: Extract<Decision, { kind: 'loot' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'lootOrder') {
    throw new Error('Loot decision without a pending Loot order');
  }
  const option = pending.options.find((o) => o.id === decision.optionId);
  if (!option) {
    throw new Error(`Unknown loot option ${decision.optionId}`);
  }
  const soldier = soldierById(state, top.soldierId);
  state.stack.pop();
  chooseLoot(state, soldier, option);
}

/* ------------------------------------------------------------------ */
/* Give order                                                          */
/* ------------------------------------------------------------------ */

export function stepGiveOrder(state: GameState, task: GiveOrderTask): void {
  if (task.stage !== 'choose') {
    // 'receive' waits for the receiver's decision.
    return;
  }
  const soldier = soldierById(state, task.soldierId);
  const options = giveOptionsFor(state, soldier);
  if (options.length === 0) {
    state.stack.pop();
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} has nothing to give`,
    });
    return;
  }
  if (options.length === 1 && (options[0]!.ammo === null || options[0]!.ammo.max === 1)) {
    state.stack.pop();
    chooseGive(state, soldier, options[0]!);
    return;
  }
  state.pending = {
    kind: 'give',
    chooser: soldier.owner,
    soldierId: soldier.id,
    options,
  };
}

function chooseGive(
  state: GameState,
  giver: SoldierState,
  option: GiveOption,
  amount?: number,
): void {
  const receiver = soldierById(state, option.targetId);
  if (!receiver.alive) {
    emit(state, {
      type: 'orderWasted',
      soldierId: giver.id,
      text: `${soldierLogLabel(receiver)} is no longer there to receive anything`,
    });
    return;
  }

  if (option.ammo) {
    const { type, max } = option.ammo;
    const available = giver.ammo[type];
    const requested = amount ?? max;
    const moved = Math.min(requested, max, available);
    if (moved <= 0) return;
    giver.ammo[type] = available - moved;
    receiver.ammo[type] += moved;
    emit(state, {
      type: 'gave',
      soldierId: giver.id,
      targetId: receiver.id,
      ammo: type,
      amount: moved,
      text: `${soldierLogLabel(giver)} gives ${moved} ${AMMO[type].name} to ${soldierLogLabel(receiver)}`,
    });
    return;
  }

  if (!option.itemUid) return;
  const item = removeFromAnywhere(giver, option.itemUid);
  if (!item) {
    emit(state, {
      type: 'orderWasted',
      soldierId: giver.id,
      text: `${soldierLogLabel(giver)} no longer has that item`,
    });
    return;
  }
  const canDraw = fitsInHands(receiver.held, item, freeHands(state, receiver));
  if (canDraw) {
    state.stack.push({
      kind: 'giveOrder',
      soldierId: giver.id,
      stage: 'receive',
      receiverId: receiver.id,
      itemUid: item.uid,
      item,
    });
    state.pending = {
      kind: 'receiveGive',
      chooser: receiver.owner,
      receiverId: receiver.id,
      giverId: giver.id,
      itemName: itemName(item),
      options: ['stow', 'draw'],
    };
    return;
  }
  receiver.stowed.push(item);
  emit(state, {
    type: 'gave',
    soldierId: giver.id,
    targetId: receiver.id,
    item: item.uid,
    itemName: itemName(item),
    placed: 'stow',
    text: `${soldierLogLabel(giver)} gives ${itemName(item)} to ${soldierLogLabel(receiver)} (stowed)`,
  });
}

export function applyGiveDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'give' }>,
  decision: Extract<Decision, { kind: 'give' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'giveOrder' || top.stage !== 'choose') {
    throw new Error('Give decision without a pending Give order');
  }
  const option = pending.options.find((o) => o.id === decision.optionId);
  if (!option) {
    throw new Error(`Unknown give option ${decision.optionId}`);
  }
  if (option.ammo !== null) {
    const amount = decision.amount ?? option.ammo.max;
    if (!Number.isInteger(amount) || amount < 1 || amount > option.ammo.max) {
      throw new Error(`Illegal give amount ${String(decision.amount)} (expected 1..${option.ammo.max})`);
    }
  }
  const giver = soldierById(state, top.soldierId);
  state.stack.pop();
  chooseGive(state, giver, option, decision.amount);
}

export function applyReceiveGiveDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'receiveGive' }>,
  decision: Extract<Decision, { kind: 'receiveGive' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'giveOrder' || top.stage !== 'receive') {
    throw new Error('Receive Give decision without a pending transfer');
  }
  if (!pending.options.includes(decision.choice)) {
    throw new Error(`Illegal Give choice ${decision.choice}`);
  }
  state.stack.pop();
  const receiver = soldierById(state, top.receiverId!);
  const item = top.item!;
  const giver = soldierById(state, pending.giverId);
  if (!receiver.alive) {
    state.groundItems.push({ tile: receiver.tile, item });
    emit(state, {
      type: 'gave',
      soldierId: giver.id,
      targetId: receiver.id,
      item: item.uid,
      itemName: itemName(item),
      placed: 'ground',
      text: `${itemName(item)} falls beside ${soldierLogLabel(receiver)}`,
    });
    return;
  }
  const placed = placeReceivedItem(state, receiver, item, decision.choice);
  emit(state, {
    type: 'gave',
    soldierId: giver.id,
    targetId: receiver.id,
    item: item.uid,
    itemName: itemName(item),
    placed,
    text: `${soldierLogLabel(giver)} gives ${itemName(item)} to ${soldierLogLabel(receiver)} (${placed})`,
  });
}
