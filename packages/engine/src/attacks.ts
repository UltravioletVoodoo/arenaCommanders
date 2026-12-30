import { canSee } from './board';
import { resolveAttack } from './combat/attack';
import { SEVERITY_NAMES, Severity } from './combat/severity';
import { ARMOR } from './data/armor';
import { WEAPONS } from './data/weapons';
import { armLayout } from './hands';
import { INJURY_DEFS, injuryKindFor } from './injuries';
import {
  FIST_WEAPON_ID,
  armorDamageTypeFor,
  damageItem,
  itemName,
  resolveProfileForArmor,
  type Item,
} from './inventory';
import { emit, finishThrown, killSoldier, pickBlockerVariant, rollValue, topTask } from './runtime';
import { attackOptionsForAction, isDefensePreferenceLegal } from './selectors';
import {
  dodgeSucceeds,
  hasConcussion,
  isAttackMiss,
  isDeadlyInjuryTotal,
  removeFromHeld,
  soldierById,
  soldierLogLabel,
} from './soldier';
import type {
  AttackActionTask,
  AttackOption,
  AttackOrderTask,
  AttackRollTask,
  Decision,
  DefensePreference,
  GameState,
  InjuryCard,
  InjuryTask,
  Prompt,
  SeveredArmPrompt,
  SoldierState,
} from './types';

/* ------------------------------------------------------------------ */
/* Attack order: choose the attack option                              */
/* ------------------------------------------------------------------ */

function startAttackAction(
  state: GameState,
  attackerId: string,
  option: AttackOption,
  isReaction: boolean,
  reactorId?: string,
): void {
  const task: AttackActionTask = {
    kind: 'attackAction',
    attackerId,
    profile: option.profile,
    targets: [...option.targets],
    blockers: pickBlockerVariant(state, option.blockerVariants),
    isReaction,
    stage: 'ready',
    index: 0,
    ...(reactorId !== undefined ? { reactorId } : {}),
  };
  state.stack.push(task);
}

export function stepAttackOrder(state: GameState, task: AttackOrderTask): void {
  const soldier = soldierById(state, task.soldierId);
  const options = attackOptionsForAction(state, soldier);
  if (options.length === 0) {
    state.stack.pop();
    emit(state, {
      type: 'orderWasted',
      soldierId: soldier.id,
      text: `${soldierLogLabel(soldier)} has no legal attack`,
    });
    return;
  }
  // Only one legal attack option leaves nothing to choose. Multiple options
  // against the same target (weapon/mode) are still a choice; equal firing
  // lines are collapsed and chosen randomly when the action starts (D75).
  if (options.length === 1) {
    state.stack.pop();
    startAttackAction(state, soldier.id, options[0]!, false);
    return;
  }
  state.pending = {
    kind: 'attack',
    chooser: soldier.owner,
    soldierId: soldier.id,
    options,
  };
}

export function applyAttackDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'attack' }>,
  decision: Extract<Decision, { kind: 'attack' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'attackOrder' || top.stage !== 'choose') {
    throw new Error('Attack decision without a pending Attack order');
  }
  if (top.soldierId !== pending.soldierId) {
    throw new Error('Attack decision does not match the acting soldier');
  }
  const option = pending.options.find((o) => o.id === decision.optionId);
  if (!option) {
    throw new Error(`Unknown attack option ${decision.optionId}`);
  }
  const soldier = soldierById(state, top.soldierId);
  if (!soldier.alive) {
    state.stack.pop();
    return;
  }
  state.stack.pop();
  startAttackAction(state, soldier.id, option, false);
}

/* ------------------------------------------------------------------ */
/* Attack action: one Attack order or reaction, one or two attacks     */
/* ------------------------------------------------------------------ */

export function stepAttackAction(state: GameState, task: AttackActionTask): void {
  switch (task.stage) {
    case 'ready': {
      state.stack.pop();
      const attacker = soldierById(state, task.attackerId);
      if (!attacker.alive) return;
      if (task.index >= task.targets.length) return;

      let thrownItem: Item | null = null;
      if (task.index === 0) {
        // Improvised weapon: the weapon loses 1 HP as if it had parried.
        if (task.profile.damagesWeapon) {
          const weapon = attacker.held.find((i) => i.uid === task.profile.weaponUid);
          if (weapon) {
            const result = damageItem(weapon, 1);
            emit(state, {
              type: 'itemDamaged',
              soldierId: attacker.id,
              item: weapon.uid,
              hpBefore: result.hpBefore,
              hpAfter: result.hpAfter,
              destroyed: result.destroyed,
              text: `${itemName(weapon)} takes 1 damage${result.destroyed ? ' and is destroyed' : ''}`,
            });
            if (result.destroyed) {
              removeFromHeld(attacker, weapon.uid);
              emit(state, {
                type: 'itemDestroyed',
                soldierId: attacker.id,
                item: weapon.uid,
                text: `${itemName(weapon)} is destroyed`,
                notable: true,
              });
            } else if (result.item) {
              const idx = attacker.held.findIndex((i) => i.uid === weapon.uid);
              if (idx >= 0) attacker.held[idx] = result.item;
            }
          }
        }
        // Ranged weapons consume one matching ammunition.
        if (task.profile.mode === 'ranged' && task.profile.weaponId !== FIST_WEAPON_ID) {
          const ammo = WEAPONS[task.profile.weaponId].ammo;
          if (ammo) {
            if (attacker.ammo[ammo] <= 0) {
              emit(state, {
                type: 'outOfAmmo',
                soldierId: attacker.id,
                text: `${soldierLogLabel(attacker)} has no ammunition`,
              });
              return;
            }
            attacker.ammo[ammo] -= 1;
            emit(state, {
              type: 'ammoUsed',
              soldierId: attacker.id,
              ammo,
              remaining: attacker.ammo[ammo],
              text: `${soldierLogLabel(attacker)} uses a ${ammo} (${attacker.ammo[ammo]} left)`,
            });
          }
        }
        // A thrown weapon always leaves the thrower's inventory (D32).
        if (task.profile.mode === 'thrown') {
          thrownItem = removeFromHeld(attacker, task.profile.weaponUid);
        }
      }

      const targetId = task.targets[task.index]!;
      const target = soldierById(state, targetId);
      if (!target.alive) {
        // Flurry declared its targets up front: a dead target wastes the attack (D34).
        emit(state, {
          type: 'attackWasted',
          soldierId: attacker.id,
          targetId,
          text: `${soldierLogLabel(target)} is already down; the attack is wasted`,
        });
        if (thrownItem) {
          state.groundItems.push({ tile: target.tile, item: thrownItem });
        }
        state.stack.push({ ...task, index: task.index + 1 });
        return;
      }

      state.stack.push({ ...task, stage: 'waiting' });
      state.stack.push({
        kind: 'attackRoll',
        attackerId: attacker.id,
        intendedTargetId: targetId,
        profile: task.profile,
        blockers: [...task.blockers],
        isFlurryAttack: task.profile.flurry,
        stage: 'start',
        actualTargetId: targetId,
        defense: 'none',
        thrownItem,
        landingTile: null,
      });
      return;
    }
    case 'waiting': {
      state.stack.pop();
      const nextIndex = task.index + 1;
      if (nextIndex < task.targets.length) {
        state.stack.push({ ...task, stage: 'ready', index: nextIndex });
      }
      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Attack roll: blocking, defense, d20, injury                        */
/* ------------------------------------------------------------------ */

export function stepAttackRoll(state: GameState, task: AttackRollTask): void {
  switch (task.stage) {
    case 'start': {
      state.stack.pop();
      const attacker = soldierById(state, task.attackerId);
      const intended = soldierById(state, task.intendedTargetId);
      if (!attacker.alive || !intended.alive) {
        if (task.thrownItem) {
          finishThrown(state, { ...task, landingTile: task.landingTile ?? intended.tile });
        }
        return;
      }
      const isDistance = task.profile.mode === 'ranged' || task.profile.mode === 'thrown';
      state.stack.push({ ...task, stage: isDistance ? 'blocking' : 'defense' });
      return;
    }

    case 'blocking': {
      state.stack.pop();
      const intended = soldierById(state, task.intendedTargetId);
      const blockers = task.blockers
        .map((id) => soldierById(state, id))
        .filter((s) => s.alive);
      let actualTargetId = task.intendedTargetId;
      if (blockers.length > 0) {
        const r = rollValue(state, 4);
        const target = r <= blockers.length ? blockers[r - 1]! : intended;
        actualTargetId = target.id;
        emit(state, {
          type: 'blockingRoll',
          soldierId: task.attackerId,
          roll: r,
          blockers: blockers.map((b) => b.id),
          targetId: actualTargetId,
          text:
            r <= blockers.length
              ? `Blocking roll ${r}: ${soldierLogLabel(target)} is hit instead`
              : `Blocking roll ${r}: the attack reaches ${soldierLogLabel(intended)}`,
        });
      }
      const actual = soldierById(state, actualTargetId);
      state.stack.push({
        ...task,
        stage: 'defense',
        actualTargetId,
        landingTile: task.thrownItem ? actual.tile : null,
      });
      return;
    }

    case 'defense': {
      state.stack.pop();
      const attacker = soldierById(state, task.attackerId);
      const defender = soldierById(state, task.actualTargetId);
      if (!defender.alive) {
        if (task.thrownItem) finishThrown(state, task);
        return;
      }
      // The attack is now aimed at its final target. Resolve any adaptive
      // weapon mode against that target's current outermost armour layer.
      const profile = resolveProfileForArmor(task.profile, defender.armor);
      emit(state, {
        type: 'attackDeclared',
        soldierId: attacker.id,
        targetId: defender.id,
        intendedTargetId: task.intendedTargetId,
        attackMode: profile.mode,
        weaponId: profile.weaponId,
        damageType: profile.damageType,
        text: `${soldierLogLabel(attacker)} attacks ${soldierLogLabel(defender)}`,
      });
      // D56: the defender's reaction is resolved from the stance committed at
      // planning time; there is no runtime defense prompt.
      const preference = plannedDefenseFor(state, defender, attacker);
      if (!preference) {
        state.stack.push({ ...task, profile, stage: 'roll', defense: 'none' });
        return;
      }
      const applied = applyPlannedDefense(state, defender, attacker, preference);
      state.stack.push({
        ...task,
        profile,
        defense: applied.defense,
        stage: 'roll',
        ...(applied.parryItem !== undefined
          ? { parryItem: applied.parryItem, parryBroken: applied.parryBroken === true }
          : {}),
      });
      return;
    }

    case 'roll': {
      state.stack.pop();
      const attacker = soldierById(state, task.attackerId);
      const defender = soldierById(state, task.actualTargetId);
      if (!defender.alive) {
        if (task.thrownItem) finishThrown(state, task);
        return;
      }
      const roll = rollValue(state, 20);
      emit(state, {
        type: 'attackRoll',
        soldierId: attacker.id,
        targetId: defender.id,
        roll,
        defense: task.defense,
        isFlurryAttack: task.isFlurryAttack,
        attackMode: task.profile.mode,
        text: `${soldierLogLabel(attacker)} rolls ${roll} against ${soldierLogLabel(defender)}`,
      });

      // Flesh Wound raises the attacker's miss threshold; natural 20 always hits.
      if (isAttackMiss(attacker, roll)) {
        emit(state, {
          type: 'attackMissed',
          soldierId: attacker.id,
          targetId: defender.id,
          roll,
          reason: 'miss',
          attackMode: task.profile.mode,
          text: `${soldierLogLabel(attacker)} misses`,
        });
        if (task.thrownItem) finishThrown(state, task);
        return;
      }

      const backstab =
        task.profile.backstabProperty &&
        !canSee(defender.tile, defender.facing, attacker.tile, defender.blindness);
      const outcome = resolveAttack({
        roll,
        damageType: task.profile.damageType,
        armorDamageType: armorDamageTypeFor(task.profile, defender.armor),
        armor: defender.armor,
        defense: task.defense,
        deadly: task.profile.deadly,
        brutal: task.profile.brutal,
        backstab,
        downgrade: task.isFlurryAttack,
      });

      // A landed or parried Fist hurts the attacker's hand as well: a minor
      // bludgeoning injury (Dazed). A Dodge or a miss avoids the recoil.
      if (
        task.profile.unarmed &&
        task.defense !== 'dodge' &&
        attacker.alive
      ) {
        state.stack.push({
          kind: 'injury',
          targetId: attacker.id,
          damageType: 'bludgeoning',
          severity: Severity.Minor,
          stage: 'apply',
        });
      }

      if (outcome.armor !== defender.armor) {
        defender.armor = outcome.armor;
      }
      if (outcome.armorDamaged) {
        const failed = outcome.armorFailed;
        emit(state, {
          type: 'armorDamaged',
          soldierId: defender.id,
          targetId: defender.id,
          failed,
          value: outcome.armor.length,
          notable: true,
          text: failed
            ? `${soldierLogLabel(defender)}'s ${ARMOR[failed].name} fails and falls away`
            : `${soldierLogLabel(defender)}'s outermost armour is damaged`,
        });
      }

      if (outcome.instantDeath) {
        emit(state, {
          type: 'attackResolved',
          soldierId: attacker.id,
          targetId: defender.id,
          severity: outcome.severity,
          baseSeverity: outcome.baseSeverity,
          armorReduced: outcome.armorReduced,
          armorDamaged: outcome.armorDamaged,
          armorFailed: outcome.armorFailed,
          injuryType: outcome.injuryType,
          defense: task.defense,
          ...(task.parryItem !== undefined
            ? { parryItem: task.parryItem, parryBroken: task.parryBroken === true }
            : {}),
          attackMode: task.profile.mode,
          weaponId: task.profile.weaponId,
          instantDeath: true,
          notable: true,
          text: `${soldierLogLabel(defender)} is slain outright`,
        });
        killSoldier(state, defender, 'attack');
        if (task.thrownItem) finishThrown(state, task);
        return;
      }

      if (outcome.severity > 0 && outcome.injuryType) {
        const severityName = SEVERITY_NAMES[outcome.severity] ?? 'unknown';
        emit(state, {
          type: 'attackResolved',
          soldierId: attacker.id,
          targetId: defender.id,
          severity: outcome.severity,
          baseSeverity: outcome.baseSeverity,
          armorReduced: outcome.armorReduced,
          armorDamaged: outcome.armorDamaged,
          armorFailed: outcome.armorFailed,
          injuryType: outcome.injuryType,
          defense: task.defense,
          ...(task.parryItem !== undefined
            ? { parryItem: task.parryItem, parryBroken: task.parryBroken === true }
            : {}),
          attackMode: task.profile.mode,
          weaponId: task.profile.weaponId,
          notable: true,
          text: `${soldierLogLabel(defender)} suffers a ${severityName} ${outcome.injuryType} injury`,
        });
        state.stack.push({ ...task, stage: 'injury' });
        state.stack.push({
          kind: 'injury',
          targetId: defender.id,
          damageType: outcome.injuryType,
          severity: outcome.severity,
          stage: 'apply',
        });
        return;
      }

      emit(state, {
        type: 'attackResolved',
        soldierId: attacker.id,
        targetId: defender.id,
        severity: outcome.severity,
        baseSeverity: outcome.baseSeverity,
        armorReduced: outcome.armorReduced,
        armorDamaged: outcome.armorDamaged,
        armorFailed: outcome.armorFailed,
        defense: task.defense,
        ...(task.parryItem !== undefined
          ? { parryItem: task.parryItem, parryBroken: task.parryBroken === true }
          : {}),
        attackMode: task.profile.mode,
        weaponId: task.profile.weaponId,
        notable: false,
        text: `${soldierLogLabel(defender)} is unharmed`,
      });
      if (task.thrownItem) finishThrown(state, task);
      return;
    }

    case 'injury': {
      state.stack.pop();
      if (task.thrownItem) finishThrown(state, task);
      return;
    }

    case 'done': {
      state.stack.pop();
      return;
    }
  }
}

/**
 * The first defensive preference from the defender's committed stance that is
 * legal right now, or null when they take the hit. Aggressive soldiers never
 * defend (D56).
 */
function plannedDefenseFor(
  state: GameState,
  defender: SoldierState,
  attacker: SoldierState,
): DefensePreference | null {
  const stance = defender.stance;
  if (stance.mode !== 'defensive' || stance.defenses.length === 0) return null;
  for (const preference of stance.defenses) {
    if (isDefensePreferenceLegal(state, defender, attacker, preference)) {
      return preference;
    }
  }
  // Explain a planned defense that fell through (for example Dodge or Parry
  // while grappled), but stay silent when no reaction was available anyway.
  const couldReact =
    defender.reactionAvailable &&
    !hasConcussion(defender) &&
    canSee(defender.tile, defender.facing, attacker.tile, defender.blindness);
  if (couldReact) {
    emit(state, {
      type: 'defenseUnavailable',
      soldierId: defender.id,
      targetId: attacker.id,
      text: `${soldierLogLabel(defender)} has no usable planned defense and takes the hit`,
    });
  }
  return null;
}

/** Apply a committed Dodge or Parry, spending the reaction and rolling. */
function applyPlannedDefense(
  state: GameState,
  defender: SoldierState,
  attacker: SoldierState,
  preference: DefensePreference,
): { defense: 'none' | 'dodge' | 'parry'; parryItem?: string; parryBroken?: boolean } {
  if (preference.kind === 'dodge') {
    defender.reactionAvailable = false;
    const r = rollValue(state, 4);
    const success = dodgeSucceeds(defender, r);
    emit(state, {
      type: 'dodge',
      soldierId: defender.id,
      targetId: attacker.id,
      roll: r,
      success,
      notable: true,
      text: success
        ? `${soldierLogLabel(defender)} dodges the attack (d4 = ${r})`
        : `${soldierLogLabel(defender)} fails to dodge (d4 = ${r})`,
    });
    return { defense: success ? 'dodge' : 'none' };
  }

  defender.reactionAvailable = false;
  const uid = preference.itemUid;
  const item = defender.held.find((i) => i.uid === uid);
  if (!item) throw new Error('Planned parry item is not held');
  const r = rollValue(state, 4);
  const result = damageItem(item, r);
  emit(state, {
    type: 'parry',
    soldierId: defender.id,
    targetId: attacker.id,
    item: uid,
    roll: r,
    destroyed: result.destroyed,
    notable: true,
    text: `${soldierLogLabel(defender)} parries with ${itemName(item)} (d4 = ${r}${
      result.destroyed ? ', destroyed' : ''
    })`,
  });
  if (result.destroyed) {
    removeFromHeld(defender, uid);
    emit(state, {
      type: 'itemDestroyed',
      soldierId: defender.id,
      item: uid,
      text: `${itemName(item)} is destroyed`,
      notable: true,
    });
  } else if (result.item) {
    const idx = defender.held.findIndex((i) => i.uid === uid);
    if (idx >= 0) defender.held[idx] = result.item;
  }
  return { defense: 'parry', parryItem: uid, parryBroken: result.destroyed };
}

/* ------------------------------------------------------------------ */
/* Injuries                                                            */
/* ------------------------------------------------------------------ */

export function stepInjury(state: GameState, task: InjuryTask): void {
  if (task.stage !== 'apply') {
    // 'severedArm' waits for the victim's decision.
    return;
  }
  state.stack.pop();
  const target = soldierById(state, task.targetId);
  if (!target.alive) return;
  const kind = injuryKindFor(task.damageType, task.severity);
  if (!kind) return;

  const card: InjuryCard = { uid: `inj-${state.nextInjuryUid++}`, kind };
  target.injuries.push(card);
  // Death is checked on every new card before any vision or other effect (D12, D49).
  const lethal = isDeadlyInjuryTotal(target);
  emit(state, {
    type: 'injury',
    soldierId: target.id,
    targetId: target.id,
    injury: kind,
    severity: task.severity,
    damageType: task.damageType,
    ...(lethal ? { lethal: true } : {}),
    notable: true,
    text: `${soldierLogLabel(target)} suffers ${INJURY_DEFS[kind].name}`,
  });

  if (lethal) {
    killSoldier(state, target, 'injury');
    return;
  }
  applyInjuryEffects(state, target, card, task);
}

function applyInjuryEffects(
  state: GameState,
  target: SoldierState,
  card: InjuryCard,
  task: InjuryTask,
): void {
  switch (card.kind) {
    case 'bleeding': {
      if (target.bleedingFromRound === null) {
        // Ticks at the end of the soldier's next activation (D47).
        target.bleedingFromRound = target.actedThisRound ? state.round + 1 : state.round;
        emit(state, {
          type: 'bleedingStarted',
          soldierId: target.id,
          bleedFromRound: target.bleedingFromRound,
          text: `${soldierLogLabel(target)} starts bleeding`,
          notable: true,
        });
      }
      return;
    }
    case 'blinded': {
      const blind = target.blindness;
      if (!blind.left && !blind.right) {
        const r = rollValue(state, 2); // only the RNG advances when both sides remain (D49)
        if (r === 1) blind.left = true;
        else blind.right = true;
        emit(state, {
          type: 'blinded',
          soldierId: target.id,
          side: r === 1 ? 'left' : 'right',
          roll: r,
          notable: true,
          text: `${soldierLogLabel(target)} loses vision on the ${r === 1 ? 'left' : 'right'}`,
        });
      } else if (!blind.left) {
        blind.left = true;
        emit(state, {
          type: 'blinded',
          soldierId: target.id,
          side: 'left',
          text: `${soldierLogLabel(target)} loses the remaining left vision sector`,
          notable: true,
        });
      } else if (!blind.right) {
        blind.right = true;
        emit(state, {
          type: 'blinded',
          soldierId: target.id,
          side: 'right',
          text: `${soldierLogLabel(target)} loses the remaining right vision sector`,
          notable: true,
        });
      }
      return;
    }
    case 'severedArm': {
      const options = severedArmOptions(state, target);
      if (options.length > 1) {
        state.stack.push({ ...task, stage: 'severedArm' });
        const prompt: SeveredArmPrompt = {
          kind: 'severedArm',
          chooser: target.owner,
          soldierId: target.id,
          options,
        };
        state.pending = prompt;
        return;
      }
      // With both arms still present there is always an arm outcome, so the
      // prompt asks the victim which arm to give up. A degenerate single-arm
      // state resolves without asking.
      applySeveredArmOutcome(
        state,
        target,
        options[0] ?? { side: target.lostArm === 'left' ? 'right' : 'left', dropUid: null },
      );
      return;
    }
    default:
      // fleshWound, impaled, puncturedOrgan, dazed, brokenLeg, concussed are derived.
      return;
  }
}

function severedArmOptions(
  state: GameState,
  target: SoldierState,
): Extract<SeveredArmPrompt, { kind: 'severedArm' }>['options'] {
  const options: {
    id: string;
    label: string;
    side: 'left' | 'right';
    dropUid: string | null;
    releaseGrappleVictimId?: string;
  }[] = [];
  const grappleVictims = state.soldiers.filter(
    (s) =>
      s.alive &&
      s.grapple !== null &&
      s.grapple.kind === 'melee' &&
      s.grapple.grapplerId === target.id,
  );
  const layout = armLayout(
    target.held,
    target.lostArm,
    grappleVictims.map((victim) => victim.id),
  );
  let n = 0;
  for (const side of ['left', 'right'] as const) {
    if (target.lostArm === side) continue;
    const held = layout.twoHanded ?? layout[side];
    const victimId = held ? null : layout.grapples[side];
    const victim = victimId ? grappleVictims.find((candidate) => candidate.id === victimId) : null;
    const label = held
      ? `Lose the ${side} arm holding ${itemName(held)} (it drops)`
      : victim
        ? `Lose the ${side} arm grappling ${victim.name} (releases them)`
        : `Lose the ${side} empty arm`;
    options.push({
      id: `severed-${n++}`,
      label,
      side,
      dropUid: held?.uid ?? null,
      ...(victim ? { releaseGrappleVictimId: victim.id } : {}),
    });
  }
  return options;
}

function applySeveredArmOutcome(
  state: GameState,
  target: SoldierState,
  option: {
    readonly side: 'left' | 'right';
    readonly dropUid: string | null;
    readonly releaseGrappleVictimId?: string;
  },
): void {
  target.armsLost += 1;
  target.lostArm = option.side;
  if (option.dropUid !== null) {
    const item = removeFromHeld(target, option.dropUid);
    if (item) {
      state.groundItems.push({ tile: target.tile, item });
      emit(state, {
        type: 'itemDropped',
        soldierId: target.id,
        item: item.uid,
        tile: target.tile,
        text: `${soldierLogLabel(target)} drops ${itemName(item)}`,
        notable: true,
      });
    }
  }
  if (option.releaseGrappleVictimId) {
    const victim = soldierById(state, option.releaseGrappleVictimId);
    if (
      victim.grapple &&
      victim.grapple.kind === 'melee' &&
      victim.grapple.grapplerId === target.id
    ) {
      victim.grapple = null;
      emit(state, {
        type: 'grappleEnded',
        targetId: victim.id,
        soldierId: target.id,
        text: `${soldierLogLabel(victim)} is released`,
      });
    }
  }
  emit(state, {
    type: 'severedArm',
    soldierId: target.id,
    armsLost: target.armsLost,
    side: option.side,
    dropUid: option.dropUid,
    text: `${soldierLogLabel(target)}: loses the ${option.side} arm${
      option.dropUid !== null ? ' and drops the item it held' : ''
    }`,
    notable: true,
  });
}

export function applySeveredArmDecision(
  state: GameState,
  pending: Extract<Prompt, { kind: 'severedArm' }>,
  decision: Extract<Decision, { kind: 'severedArm' }>,
): void {
  const top = topTask(state);
  if (top.kind !== 'injury' || top.stage !== 'severedArm') {
    throw new Error('Severed Arm decision without a pending Severed Arm');
  }
  const option = pending.options.find((o) => o.id === decision.optionId);
  if (!option) {
    throw new Error(`Unknown Severed Arm option ${decision.optionId}`);
  }
  state.stack.pop();
  const target = soldierById(state, top.targetId);
  applySeveredArmOutcome(state, target, option);
}
