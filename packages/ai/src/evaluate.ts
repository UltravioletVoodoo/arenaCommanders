import {
  DEATH_THRESHOLDS,
  INJURY_DEFS,
  armorDamageTypeFor,
  canSee,
  injuryKindFor,
  isAttackMiss,
  itemName,
  resolveAttack,
  resolveProfileForArmor,
  type ArmorStack,
  type AttackProfile,
  type GameState,
  type InjuryKind,
  type Item,
  type SoldierState,
} from '@arena/engine';

/** Rough worth of inflicting one card of each injury. */
export const INJURY_VALUE: Record<InjuryKind, number> = {
  bleeding: 1.3,
  fleshWound: 2.3,
  severedArm: 3.6,
  impaled: 1.3,
  blinded: 2.3,
  puncturedOrgan: 4.4,
  dazed: 1.0,
  brokenLeg: 2.1,
  concussed: 3.3,
};

/** Would one more card of `kind` push the soldier to a death threshold? */
export function cardWouldKill(soldier: SoldierState, kind: InjuryKind): boolean {
  const counts = { minor: 0, major: 0, critical: 0 };
  for (const card of soldier.injuries) {
    counts[INJURY_DEFS[card.kind].severity] += 1;
  }
  counts[INJURY_DEFS[kind].severity] += 1;
  return (
    counts.minor >= DEATH_THRESHOLDS.minor ||
    counts.major >= DEATH_THRESHOLDS.major ||
    counts.critical >= DEATH_THRESHOLDS.critical
  );
}

/** 0..1: how close a soldier is to dying from injuries. */
export function fragility(soldier: SoldierState): number {
  const counts = { minor: 0, major: 0, critical: 0 };
  for (const card of soldier.injuries) {
    counts[INJURY_DEFS[card.kind].severity] += 1;
  }
  return Math.max(
    counts.minor / DEATH_THRESHOLDS.minor,
    counts.major / DEATH_THRESHOLDS.major,
    counts.critical / DEATH_THRESHOLDS.critical,
  );
}

/** Static worth of an item, used when deciding what to drop, loot, or give. */
export function itemValue(item: Item, ammoCount = 0): number {
  if (item.kind === 'tool') {
    return item.id === 'shield' ? 2.2 : 1.4;
  }
  switch (item.id) {
    case 'longsword':
      return 3.2;
    case 'katana':
      return 4.4;
    case 'warhammer':
      return 3.4;
    case 'spear':
      return 3.2;
    case 'axe':
      return 2.4;
    case 'longbow':
      return ammoCount > 0 ? 2.4 : 1.2;
    case 'sling':
      return 1.2;
    case 'dagger':
      return 1.6;
  }
}

export function displayItemName(item: Item): string {
  return itemName(item);
}

/** Combat threat of a living soldier: best held weapon plus armour and health. */
export function soldierThreat(soldier: SoldierState): number {
  let best = 0;
  for (const item of soldier.held) {
    if (item.kind === 'tool') continue;
    const value: Record<string, number> = {
      longsword: 3.2,
      katana: 3.8,
      warhammer: 3.4,
      spear: 3.0,
      axe: 2.8,
      longbow: soldier.ammo.arrow > 0 ? 2.6 : 1.0,
      sling: soldier.ammo.bullet > 0 ? 1.6 : 0.6,
      dagger: 2.2,
    };
    best = Math.max(best, value[item.id] ?? 1);
  }
  let armor = 0;
  for (const layer of soldier.armor) armor += 0.5 - layer.damage * 0.1;
  return 1 + best + Math.max(0, armor) + (1 - fragility(soldier)) * 1.5;
}

/** Priority for finishing off a target: fragile and dangerous targets score higher. */
export function targetPriority(target: SoldierState): number {
  return 1 + fragility(target) * 2.2 + soldierThreat(target) * 0.35;
}

function backstabApplies(attacker: SoldierState, target: SoldierState, profile: AttackProfile): boolean {
  return (
    profile.backstabProperty &&
    !canSee(target.tile, target.facing, attacker.tile, target.blindness)
  );
}

/**
 * Expected worth of one attack against one target, averaged over the d20.
 * The defender is assumed not to react (the AI prices defenses separately
 * when it is the defender).
 */
export function expectedStrikeValue(
  attacker: SoldierState,
  target: SoldierState,
  profile: AttackProfile,
  armor: ArmorStack = target.armor,
): number {
  const priority = targetPriority(target);
  const resolved = resolveProfileForArmor(profile, armor);
  const backstab = backstabApplies(attacker, target, resolved);
  const recoilKind = resolved.unarmed ? injuryKindFor('bludgeoning', 1) : null;
  let recoilCost = 0;
  if (recoilKind) {
    recoilCost = INJURY_VALUE[recoilKind];
    if (cardWouldKill(attacker, recoilKind)) recoilCost += 12 * priority;
  }
  let total = 0;
  for (let roll = 2; roll <= 20; roll += 1) {
    if (isAttackMiss(attacker, roll)) continue;
    const outcome = resolveAttack({
      roll,
      damageType: resolved.damageType,
      armorDamageType: armorDamageTypeFor(resolved, armor),
      armor,
      deadly: resolved.deadly,
      brutal: resolved.brutal,
      backstab,
      downgrade: resolved.flurry,
    });
    if (outcome.instantDeath) {
      total += 14 * priority - recoilCost;
      continue;
    }
    let value = 0;
    if (outcome.severity > 0 && outcome.injuryType) {
      const kind = injuryKindFor(outcome.injuryType, outcome.severity);
      if (kind) {
        value += INJURY_VALUE[kind];
        if (cardWouldKill(target, kind)) {
          value += 12 * priority;
        }
      }
    }
    if (outcome.armorDamaged) value += 0.45;
    total += value - recoilCost;
  }
  return total / 20;
}

function scoreAttackWithBlockers(
  state: GameState,
  attacker: SoldierState,
  profile: AttackProfile,
  targets: readonly string[],
  blockers: readonly string[],
): number {
  let score = 0;
  if (blockers.length > 0) {
    const intended = state.soldiers.find((s) => s.id === targets[0]);
    const blockerSoldiers = blockers
      .map((id) => state.soldiers.find((s) => s.id === id))
      .filter((s): s is SoldierState => s !== undefined && s.alive);
    if (intended && intended.alive) {
      const hitChance = Math.max(0, 4 - blockerSoldiers.length) / 4;
      score += expectedStrikeValue(attacker, intended, profile) * hitChance;
    }
    for (const blocker of blockerSoldiers) {
      const value = expectedStrikeValue(attacker, blocker, profile);
      if (blocker.owner === attacker.owner) {
        score -= value * 0.25 * 1.1;
      } else {
        score += value * 0.25 * 0.6;
      }
    }
  } else {
    for (const targetId of targets) {
      const target = state.soldiers.find((s) => s.id === targetId);
      if (!target || !target.alive) continue;
      score += expectedStrikeValue(attacker, target, profile);
    }
  }
  return score;
}

/**
 * Expected worth of an Attack option, including each equally-direct blocker
 * line averaged as an equal-probability random choice, and thrown-weapon cost.
 */
export function scoreAttackOption(
  state: GameState,
  attacker: SoldierState,
  option: {
    readonly profile: AttackProfile;
    readonly targets: readonly string[];
    readonly blockerVariants: readonly (readonly string[])[];
  },
): number {
  const variants = option.blockerVariants.length > 0 ? option.blockerVariants : [[]];
  let score = 0;
  for (const blockers of variants) {
    score += scoreAttackWithBlockers(state, attacker, option.profile, option.targets, blockers);
  }
  score /= variants.length;
  if (option.profile.mode === 'thrown') {
    // Losing the weapon is a real cost.
    const item = attacker.held.find((i) => i.uid === option.profile.weaponUid);
    if (item) score -= itemValue(item) * 0.35;
  }
  if (option.profile.damagesWeapon) {
    const item = attacker.held.find((i) => i.uid === option.profile.weaponUid);
    if (item) score -= (item.hp ?? 0) <= 1 ? 2.5 : 0.5;
  }
  return score;
}

/** The attack being defended against, if a defense prompt is open. */
export interface IncomingAttack {
  readonly attackerId: string;
  readonly defenderId: string;
  readonly profile: AttackProfile;
  readonly flurry: boolean;
}

export function incomingAttack(state: GameState): IncomingAttack | null {
  for (let i = state.stack.length - 1; i >= 0; i -= 1) {
    const task = state.stack[i]!;
    if (task.kind === 'attackRoll' && task.stage === 'defense') {
      return {
        attackerId: task.attackerId,
        defenderId: task.actualTargetId,
        profile: task.profile,
        flurry: task.isFlurryAttack,
      };
    }
  }
  return null;
}

/** Expected worth (injury points plus kill bonus) of a blow about to land on `defender`. */
export function expectedIncomingHarm(
  state: GameState,
  defender: SoldierState,
  incoming: IncomingAttack,
): number {
  const attacker = state.soldiers.find((s) => s.id === incoming.attackerId);
  if (!attacker) return 0;
  const armor = defender.armor;
  const profile = resolveProfileForArmor(incoming.profile, armor);
  const backstab = backstabApplies(attacker, defender, profile);
  let total = 0;
  for (let roll = 2; roll <= 20; roll += 1) {
    if (isAttackMiss(attacker, roll)) continue;
    const outcome = resolveAttack({
      roll,
      damageType: profile.damageType,
      armorDamageType: armorDamageTypeFor(profile, armor),
      armor,
      deadly: profile.deadly,
      brutal: profile.brutal,
      backstab,
      downgrade: incoming.flurry,
    });
    if (outcome.instantDeath) {
      total += 14;
      continue;
    }
    if (outcome.severity > 0 && outcome.injuryType) {
      const kind = injuryKindFor(outcome.injuryType, outcome.severity);
      if (kind) {
        total += INJURY_VALUE[kind];
        if (cardWouldKill(defender, kind)) total += 12;
      }
    }
  }
  return total / 20;
}
