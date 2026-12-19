import { canSee, distance, lineVariants, neighbours, type TileId } from './board';
import { AMMO, TOOLS } from './data/tools';
import {
  THROW_RANGE,
  WEAPONS,
  hasProperty,
  type AmmunitionId,
} from './data/weapons';
import {
  canParryWith,
  fitsInHands,
  isBolas,
  itemName,
  meleeReachOf,
  profilesForMode,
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
} from './soldier';
import type {
  AttackOption,
  GameState,
  GiveOption,
  GrappleOption,
  LootOption,
  PathOption,
  PlayerId,
  SoldierState,
} from './types';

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

    for (const item of reactor.held) {
      if (item.kind !== 'weapon') continue;
      const reach = meleeReachOf(item);
      if (reach === null) continue;
      const opportunity = dPrev === reach && dNext !== reach;
      const preEmptive = dPrev !== reach && dNext === reach && reactorLength > moverLength;
      if (!opportunity && !preEmptive) continue;
      const reason = opportunity ? 'opportunity' : 'preEmptive';
      const reasonLabel = opportunity ? 'Opportunity Attack' : 'Pre-Emptive Strike';
      for (const profile of profilesForMode(item, 'melee')) {
        const targets = profile.flurry ? [mover.id, mover.id] : [mover.id];
        result.push({
          reactorId: reactor.id,
          reason,
          option: {
            id: `react-${reactor.id}-${n}`,
            label: `${reactor.name}: ${profile.label} — ${reasonLabel} on ${mover.name}`,
            weaponUid: profile.weaponUid,
            profile,
            targets,
            blockers: [],
          },
        });
        n += 1;
      }
    }
  }
  return result;
}

/**
 * Every legal Attack order option for `soldier`: each held weapon's melee,
 * ranged, and thrown modes against visible enemies in range, with one option
 * per distinct line/blocker list for distance attacks. Flurry enumerates every
 * ordered pair of targets in reach (repetition allowed, D34).
 */
export function attackOptionsForAction(state: GameState, soldier: SoldierState): AttackOption[] {
  const options: AttackOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const enemies = livingSoldiers(state).filter((s) => s.owner !== soldier.owner);
  let n = 0;
  const nextId = (): string => `atk-${n++}`;

  const pushDistance = (profile: AttackProfile, range: number): void => {
    for (const target of enemies) {
      if (!seesTile(soldier, target.tile)) continue;
      const dist = distance(soldier.tile, target.tile);
      if (dist < 1 || dist > range) continue;
      for (const blockers of blockerVariants(state, soldier, target)) {
        const blocked = blockers.length > 0 ? ` (${blockers.length} on line)` : '';
        options.push({
          id: nextId(),
          label: `${profile.label} → ${target.name}${blocked}`,
          weaponUid: profile.weaponUid,
          profile,
          targets: [target.id],
          blockers,
        });
      }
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
            options.push({
              id: nextId(),
              label: `${profile.label}: ${first.name} + ${second.name}`,
              weaponUid: profile.weaponUid,
              profile,
              targets: [first.id, second.id],
              blockers: [],
            });
          }
        }
      } else {
        for (const target of inReach) {
          options.push({
            id: nextId(),
            label: `${profile.label} → ${target.name}`,
            weaponUid: profile.weaponUid,
            profile,
            targets: [target.id],
            blockers: [],
          });
        }
      }
    }

    // Ranged (requires matching ammunition).
    if (spec.ranged !== undefined && spec.ammo !== undefined && soldier.ammo[spec.ammo] > 0) {
      for (const profile of profilesForMode(item, 'ranged')) {
        pushDistance(profile, spec.ranged);
      }
    }

    // Thrown.
    if (hasProperty(spec, 'throwable')) {
      for (const profile of profilesForMode(item, 'thrown')) {
        pushDistance(profile, THROW_RANGE);
      }
    }
  }
  return options;
}

/**
 * Every legal Move path for `soldier` toward `destination` (D10, D48): walks
 * of 0..speed steps through unoccupied tiles ending on the destination if it
 * is reachable, else on a reachable tile at minimum hex distance from it.
 * Circuitous walks, including revisiting tiles, are all enumerated.
 */
export function legalPaths(
  state: GameState,
  soldier: SoldierState,
  destination: TileId,
): PathOption[] {
  const start = soldier.tile;
  const speed = movementSpeed(soldier);
  const blockedByOther = (tile: TileId): boolean => {
    const occ = livingAt(state, tile);
    return occ !== undefined && occ.id !== soldier.id;
  };

  // Tiles reachable within the speed budget (ignoring how circuitous a walk is).
  const bestDepth = new Map<TileId, number>();
  bestDepth.set(start, 0);
  const queue: TileId[] = [start];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const cur = queue[qi]!;
    const depth = bestDepth.get(cur)!;
    if (depth >= speed) continue;
    for (const next of neighbours(cur)) {
      if (blockedByOther(next) || bestDepth.has(next)) continue;
      bestDepth.set(next, depth + 1);
      queue.push(next);
    }
  }
  const reachable = [...bestDepth.keys()];
  const destinationReachable = reachable.includes(destination) && !blockedByOther(destination);

  let allowedEnds: Set<TileId>;
  if (destinationReachable) {
    allowedEnds = new Set<TileId>([destination]);
  } else {
    let min = Number.POSITIVE_INFINITY;
    for (const tile of reachable) {
      min = Math.min(min, distance(tile, destination));
    }
    allowedEnds = new Set(reachable.filter((tile) => distance(tile, destination) === min));
  }

  const options: PathOption[] = [];
  const steps: TileId[] = [];
  let n = 0;
  const record = (endTile: TileId): void => {
    options.push({
      id: `path-${n++}`,
      steps: [...steps],
      endTile,
      distanceToDestination: distance(endTile, destination),
    });
  };
  const walk = (current: TileId, depth: number): void => {
    if (allowedEnds.has(current)) {
      record(current);
    }
    if (depth >= speed) return;
    for (const next of neighbours(current)) {
      if (blockedByOther(next)) continue;
      steps.push(next);
      walk(next, depth + 1);
      steps.pop();
    }
  };
  walk(start, 0);
  return options;
}

/**
 * Legal Grapple order options: melee grapples need one free hand (D51) and an
 * adjacent visible ungrappled enemy; bolas need a held bolas and a visible
 * ungrappled enemy within 3 tiles, with one option per blocker line.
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
        blockers: [],
      });
    }
  }

  const bolasRange = TOOLS.bolas.rangedGrapple ?? 3;
  for (const item of soldier.held) {
    if (!isBolas(item)) continue;
    for (const target of enemies) {
      if (target.grapple !== null) continue;
      const dist = distance(soldier.tile, target.tile);
      if (dist < 1 || dist > bolasRange) continue;
      if (!seesTile(soldier, target.tile)) continue;
      for (const blockers of blockerVariants(state, soldier, target)) {
        options.push({
          id: `grapple-${n++}`,
          label: `Throw bolas at ${target.name}`,
          mode: 'bolas',
          targetId: target.id,
          blockers,
          itemUid: item.uid,
        });
      }
    }
  }
  return options;
}

function fitsNow(state: GameState, soldier: SoldierState, item: Item): boolean {
  return fitsInHands(soldier.held, item, freeHands(state, soldier));
}

/**
 * Legal Loot options: adjacent visible tiles holding a corpse or loose
 * equipment (D17, D38). A corpse offers every carried item and all of each
 * ammunition type; armour is never lootable. Each item can be stowed, or drawn
 * when hand capacity allows.
 */
export function lootOptionsFor(state: GameState, soldier: SoldierState): LootOption[] {
  const options: LootOption[] = [];
  if (!soldier.alive) {
    return options;
  }
  const ammoTypes: readonly AmmunitionId[] = ['arrow', 'bullet'];
  let n = 0;

  for (const tile of neighbours(soldier.tile)) {
    if (!seesTile(soldier, tile)) continue;

    for (const corpse of state.soldiers) {
      if (corpse.alive || corpse.tile !== tile) continue;
      for (const item of [...corpse.held, ...corpse.stowed]) {
        const source = { kind: 'corpseItem' as const, corpseId: corpse.id, itemUid: item.uid };
        options.push({
          id: `loot-${n++}`,
          label: `Loot ${itemName(item)} from ${corpse.name} (stow)`,
          targetTile: tile,
          source,
          place: 'stow',
        });
        if (fitsNow(state, soldier, item)) {
          options.push({
            id: `loot-${n++}`,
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
        options.push({
          id: `loot-${n++}`,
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
      options.push({
        id: `loot-${n++}`,
        label: `Loot ${itemName(item)} (stow)`,
        targetTile: tile,
        source,
        place: 'stow',
      });
      if (fitsNow(state, soldier, item)) {
        options.push({
          id: `loot-${n++}`,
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
 * held/stowed weapon or tool of the giver, plus every whole amount of each
 * ammunition type the giver holds (D37).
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
    for (const item of [...soldier.held, ...soldier.stowed]) {
      options.push({
        id: `give-${n++}`,
        label: `Give ${itemName(item)} to ${ally.name}`,
        targetId: ally.id,
        itemUid: item.uid,
        ammo: null,
      });
    }
    for (const type of ammoTypes) {
      const count = soldier.ammo[type];
      for (let amount = 1; amount <= count; amount += 1) {
        options.push({
          id: `give-${n++}`,
          label: `Give ${amount} ${AMMO[type].name} to ${ally.name}`,
          targetId: ally.id,
          itemUid: null,
          ammo: { type, amount },
        });
      }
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
 * reaction, and no Concussion. Dodge additionally requires not being grappled;
 * Parry lists every held item eligible to parry.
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
    !canSee(defender.tile, defender.facing, attacker.tile, defender.blindness)
  ) {
    return options;
  }
  if (canDodge(defender)) {
    options.push({
      reaction: 'dodge',
      label: `Dodge (d4 > ${encumbranceLevel(defender)})`,
    });
  }
  for (const item of defender.held) {
    if (canParryWith(item)) {
      options.push({
        reaction: 'parry',
        itemUid: item.uid,
        label: `Parry with ${itemName(item)}`,
      });
    }
  }
  return options;
}
