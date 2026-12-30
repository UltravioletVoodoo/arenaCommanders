import { areAdjacent, canSee, distance, lineVariants, neighbours, type TileId } from './board';
import { resolveAttack } from './combat/attack';
import { Severity } from './combat/severity';
import type { ArmorStack } from './combat/armor';
import { ARMOR } from './data/armor';
import { AMMO, TOOLS } from './data/tools';
import {
  THROW_RANGE,
  WEAPONS,
  hasProperty,
  type AmmunitionId,
} from './data/weapons';
import {
  FIST_PROFILE,
  armorDamageTypeFor,
  canParryWith,
  fitsInHands,
  isBolas,
  isShield,
  isUnarmed,
  itemName,
  meleeReachOf,
  profilesForMode,
  reactionPreferenceKey,
  resolveProfileForArmor,
  type AttackProfile,
  type Item,
} from './inventory';
import {
  canDodge,
  effectiveMeleeLength,
  encumbranceLevel,
  freeHands,
  hasConcussion,
  livingAt,
  livingSoldiers,
  movementSpeed,
  soldierLogLabel,
} from './soldier';
import type { Order } from './orders';
import type {
  AttackOption,
  DefensePreference,
  GameState,
  GiveOption,
  GrappleOption,
  LootOption,
  PlayerId,
  ReactionAttackPreference,
  ShortestPath,
  SoldierState,
  Stance,
} from './types';

/** Stable identity of an item's relevant stats for deduplicating identical options. */
function itemOutcomeKey(item: Item): string {
  return `${item.kind}:${item.id}:${item.hp === null ? 'x' : item.hp}`;
}

function blockerVariantsKey(variants: readonly (readonly string[])[]): string {
  return variants.map((blockers) => blockers.join(',')).join(';');
}

/** Identity of an attack option's game effect, ignoring the item's uid. */
function weaponProfileKey(
  profile: AttackProfile,
  targetIds: readonly string[],
  blockerVariants: readonly (readonly string[])[],
  weaponHp: number | null,
): string {
  return [
    profile.weaponId,
    weaponHp === null ? 'x' : weaponHp,
    profile.mode,
    profile.damageType,
    profile.secondary ?? '-',
    profile.versatile ? 'V' : '-',
    profile.deadly ? 'D' : '-',
    profile.brutal ? 'B' : '-',
    profile.backstabProperty ? 'S' : '-',
    profile.flurry ? 'F' : '-',
    profile.damagesWeapon ? 'W' : '-',
    targetIds.join(','),
    blockerVariantsKey(blockerVariants),
  ].join('|');
}

export function opponentOf(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

/** Whether `observer` currently sees `tile` with their facing and blindness. */
export function seesTile(observer: SoldierState, tile: TileId): boolean {
  return canSee(observer.tile, observer.facing, tile, observer.blindness);
}

/**
 * Living soldiers (other than attacker and intended target) standing on each
 * distinct straight line from attacker to target, in order from the attacker.
 * One entry per distinct blocker sequence.
 */
export function blockerVariants(
  state: GameState,
  attacker: SoldierState,
  target: SoldierState,
): string[][] {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const variant of lineVariants(attacker.tile, target.tile)) {
    const blockers: string[] = [];
    const used = new Set<string>();
    for (const tile of variant) {
      const occ = livingAt(state, tile);
      if (!occ || occ.id === attacker.id || occ.id === target.id || used.has(occ.id)) {
        continue;
      }
      used.add(occ.id);
      blockers.push(occ.id);
    }
    const key = blockers.join(',');
    if (!seen.has(key)) {
      seen.add(key);
      result.push(blockers);
    }
  }
  return result;
}

export interface ReactionOption {
  readonly reactorId: string;
  readonly reason: 'opportunity' | 'preEmptive';
  readonly option: AttackOption;
}

/**
 * All Opportunity Attack and Pre-Emptive Strike options available against a
 * mover stepping from `prevTile` to `nextTile`. One option per reactor weapon
 * profile that triggers. Visibility is evaluated with the mover still on
 * `prevTile` (D23, D26).
 */
export function reactionOptionsFor(
  state: GameState,
  mover: SoldierState,
  prevTile: TileId,
  nextTile: TileId,
): ReactionOption[] {
  const result: ReactionOption[] = [];
  if (!mover.alive) {
    return result;
  }
  const moverLength = effectiveMeleeLength(mover);
  for (const reactor of livingSoldiers(state)) {
    if (reactor.owner === mover.owner) continue;
    if (!reactor.reactionAvailable || hasConcussion(reactor)) continue;
    if (!canSee(reactor.tile, reactor.facing, prevTile, reactor.blindness)) continue;

    const reactorLength = effectiveMeleeLength(reactor);
    const dPrev = distance(reactor.tile, prevTile);
    const dNext = distance(reactor.tile, nextTile);
    let n = 0;
    const seenReactionOptions = new Set<string>();

    for (const item of reactor.held) {
      if (item.kind !== 'weapon') continue;
      const reach = meleeReachOf(item);
      if (reach === null) continue;
      const opportunity = dPrev === reach && dNext !== reach;
      const preEmptive = dPrev !== reach && dNext === reach && reactorLength > moverLength;
      if (!opportunity && !preEmptive) continue;
      const reason = opportunity ? 'opportunity' : 'preEmptive';
      const reasonLabel = opportunity ? 'Opportunity Attack' : 'Pre-Emptive Strike';
      for (const baseProfile of profilesForMode(item, 'melee')) {
        const profile = resolveProfileForArmor(baseProfile, mover.armor);
        const targets = profile.flurry ? [mover.id, mover.id] : [mover.id];
        const key = weaponProfileKey(profile, targets, [], item.hp);
        if (seenReactionOptions.has(key)) continue;
        seenReactionOptions.add(key);
        result.push({
          reactorId: reactor.id,
          reason,
          option: {
            id: `react-${reactor.id}-${n++}`,
            label: `${soldierLogLabel(reactor)}: ${profile.label} — ${reasonLabel} on ${soldierLogLabel(mover)}`,
            weaponUid: profile.weaponUid,
            profile,
            targets,
            blockerVariants: [],
          },
        });
      }
    }

    // Unarmed soldiers can still make an Opportunity Attack with their Fist.
    if (isUnarmed(reactor.held)) {
      const reach = 1;
      const opportunity = dPrev === reach && dNext !== reach;
      const preEmptive = dPrev !== reach && dNext === reach && reactorLength > moverLength;
      if (opportunity || preEmptive) {
        const reason = opportunity ? 'opportunity' : 'preEmptive';
        const reasonLabel = opportunity ? 'Opportunity Attack' : 'Pre-Emptive Strike';
        const profile = FIST_PROFILE;
        const targets = [mover.id];
        const key = weaponProfileKey(profile, targets, [], null);
        if (!seenReactionOptions.has(key)) {
          seenReactionOptions.add(key);
          result.push({
            reactorId: reactor.id,
            reason,
            option: {
              id: `react-${reactor.id}-${n++}`,
              label: `${soldierLogLabel(reactor)}: ${profile.label} — ${reasonLabel} on ${soldierLogLabel(mover)}`,
              weaponUid: profile.weaponUid,
              profile,
              targets,
              blockerVariants: [],
            },
          });
        }
      }
    }
  }
  return result;
}

export interface ReactionAttackPreferenceOption {
  readonly preference: ReactionAttackPreference;
  readonly label: string;
  readonly held: boolean;
}

/**
 * Every melee reaction profile the soldier carries, held items first then
 * stowed ones, plus the natural Fist when unarmed. Used to seed and extend an
 * aggressive stance's preference list.
 */
export function reactionPreferenceOptionsFor(
  soldier: SoldierState,
): ReactionAttackPreferenceOption[] {
  const options: ReactionAttackPreferenceOption[] = [];
  const seen = new Set<string>();
  const add = (items: readonly Item[], held: boolean): void => {
    for (const item of items) {
      if (item.kind !== 'weapon') continue;
      for (const profile of profilesForMode(item, 'melee')) {
        const preference: ReactionAttackPreference = {
          weaponUid: profile.weaponUid,
          mode: profile.mode,
          damageType: profile.versatile ? null : profile.damageType,
        };
        const key = reactionPreferenceKey(preference);
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          preference,
          label: `${profile.label}${held ? '' : ' (stowed)'}`,
          held,
        });
      }
    }
  };
  add(soldier.held, true);
  if (isUnarmed(soldier.held)) {
    const preference: ReactionAttackPreference = {
      weaponUid: FIST_PROFILE.weaponUid,
      mode: FIST_PROFILE.mode,
      damageType: FIST_PROFILE.damageType,
    };
    const key = reactionPreferenceKey(preference);
    if (!seen.has(key)) {
      seen.add(key);
      options.push({ preference, label: FIST_PROFILE.label, held: true });
    }
  }
  add(soldier.stowed, false);
  return options;
}

export interface DefensePreferenceOption {
  readonly preference: DefensePreference;
  readonly label: string;
  readonly held: boolean;
}

/** Every defensive reaction the soldier could plan: Dodge plus each carried parry item. */
export function defensePreferenceOptionsFor(
  soldier: SoldierState,
): DefensePreferenceOption[] {
  const options: DefensePreferenceOption[] = [
    {
      preference: { kind: 'dodge' },
      label: `Dodge (d4 > ${encumbranceLevel(soldier)})`,
      held: true,
    },
  ];
  const add = (items: readonly Item[], held: boolean): void => {
    const seen = new Set<string>();
    for (const item of items) {
      if (!canParryWith(item)) continue;
      const key = itemOutcomeKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        preference: { kind: 'parry', itemUid: item.uid },
        label: `Parry with ${itemName(item)}${held ? '' : ' (stowed)'}`,
        held,
      });
    }
  };
  add(soldier.held, true);
  add(soldier.stowed, false);
  return options;
}

/**
 * Default defensive priority list. A held shield parries first because it
 * dominates Dodge; Dodge stays as the fallback when no shield can parry.
 */
export function defaultDefenses(soldier: SoldierState): DefensePreference[] {
  const shield = soldier.held.find(isShield);
  const defenses: DefensePreference[] = [];
  if (shield !== undefined) {
    defenses.push({ kind: 'parry', itemUid: shield.uid });
  }
  defenses.push({ kind: 'dodge' });
  return defenses;
}

/** Default posture for every soldier: defensive, shield Parry first or Dodge. */
export function defaultStance(soldier: SoldierState): Stance {
  return {
    mode: 'defensive',
    reactions: reactionPreferenceOptionsFor(soldier).map((option) => option.preference),
    defenses: defaultDefenses(soldier),
  };
}

/**
 * Whether a planned defensive preference is legal at the moment an attack
 * lands. Mirrors defenseOptionsFor without the "take the hit" entry.
 */
export function isDefensePreferenceLegal(
  state: GameState,
  defender: SoldierState,
  attacker: SoldierState,
  preference: DefensePreference,
): boolean {
  if (
    !defender.alive ||
    !defender.reactionAvailable ||
    hasConcussion(defender) ||
    !canSee(defender.tile, defender.facing, attacker.tile, defender.blindness)
  ) {
    return false;
  }
  if (preference.kind === 'dodge') {
    return canDodge(defender) && encumbranceLevel(defender) < 4;
  }
  if (defender.grapple !== null) return false;
  const item = defender.held.find((i) => i.uid === preference.itemUid);
  return item !== undefined && canParryWith(item);
}

function blockerSuffix(variants: readonly (readonly string[])[]): string {
  if (variants.length > 1) return ' (random line)';
  const blockers = variants[0];
  return blockers && blockers.length > 0 ? ` (${blockers.length} on line)` : '';
}

/**
 * Every legal Attack order option for `soldier`: each held weapon's melee,
 * ranged, and thrown modes against visible enemies in range. Distance attacks
 * have one option per target/profile; equally-direct blocker lines are folded
 * into the option and chosen randomly at execution (D75). Distance attacks
 * need a target at least 2 tiles away; they cannot attack at melee range.
 * Flurry enumerates every ordered pair of targets in reach (repetition allowed,
 * D34).
 */
export function attackOptionsForAction(state: GameState, soldier: SoldierState): AttackOption[] {
  const options: AttackOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  let n = 0;
  const seen = new Set<string>();
  const pushOption = (
    option: Omit<AttackOption, 'id'>,
    weaponHp: number | null,
  ): void => {
    const key = weaponProfileKey(
      option.profile,
      option.targets,
      option.blockerVariants,
      weaponHp,
    );
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ id: `atk-${n++}`, ...option });
  };

  const pushDistance = (
    profile: AttackProfile,
    range: number,
    weaponHp: number | null,
    meleeReach: number | null,
  ): void => {
    for (const target of enemies) {
      if (!seesTile(soldier, target.tile)) continue;
      const dist = distance(soldier.tile, target.tile);
      if (dist < 2 || dist > range) continue;
      // If this same weapon can already attack the target in melee, do not
      // offer its ranged/thrown mode against that target (e.g. a spear at
      // exactly 2 tiles uses its melee profile, not a throw).
      if (meleeReach !== null && dist <= meleeReach) continue;
      const variants = blockerVariants(state, soldier, target);
      pushOption(
        {
          label: `${profile.label} → ${target.name}${blockerSuffix(variants)}`,
          weaponUid: profile.weaponUid,
          profile,
          targets: [target.id],
          blockerVariants: variants,
        },
        weaponHp,
      );
    }
  };

  for (const item of soldier.held) {
    if (item.kind !== 'weapon') continue;
    const spec = WEAPONS[item.id];

    // Melee (including the longbow's improvised bash).
    for (const profile of profilesForMode(item, 'melee')) {
      const reach = meleeReachOf(item);
      if (reach === null) continue;
      const inReach = enemies.filter(
        (t) => distance(soldier.tile, t.tile) === reach && seesTile(soldier, t.tile),
      );
      if (profile.flurry) {
        for (const first of inReach) {
          for (const second of inReach) {
            pushOption(
              {
                label: `${profile.label}: ${first.name} + ${second.name}`,
                weaponUid: profile.weaponUid,
                profile,
                targets: [first.id, second.id],
                blockerVariants: [],
              },
              item.hp,
            );
          }
        }
      } else {
        for (const target of inReach) {
          const resolved = resolveProfileForArmor(profile, target.armor);
          pushOption(
            {
              label: `${resolved.label} → ${target.name}`,
              weaponUid: resolved.weaponUid,
              profile: resolved,
              targets: [target.id],
              blockerVariants: [],
            },
            item.hp,
          );
        }
      }
    }

    // Ranged (requires matching ammunition).
    if (spec.ranged !== undefined && spec.ammo !== undefined && soldier.ammo[spec.ammo] > 0) {
      for (const profile of profilesForMode(item, 'ranged')) {
        pushDistance(profile, spec.ranged, item.hp, meleeReachOf(item));
      }
    }

    // Thrown.
    if (hasProperty(spec, 'throwable')) {
      for (const profile of profilesForMode(item, 'thrown')) {
        pushDistance(profile, THROW_RANGE, item.hp, meleeReachOf(item));
      }
    }
  }

  // Unarmed soldiers fall back to a natural bludgeoning Fist at reach 1.
  if (isUnarmed(soldier.held)) {
    for (const target of enemies) {
      if (distance(soldier.tile, target.tile) !== 1) continue;
      if (!seesTile(soldier, target.tile)) continue;
      pushOption(
        {
          label: `${FIST_PROFILE.label} → ${target.name}`,
          weaponUid: FIST_PROFILE.weaponUid,
          profile: FIST_PROFILE,
          targets: [target.id],
          blockerVariants: [],
        },
        null,
      );
    }
  }
  return pruneDominatedAttackOptions(state, soldier, options);
}

function armorDurability(stack: ArmorStack): number {
  let total = 0;
  for (const layer of stack) {
    total += Math.max(0, ARMOR[layer.id].grade - layer.damage);
  }
  return total;
}

/**
 * Expected value of an attack option against its declared target(s): injury
 * severity plus a point for each point of armour durability removed. Used only
 * to drop options that are strictly worse than another option at the same
 * target(s), same blockers and with the same weapon.
 */
function attackOptionValue(
  state: GameState,
  attacker: SoldierState,
  option: AttackOption,
): number {
  const targetIds = option.targets;
  const targets = targetIds.map((id) => state.soldiers.find((s) => s.id === id));
  if (targets.some((target) => !target)) return Number.NEGATIVE_INFINITY;
  const targetStates = targets as SoldierState[];
  const startingArmor = new Map(
    targetStates.map((target) => [target.id, target.armor] as const),
  );
  const rollCount = 20 ** targetIds.length;
  let total = 0;
  for (let combo = 0; combo < rollCount; combo += 1) {
    let code = combo;
    const rolls: number[] = [];
    for (let i = 0; i < targetIds.length; i += 1) {
      rolls.push((code % 20) + 1);
      code = Math.floor(code / 20);
    }
    const armor = new Map(startingArmor);
    const dead = new Set<string>();
    let value = 0;
    for (let i = 0; i < targetIds.length; i += 1) {
      const target = targetStates[i]!;
      if (dead.has(target.id)) continue;
      const current = armor.get(target.id)!;
      const before = armorDurability(current);
      const backstab =
        option.profile.backstabProperty &&
        !canSee(target.tile, target.facing, attacker.tile, target.blindness);
      const outcome = resolveAttack({
        roll: rolls[i]!,
        damageType: option.profile.damageType,
        armorDamageType: armorDamageTypeFor(option.profile, current),
        armor: current,
        deadly: option.profile.deadly,
        brutal: option.profile.brutal,
        backstab,
        downgrade: option.profile.flurry,
      });
      value += outcome.severity;
      value += before - armorDurability(outcome.armor);
      armor.set(target.id, outcome.armor);
      if (outcome.severity === Severity.Death) dead.add(target.id);
    }
    total += value;
  }
  return total / rollCount;
}

function sameTargetSet(a: AttackOption, b: AttackOption): boolean {
  const aDistinct = new Set(a.targets);
  const bDistinct = new Set(b.targets);
  if (aDistinct.size !== bDistinct.size) return false;
  for (const id of aDistinct) if (!bDistinct.has(id)) return false;
  // Multi-target attacks must declare the same pair to be comparable.
  if (aDistinct.size > 1 || bDistinct.size > 1) {
    return a.targets.join(',') === b.targets.join(',');
  }
  return true;
}

function comparableAttackOptions(a: AttackOption, b: AttackOption): boolean {
  return (
    a.profile.weaponUid === b.profile.weaponUid &&
    blockerVariantsKey(a.blockerVariants) === blockerVariantsKey(b.blockerVariants) &&
    sameTargetSet(a, b)
  );
}

/**
 * Remove attack options whose expected outcome is strictly worse than another
 * option for the same weapon, target(s) and blocker variants. This collapses
 * e.g. a dagger Flurry when piercing Backstab dominates it, or the reverse
 * against an unarmoured target, before an Attack prompt is raised.
 */
export function pruneDominatedAttackOptions(
  state: GameState,
  attacker: SoldierState,
  options: readonly AttackOption[],
): AttackOption[] {
  const values = new Map<string, number>();
  const valueOf = (option: AttackOption): number => {
    let value = values.get(option.id);
    if (value === undefined) {
      value = attackOptionValue(state, attacker, option);
      values.set(option.id, value);
    }
    return value;
  };
  const EPSILON = 1e-9;
  return options.filter((option) => {
    const value = valueOf(option);
    return !options.some((other) => {
      if (other === option) return false;
      if (!comparableAttackOptions(option, other)) return false;
      return valueOf(other) > value + EPSILON;
    });
  });
}

/**
 * The single shortest Move path for `soldier` toward `destination`: a walk of
 * 0..maxSteps ending on the destination if it is reachable, else on the
 * reachable tile at minimum hex distance from it (with the fewest steps
 * breaking ties). Other soldiers do not block planning because they may move
 * before the order is realized; blocking is checked while walking the path at
 * execution time. Neighbour order is deterministic, so the path written into a
 * Move order is stable for replays.
 */
export function shortestPath(
  state: GameState,
  soldier: SoldierState,
  destination: TileId,
  maxSteps: number = movementSpeed(soldier),
  origin: TileId = soldier.tile,
): ShortestPath {
  const speed = Math.max(0, maxSteps);

  const depth = new Map<TileId, number>();
  const parent = new Map<TileId, TileId | null>();
  depth.set(origin, 0);
  parent.set(origin, null);
  const queue: TileId[] = [origin];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const current = queue[qi]!;
    const currentDepth = depth.get(current)!;
    if (currentDepth >= speed) continue;
    for (const next of neighbours(current)) {
      if (depth.has(next)) continue;
      depth.set(next, currentDepth + 1);
      parent.set(next, current);
      queue.push(next);
    }
  }

  let endTile = destination;
  if (!depth.has(destination)) {
    endTile = origin;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestDepth = Number.POSITIVE_INFINITY;
    for (const tile of queue) {
      const d = distance(tile, destination);
      const steps = depth.get(tile)!;
      if (d < bestDistance || (d === bestDistance && steps < bestDepth)) {
        bestDistance = d;
        bestDepth = steps;
        endTile = tile;
      }
    }
  }

  const steps: TileId[] = [];
  let current: TileId = endTile;
  while (current !== origin) {
    steps.push(current);
    current = parent.get(current)!;
  }
  steps.reverse();
  return {
    steps,
    endTile,
    distanceToDestination: distance(endTile, destination),
  };
}

/**
 * Legal Grapple order options: melee grapples need one free hand (D51) and an
 * adjacent visible ungrappled enemy; bolas need a held bolas and a visible
 * ungrappled enemy 2–3 tiles away. Equally-direct bolas lines are folded into
 * one option and chosen randomly at execution (D75).
 */
export function grappleOptionsFor(state: GameState, soldier: SoldierState): GrappleOption[] {
  const options: GrappleOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  let n = 0;

  if (freeHands(state, soldier) >= 1) {
    for (const target of enemies) {
      if (target.grapple !== null) continue;
      if (distance(soldier.tile, target.tile) !== 1) continue;
      if (!seesTile(soldier, target.tile)) continue;
      options.push({
        id: `grapple-${n++}`,
        label: `Melee grapple ${target.name}`,
        mode: 'melee',
        targetId: target.id,
        blockerVariants: [],
      });
    }
  }

  const bolasRange = TOOLS.bolas.rangedGrapple ?? 3;
  const seenBolas = new Set<string>();
  for (const item of soldier.held) {
    if (!isBolas(item)) continue;
    for (const target of enemies) {
      if (target.grapple !== null) continue;
      const dist = distance(soldier.tile, target.tile);
      if (dist < 2 || dist > bolasRange) continue;
      if (!seesTile(soldier, target.tile)) continue;
      if (seenBolas.has(target.id)) continue;
      seenBolas.add(target.id);
      options.push({
        id: `grapple-${n++}`,
        label: `Throw bolas at ${target.name}`,
        mode: 'bolas',
        targetId: target.id,
        blockerVariants: blockerVariants(state, soldier, target),
        itemUid: item.uid,
      });
    }
  }
  return options;
}

function fitsNow(state: GameState, soldier: SoldierState, item: Item): boolean {
  return fitsInHands(soldier.held, item, freeHands(state, soldier));
}

/**
 * Legal Loot options: the soldier's own tile (always visible to its occupant,
 * D71) and adjacent visible tiles holding a corpse or loose equipment (D17,
 * D38). A corpse offers every carried item and all of each ammunition type;
 * armour is never lootable. Each item can be stowed, or drawn when hand
 * capacity allows.
 */
export function lootOptionsFor(state: GameState, soldier: SoldierState): LootOption[] {
  const options: LootOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const ammoTypes: readonly AmmunitionId[] = ['arrow', 'bullet'];
  let n = 0;
  const seen = new Set<string>();
  const pushLoot = (key: string, option: Omit<LootOption, 'id'>): void => {
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ id: `loot-${n++}`, ...option });
  };

  const tiles: readonly TileId[] = [soldier.tile, ...neighbours(soldier.tile)];
  for (const tile of tiles) {
    if (tile !== soldier.tile && !seesTile(soldier, tile)) continue;

    for (const corpse of state.soldiers) {
      if (corpse.alive || corpse.tile !== tile) continue;
      for (const item of [...corpse.held, ...corpse.stowed]) {
        const source = { kind: 'corpseItem' as const, corpseId: corpse.id, itemUid: item.uid };
        pushLoot(`${corpse.id}|${itemOutcomeKey(item)}|stow`, {
          label: `Loot ${itemName(item)} from ${corpse.name} (stow)`,
          targetTile: tile,
          source,
          place: 'stow',
        });
        if (fitsNow(state, soldier, item)) {
          pushLoot(`${corpse.id}|${itemOutcomeKey(item)}|draw`, {
            label: `Loot ${itemName(item)} from ${corpse.name} (draw)`,
            targetTile: tile,
            source,
            place: 'draw',
          });
        }
      }
      for (const ammo of ammoTypes) {
        const count = corpse.ammo[ammo];
        if (count <= 0) continue;
        pushLoot(`ammo|${corpse.id}|${ammo}`, {
          label: `Loot ${count} ${AMMO[ammo].name} from ${corpse.name}`,
          targetTile: tile,
          source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo },
          place: 'ammo',
        });
      }
    }

    for (const ground of state.groundItems) {
      if (ground.tile !== tile) continue;
      const item = ground.item;
      const source = { kind: 'groundItem' as const, itemUid: item.uid };
      pushLoot(`ground|${tile}|${itemOutcomeKey(item)}|stow`, {
        label: `Loot ${itemName(item)} (stow)`,
        targetTile: tile,
        source,
        place: 'stow',
      });
      if (fitsNow(state, soldier, item)) {
        pushLoot(`ground|${tile}|${itemOutcomeKey(item)}|draw`, {
          label: `Loot ${itemName(item)} (draw)`,
          targetTile: tile,
          source,
          place: 'draw',
        });
      }
    }
  }
  return options;
}

/**
 * Legal Give options: adjacent visible living allies, each offered every
 * distinct held/stowed weapon or tool of the giver, plus one ammunition
 * quantity choice (1..current count) per type the giver holds (D37, D55).
 */
export function giveOptionsFor(state: GameState, soldier: SoldierState): GiveOption[] {
  const options: GiveOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const allies = livingSoldiers(state, soldier.owner).filter(
    (s) => s.id !== soldier.id && distance(soldier.tile, s.tile) === 1 && seesTile(soldier, s.tile),
  );
  const ammoTypes: readonly AmmunitionId[] = ['arrow', 'bullet'];
  let n = 0;

  for (const ally of allies) {
    const seenItems = new Set<string>();
    const zones: readonly (readonly ['held' | 'stowed', readonly Item[]])[] = [
      ['held', soldier.held],
      ['stowed', soldier.stowed],
    ];
    for (const [zone, items] of zones) {
      for (const item of items) {
        const key = `${zone}|${itemOutcomeKey(item)}`;
        if (seenItems.has(key)) continue;
        seenItems.add(key);
        options.push({
          id: `give-${n++}`,
          label: `Give ${itemName(item)} to ${ally.name}`,
          targetId: ally.id,
          itemUid: item.uid,
          ammo: null,
        });
      }
    }
    for (const type of ammoTypes) {
      const count = soldier.ammo[type];
      if (count <= 0) continue;
      options.push({
        id: `give-${n++}`,
        label: `Give ${AMMO[type].name} to ${ally.name} (up to ${count})`,
        targetId: ally.id,
        itemUid: null,
        ammo: { type, max: count },
      });
    }
  }
  return options;
}

export interface DefenseOption {
  readonly reaction: 'none' | 'dodge' | 'parry';
  readonly itemUid?: string;
  readonly label: string;
}

/**
 * Reactions a defender may declare against an attack (D3, D22, D23, D30).
 * Dodge and Parry both require the defender to see the attacker, an unused
 * reaction, no Concussion, and that the defender is not grappled. Parry lists
 * every held item eligible to parry.
 */
export function defenseOptionsFor(
  state: GameState,
  defender: SoldierState,
  attacker: SoldierState,
): DefenseOption[] {
  const options: DefenseOption[] = [{ reaction: 'none', label: 'Take the hit' }];
  if (
    !defender.alive ||
    !defender.reactionAvailable ||
    hasConcussion(defender) ||
    !canSee(defender.tile, defender.facing, attacker.tile, defender.blindness) ||
    defender.grapple !== null
  ) {
    return options;
  }
  // Dodge is only a real gamble when a d4 can exceed the encumbrance level.
  if (canDodge(defender) && encumbranceLevel(defender) < 4) {
    options.push({
      reaction: 'dodge',
      label: `Dodge (d4 > ${encumbranceLevel(defender)})`,
    });
  }
  const seenParryItems = new Set<string>();
  for (const item of defender.held) {
    if (!canParryWith(item)) continue;
    // Identical items offer the same parry outcome; keep only the first.
    const key = itemOutcomeKey(item);
    if (seenParryItems.has(key)) continue;
    seenParryItems.add(key);
    options.push({
      reaction: 'parry',
      itemUid: item.uid,
      label: `Parry with ${itemName(item)}`,
    });
  }
  return options;
}

/* ------------------------------------------------------------------ */
/* Order effect equivalence                                            */
/* ------------------------------------------------------------------ */

/**
 * Whether executing `order` right now is guaranteed to leave the game state
 * unchanged (apart from log text). Used to suppress Punctured Organ choices
 * that offer identical outcomes.
 */
export function isNoOpOrder(
  state: GameState,
  soldier: SoldierState,
  order: Order,
): boolean {
  if (!soldier.alive) return true;
  switch (order.kind) {
    case 'move': {
      // D30: grappled soldiers cannot move or turn.
      if (soldier.grapple !== null) return true;
      const steps = order.path ?? [];
      const facing = order.facing ?? soldier.facing;
      if (facing !== soldier.facing) return false;
      if (steps.length === 0) return true;
      // A Move whose first step is already blocked stops where it is and
      // would apply the same facing, so it changes nothing.
      const first = steps[0]!;
      const occupant = livingAt(state, first);
      return (
        !areAdjacent(soldier.tile, first) ||
        (occupant !== undefined && occupant.id !== soldier.id)
      );
    }
    case 'switch': {
      const stows = order.stow !== undefined && soldier.held.some((i) => i.uid === order.stow);
      if (stows) return false;
      if (order.draw === undefined) return true;
      const item = soldier.stowed.find((i) => i.uid === order.draw);
      if (!item) return true;
      return !fitsInHands(soldier.held, item, freeHands(state, soldier));
    }
    case 'breakFree':
      return soldier.grapple === null;
    case 'attack':
      return attackOptionsForAction(state, soldier).length === 0;
    case 'grapple':
      return grappleOptionsFor(state, soldier).length === 0;
    case 'loot':
      return lootOptionsFor(state, soldier).length === 0;
    case 'give':
      return giveOptionsFor(state, soldier).length === 0;
  }
}

/** Whether two written orders would produce the same outcome for `soldier` now. */
export function ordersEquivalentForActivation(
  state: GameState,
  soldier: SoldierState,
  first: Order,
  second: Order,
): boolean {
  if (isNoOpOrder(state, soldier, first) && isNoOpOrder(state, soldier, second)) {
    return true;
  }
  if (first.kind !== second.kind) return false;
  switch (first.kind) {
    case 'move': {
      const other = second as Extract<Order, { kind: 'move' }>;
      const firstPath = first.path ?? [];
      const secondPath = other.path ?? [];
      return (
        first.tile === other.tile &&
        (first.facing ?? soldier.facing) === (other.facing ?? soldier.facing) &&
        firstPath.length === secondPath.length &&
        firstPath.every((tile, index) => tile === secondPath[index])
      );
    }
    case 'switch': {
      const other = second as Extract<Order, { kind: 'switch' }>;
      return first.stow === other.stow && first.draw === other.draw;
    }
    default:
      // Attack, Grapple, Break Free, Loot and Give take no arguments (D44).
      return true;
  }
}
