import {
  attackOptionsForAction,
  canSee,
  coordOf,
  distance,
  encumbranceLevel,
  grappleOptionsFor,
  hasPuncturedOrgan,
  itemName,
  livingSoldiers,
  lootOptionsFor,
  reactionOptionsFor,
  soldierById,
  type Decision,
  type Direction,
  type GameState,
  type Item,
  type Order,
  type Prompt,
  type SoldierState,
} from '@arena/engine';
import {
  expectedIncomingHarm,
  expectedStrikeValue,
  incomingAttack,
  itemValue,
  scoreAttackOption,
  soldierThreat,
  targetPriority,
} from './evaluate';

const DIRECTION_VECTORS: Record<Direction, { readonly col: number; readonly level: number }> = {
  0: { col: 0, level: -2 },
  1: { col: 1, level: -1 },
  2: { col: 1, level: 1 },
  3: { col: 0, level: 2 },
  4: { col: -1, level: 1 },
  5: { col: -1, level: -1 },
};

function enemiesOf(state: GameState, owner: 0 | 1): SoldierState[] {
  return livingSoldiers(state).filter((s) => s.owner !== owner);
}

function nearestEnemyDistance(state: GameState, tile: number, owner: 0 | 1): number {
  let best = Number.POSITIVE_INFINITY;
  for (const enemy of enemiesOf(state, owner)) {
    best = Math.min(best, distance(tile as Parameters<typeof distance>[0], enemy.tile));
  }
  return Number.isFinite(best) ? best : 0;
}

/* ------------------------------------------------------------------ */
/* Activation and order choice                                         */
/* ------------------------------------------------------------------ */

function orderKindPriority(order: Order): number {
  switch (order.kind) {
    case 'attack':
      return 2.2;
    case 'grapple':
      return 2.0;
    case 'breakFree':
      return 1.4;
    case 'move':
      return 1.2;
    case 'loot':
      return 0.7;
    case 'give':
      return 0.4;
    case 'switch':
      return 0.4;
    case 'doNothing':
      return -0.8;
  }
}

function activationScore(state: GameState, soldier: SoldierState): number {
  const orders = soldier.orders ?? [];
  let score = orders.reduce((sum, order) => sum + orderKindPriority(order), 0);
  if (orders.length === 2 && orders[0]!.kind === 'doNothing' && orders[1]!.kind === 'doNothing') {
    score -= 2;
  }
  if (soldier.grapple) score += 0.4;
  if (soldier.bleedingFromRound !== null) score -= 0.3;
  score += soldierThreat(soldier) * 0.05;
  return score;
}

function answerActivation(
  state: GameState,
  prompt: Extract<Prompt, { kind: 'activation' }>,
): Decision {
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const id of prompt.options) {
    const soldier = soldierById(state, id);
    const score = activationScore(state, soldier);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return { kind: 'activation', soldierId: best };
}

function bestAttackScore(state: GameState, soldier: SoldierState): number {
  let best = 0;
  for (const option of attackOptionsForAction(state, soldier)) {
    best = Math.max(best, scoreAttackOption(state, soldier, option));
  }
  return best;
}

function orderUtility(state: GameState, soldier: SoldierState, order: Order): number {
  switch (order.kind) {
    case 'attack':
      return bestAttackScore(state, soldier);
    case 'grapple': {
      let best = 0;
      for (const option of grappleOptionsFor(state, soldier)) {
        const target = soldierById(state, option.targetId);
        const hitChance = Math.max(0, 4 - option.blockers.length) / 4;
        let value = targetPriority(target) * (option.mode === 'melee' ? 1.0 : 0.85) * hitChance;
        for (const blockerId of option.blockers) {
          const blocker = soldierById(state, blockerId);
          if (blocker.owner === soldier.owner) value -= 0.5;
        }
        best = Math.max(best, value);
      }
      return best;
    }
    case 'move':
      return soldier.grapple ? 0 : 1.0;
    case 'breakFree':
      return soldier.grapple ? 5 : 0;
    case 'loot':
      return lootOptionsFor(state, soldier).length > 0 ? 1.2 : 0;
    case 'give':
      return 0.4;
    case 'switch':
      return 0.4;
    case 'doNothing':
      return 0;
  }
}

function answerChooseOrder(
  state: GameState,
  prompt: Extract<Prompt, { kind: 'chooseOrder' }>,
): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  const orders = soldier.orders;
  let bestIndex: 0 | 1 = prompt.options[0];
  if (orders) {
    const [first, second] = prompt.options;
    const firstValue = orderUtility(state, soldier, orders[first]);
    const secondValue = orderUtility(state, soldier, orders[second]);
    bestIndex = secondValue > firstValue + 1e-9 ? second : first;
  }
  return { kind: 'chooseOrder', orderIndex: bestIndex };
}

/* ------------------------------------------------------------------ */
/* Movement                                                            */
/* ------------------------------------------------------------------ */

function scorePath(
  state: GameState,
  soldier: SoldierState,
  option: { readonly steps: readonly number[]; readonly endTile: number },
): number {
  let risk = 0;
  let prev = soldier.tile;
  for (const next of option.steps) {
    if (next === prev) continue;
    for (const reaction of reactionOptionsFor(
      state,
      soldier,
      prev,
      next as Parameters<typeof distance>[0],
    )) {
      const reactor = soldierById(state, reaction.reactorId);
      risk += expectedStrikeValue(reactor, soldier, reaction.option.profile) * 0.55;
    }
    prev = next as typeof prev;
  }
  const towardEnemy = nearestEnemyDistance(state, option.endTile, soldier.owner);
  return -risk - option.steps.length * 0.4 - towardEnemy * 0.06;
}

function answerPath(state: GameState, prompt: Extract<Prompt, { kind: 'path' }>): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    const score = scorePath(state, soldier, option);
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'path', steps: [...best.steps] };
}

function scoreFacing(state: GameState, soldier: SoldierState, direction: Direction): number {
  const here = coordOf(soldier.tile);
  const vec = DIRECTION_VECTORS[direction];
  const vecLength = Math.hypot(vec.col, vec.level) || 1;
  let score = 0;
  for (const enemy of enemiesOf(state, soldier.owner)) {
    const priority = targetPriority(enemy);
    if (canSee(soldier.tile, direction, enemy.tile, soldier.blindness)) {
      score += 3 * priority;
    }
    const there = coordOf(enemy.tile);
    const dc = there.col - here.col;
    const dl = there.level - here.level;
    const length = Math.hypot(dc, dl) || 1;
    score += 0.25 * priority * ((dc * vec.col + dl * vec.level) / (length * vecLength));
  }
  return score;
}

function answerFacing(state: GameState, prompt: Extract<Prompt, { kind: 'facing' }>): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const direction of prompt.options) {
    const score = scoreFacing(state, soldier, direction);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = direction;
    }
  }
  return { kind: 'facing', direction: best };
}

/* ------------------------------------------------------------------ */
/* Attacks, defenses, reactions                                        */
/* ------------------------------------------------------------------ */

function answerAttack(state: GameState, prompt: Extract<Prompt, { kind: 'attack' }>): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    const score = scoreAttackOption(state, soldier, option);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'attack', optionId: best.id };
}

function answerDefense(state: GameState, prompt: Extract<Prompt, { kind: 'defense' }>): Decision {
  const defender = soldierById(state, prompt.defenderId);
  const incoming = incomingAttack(state);
  const risk = incoming ? expectedIncomingHarm(state, defender, incoming) : 2;
  let bestValue = 0.55; // the bar for spending the one reaction this round
  let decision: Extract<Decision, { kind: 'defense' }> = { kind: 'defense', reaction: 'none' };

  for (const option of prompt.options) {
    if (option.reaction === 'none') continue;
    if (option.reaction === 'dodge') {
      const chance = Math.max(0, 4 - encumbranceLevel(defender)) / 4;
      const value = risk * chance - 0.15;
      if (value > bestValue + 1e-9) {
        bestValue = value;
        decision = { kind: 'defense', reaction: 'dodge' };
      }
    } else if (option.reaction === 'parry' && option.itemUid) {
      const item = defender.held.find((i) => i.uid === option.itemUid);
      if (!item) continue;
      // Parry always works but consumes durability; fragile items are precious.
      const cost = item.hp === null ? 0.1 : 2.4 / Math.max(1, item.hp) + 0.2;
      const value = risk - cost;
      if (value > bestValue + 1e-9) {
        bestValue = value;
        decision = { kind: 'defense', reaction: 'parry', itemUid: option.itemUid };
      }
    }
  }
  return decision;
}

function answerReaction(state: GameState, prompt: Extract<Prompt, { kind: 'reaction' }>): Decision {
  let bestId: string | null = null;
  let bestValue = 0.6;
  for (const choice of prompt.options) {
    if (choice.decline || !choice.option || !choice.reactorId) continue;
    const reactor = soldierById(state, choice.reactorId);
    const option = choice.option;
    let value = 0;
    for (const targetId of option.targets) {
      const target = soldierById(state, targetId);
      if (!target.alive) continue;
      value += expectedStrikeValue(reactor, target, option.profile);
    }
    if (option.profile.damagesWeapon) {
      const item = reactor.held.find((i) => i.uid === option.profile.weaponUid);
      if (item) {
        // Breaking a weapon that still has a job to do (a bow with arrows
        // left) costs its value plus the attacks it will no longer make.
        const breaks = (item.hp ?? 0) <= 1;
        const hasWork = item.id === 'longbow' && reactor.ammo.arrow > 0;
        value -= breaks ? itemValue(item, reactor.ammo.arrow) + (hasWork ? 2.5 : 0.5) : 0.5;
      }
    }
    if (value > bestValue + 1e-9) {
      bestValue = value;
      bestId = choice.id;
    }
  }
  if (bestId === null) {
    const decline = prompt.options.find((o) => o.decline);
    bestId = decline?.id ?? 'decline';
  }
  return { kind: 'reaction', optionId: bestId };
}

function answerSeveredArm(
  state: GameState,
  prompt: Extract<Prompt, { kind: 'severedArm' }>,
): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    let score: number;
    if (option.dropUid === null && option.releaseGrappleVictimId === undefined) {
      score = 100; // losing an empty arm costs nothing
    } else if (option.releaseGrappleVictimId !== undefined) {
      score = 60; // keep the weapon, let the victim go
    } else {
      const item = soldier.held.find((i) => i.uid === option.dropUid);
      score = 10 - (item ? itemValue(item, soldier.ammo.arrow) : 0);
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'severedArm', optionId: best.id };
}

/* ------------------------------------------------------------------ */
/* Grapple, loot, give                                                 */
/* ------------------------------------------------------------------ */

function answerGrapple(state: GameState, prompt: Extract<Prompt, { kind: 'grapple' }>): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    const target = soldierById(state, option.targetId);
    let score: number;
    if (option.mode === 'melee') {
      const dangerous = target.held.some((i) => i.kind === 'weapon') ? 1.15 : 0.8;
      score = targetPriority(target) * dangerous;
    } else {
      const blockers = option.blockers.map((id) => soldierById(state, id));
      const hitChance = Math.max(0, 4 - blockers.length) / 4;
      score = targetPriority(target) * 0.9 * hitChance;
      for (const blocker of blockers) {
        if (blocker.owner === soldier.owner) score -= 0.6;
      }
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'grapple', optionId: best.id };
}

function findItemForLoot(
  state: GameState,
  option: Extract<Prompt, { kind: 'loot' }>['options'][number],
): Item | undefined {
  const source = option.source;
  if (source.kind === 'groundItem') {
    return state.groundItems.find((g) => g.item.uid === source.itemUid)?.item;
  }
  if (source.kind === 'corpseItem') {
    const corpse = soldierById(state, source.corpseId);
    return [...corpse.held, ...corpse.stowed].find((i) => i.uid === source.itemUid);
  }
  return undefined;
}

function answerLoot(state: GameState, prompt: Extract<Prompt, { kind: 'loot' }>): Decision {
  const soldier = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    let score = 0;
    if (option.source.kind === 'corpseAmmo') {
      const corpse = soldierById(state, option.source.corpseId);
      const ammoType = option.source.ammo;
      const count = corpse.ammo[ammoType];
      const canUse = soldier.held.some(
        (i) =>
          i.kind === 'weapon' &&
          ((i.id === 'longbow' && ammoType === 'arrow') ||
            (i.id === 'sling' && ammoType === 'bullet')),
      );
      score = count * (canUse ? 0.5 : 0.28);
    } else {
      const item = findItemForLoot(state, option);
      if (item) {
        score = itemValue(item, soldier.ammo.arrow);
        if (option.place === 'draw') score += 0.4;
        const alreadyHas = [...soldier.held, ...soldier.stowed].some(
          (i) => i.kind === item.kind && i.id === item.id,
        );
        if (alreadyHas) score -= 0.8;
      }
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'loot', optionId: best.id };
}

function answerGive(state: GameState, prompt: Extract<Prompt, { kind: 'give' }>): Decision {
  const giver = soldierById(state, prompt.soldierId);
  let best = prompt.options[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const option of prompt.options) {
    const receiver = soldierById(state, option.targetId);
    let score = 0;
    if (option.ammo) {
      const { type, amount } = option.ammo;
      const needsAmmo = receiver.held.some(
        (i) =>
          i.kind === 'weapon' &&
          ((i.id === 'longbow' && type === 'arrow') || (i.id === 'sling' && type === 'bullet')),
      );
      score = needsAmmo ? 2.2 - amount * 0.04 : 0.05;
    } else if (option.itemUid) {
      const item = [...giver.held, ...giver.stowed].find((i) => i.uid === option.itemUid);
      if (!item) continue;
      const receiverArmed = receiver.held.some((i) => i.kind === 'weapon');
      score = receiverArmed ? 0.35 : 2.6;
      const giverWeapons = [...giver.held, ...giver.stowed].filter((i) => i.kind === 'weapon');
      if (item.kind === 'weapon' && giverWeapons.length <= 1) score -= 2;
      if (item.kind === 'weapon') score += itemValue(item, giver.ammo.arrow) * 0.1;
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = option;
    }
  }
  return { kind: 'give', optionId: best.id };
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

/** Decide any engine prompt for the AI seat. Deterministic and side-effect free. */
export function answerPrompt(state: GameState, prompt: Prompt): Decision {
  switch (prompt.kind) {
    case 'activation':
      return answerActivation(state, prompt);
    case 'chooseOrder':
      return answerChooseOrder(state, prompt);
    case 'beforeOrder':
      return { kind: 'beforeOrder', choice: 'continue' };
    case 'stopBleeding':
      return { kind: 'stopBleeding', use: true };
    case 'path':
      return answerPath(state, prompt);
    case 'facing':
      return answerFacing(state, prompt);
    case 'attack':
      return answerAttack(state, prompt);
    case 'defense':
      return answerDefense(state, prompt);
    case 'severedArm':
      return answerSeveredArm(state, prompt);
    case 'reaction':
      return answerReaction(state, prompt);
    case 'grapple':
      return answerGrapple(state, prompt);
    case 'loot':
      return answerLoot(state, prompt);
    case 'give':
      return answerGive(state, prompt);
    case 'receiveGive':
      return {
        kind: 'receiveGive',
        choice: prompt.options.includes('draw') ? 'draw' : 'stow',
      };
  }
}

export { hasPuncturedOrgan, itemName, itemValue };
