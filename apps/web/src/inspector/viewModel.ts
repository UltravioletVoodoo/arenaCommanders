import {
  AMMO,
  ARMOR,
  DEATH_THRESHOLDS,
  INJURY_DEFS,
  ORDER_LABELS,
  THROW_RANGE,
  TOOLS,
  WEAPONS,
  canDodge,
  carriedWeight,
  encumbranceLevel,
  freeHands,
  handCapacity,
  hasProperty,
  hasPuncturedOrgan,
  injurySeverityCounts,
  itemName,
  layerProtection,
  meleeGrappleCount,
  meleeReachOf,
  missThreshold,
  movementSpeed,
  ordersEquivalentForActivation,
  protection,
  vulnerability,
  type ArmorId,
  type ArmorStack,
  type AmmunitionId,
  type DamageType,
  type GameState,
  type InjuryCard,
  type InjuryKind,
  type InjurySeverity,
  type Item,
  type Order,
  type PlayerId,
  type SoldierState,
  type TileId,
  type WeaponId,
  type WeaponProperty,
} from '@arena/engine';
import {
  activeConditions,
  woundState,
  type ConditionView,
  type WoundState,
} from '../soldiers/status';
import { equipmentGlyphId, type EquipmentGlyphId } from '../tokens/glyphs';
import { weaponInjuryTypes } from '../ui/damageBadges';
import { soldierLetter } from '../tokens/model';

/* ------------------------------------------------------------------ */
/* View model types                                                    */
/* ------------------------------------------------------------------ */

export interface InspectorIdentity {
  readonly id: string;
  readonly name: string;
  readonly letter: string;
  readonly owner: PlayerId;
  readonly ownerLabel: string;
  readonly subtitle: string;
  readonly alive: boolean;
  readonly woundState: WoundState;
}

export interface WoundTrackView {
  readonly severity: InjurySeverity;
  readonly label: string;
  readonly count: number;
  readonly limit: number;
}

export interface WoundGroupView {
  readonly kind: InjuryKind;
  readonly name: string;
  readonly severity: InjurySeverity;
  readonly count: number;
  readonly effect: string;
  readonly note: string | null;
}

export interface EquipmentItemView {
  readonly uid: string;
  readonly glyphId: EquipmentGlyphId;
  /** Weapon identity for damage-type badges; null for tools. */
  readonly weaponId: WeaponId | null;
  readonly name: string;
  readonly hp: number | null;
  readonly maxHp: number | null;
  readonly durabilityLabel: string;
  readonly meta: string;
  readonly properties: readonly string[];
}

export interface ArmorLayerView {
  readonly id: ArmorId;
  readonly name: string;
  readonly damage: number;
  readonly grade: number;
  readonly outer: boolean;
  readonly protection: Readonly<Record<DamageType, number>>;
}

export interface ArmorSummaryView {
  readonly layers: readonly ArmorLayerView[];
  readonly totalProtection: Readonly<Record<DamageType, number>>;
  readonly vulnerableTo: DamageType | null;
}

export interface AmmoView {
  readonly id: AmmunitionId;
  readonly name: string;
  readonly count: number;
}

export interface DerivedStatView {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

export interface OrderView {
  readonly index: number;
  readonly label: string;
}

export interface InspectorView {
  readonly identity: InspectorIdentity;
  readonly conditions: readonly ConditionView[];
  readonly wounds: {
    readonly tracks: readonly WoundTrackView[];
    readonly groups: readonly WoundGroupView[];
  };
  readonly equipment: {
    readonly held: readonly EquipmentItemView[];
    readonly stowed: readonly EquipmentItemView[];
    readonly armor: ArmorSummaryView;
    readonly ammo: readonly AmmoView[];
  };
  readonly derived: readonly DerivedStatView[];
  /** Viewer's own planned orders only; null when hidden or not planned. */
  readonly orders: readonly OrderView[] | null;
}

export interface HoverSummary {
  readonly name: string;
  readonly letter: string;
  readonly owner: PlayerId;
  readonly ownerLabel: string;
  readonly alive: boolean;
  readonly conditions: readonly string[];
  readonly held: string;
}

/** Hover content for one tile: an optional living soldier plus loose items. */
export interface TileHoverSummary {
  readonly soldier: HoverSummary | null;
  readonly items: readonly string[];
}

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

export const DAMAGE_TYPE_LABELS: Readonly<Record<DamageType, string>> = {
  slashing: 'Slashing',
  piercing: 'Piercing',
  bludgeoning: 'Bludgeoning',
};

const SEVERITY_ORDER: readonly InjurySeverity[] = ['minor', 'major', 'critical'];

const SEVERITY_LABELS: Readonly<Record<InjurySeverity, string>> = {
  minor: 'Minor',
  major: 'Major',
  critical: 'Critical',
};

const INJURY_EFFECTS: Readonly<Record<InjuryKind, string>> = {
  bleeding:
    'Adds one Bleeding card at the end of each of this soldier’s activations (starting with the next) until stopped.',
  fleshWound: 'Attack miss threshold +7 per card (miss on 1–8, then 1–15).',
  severedArm: 'Loses an arm; drops what that arm was holding.',
  impaled: 'Encumbrance +1 per card.',
  blinded: 'Loses one outer vision sector per card.',
  puncturedOrgan: 'Plans and executes only one order per turn.',
  dazed:
    'Swaps the two orders of the next full activation; expires at the end of that round.',
  brokenLeg: 'Halves movement speed; two or more Broken Legs set speed to 0.',
  concussed: 'Cannot make reactions.',
};

const PROPERTY_LABELS: Readonly<Record<WeaponProperty, string>> = {
  versatile: 'Versatile',
  throwable: 'Throwable',
  brutal: 'Brutal',
  deadly: 'Deadly',
  reaching: 'Reaching',
  flurry: 'Flurry',
  backstab: 'Backstab',
  improvised: 'Improvised melee',
  requiresAmmunition: 'Uses ammunition',
  cannotParry: 'Cannot parry',
};

/* ------------------------------------------------------------------ */
/* Builders                                                            */
/* ------------------------------------------------------------------ */

function buildItemView(item: Item): EquipmentItemView {
  const isWeapon = item.kind === 'weapon';
  const parts: string[] = [];
  let properties: string[] = [];

  if (isWeapon) {
    const spec = WEAPONS[item.id];
    parts.push(`${spec.hands} hand${spec.hands === 1 ? '' : 's'}`);
    const primary = weaponInjuryTypes(item.id)
      .map((type) => DAMAGE_TYPE_LABELS[type])
      .join(' / ');
    const secondary = spec.secondary ? ` (secondary ${DAMAGE_TYPE_LABELS[spec.secondary]})` : '';
    parts.push(`${primary}${secondary}`);
    const reach = meleeReachOf(item);
    if (reach !== null) {
      parts.push(`Reach ${reach}`);
      parts.push(`Length ${spec.length}`);
    }
    if (spec.ranged !== undefined) parts.push(`Range ${spec.ranged}`);
    if (hasProperty(spec, 'throwable')) parts.push(`Throw ${THROW_RANGE}`);
    parts.push(`Weight ${spec.weight}`);
    properties = spec.properties.map((property) => PROPERTY_LABELS[property]);
  } else {
    const spec = TOOLS[item.id];
    parts.push(`${spec.hands} hand`);
    if (spec.canParry) parts.push('Can parry');
    if (spec.rangedGrapple !== undefined) parts.push(`Ranged grapple ${spec.rangedGrapple}`);
    parts.push(`Weight ${spec.weight}`);
  }

  const maxHp = isWeapon ? WEAPONS[item.id].hp : TOOLS[item.id].hp;
  const hp = item.hp;
  const durabilityLabel =
    hp === null || maxHp === null ? 'Indestructible' : `${hp} / ${maxHp}`;

  return {
    uid: item.uid,
    glyphId: equipmentGlyphId(item),
    weaponId: isWeapon ? item.id : null,
    name: itemName(item),
    hp,
    maxHp,
    durabilityLabel,
    meta: parts.join(' · '),
    properties,
  };
}

function buildArmorView(stack: ArmorStack): ArmorSummaryView {
  const layers: ArmorLayerView[] = stack.map((layer, index) => {
    const spec = ARMOR[layer.id];
    return {
      id: layer.id,
      name: spec.name,
      damage: layer.damage,
      grade: spec.grade,
      outer: index === stack.length - 1,
      protection: {
        slashing: layerProtection(layer, 'slashing'),
        piercing: layerProtection(layer, 'piercing'),
        bludgeoning: layerProtection(layer, 'bludgeoning'),
      },
    };
  });
  layers.reverse();

  const totalProtection: Record<DamageType, number> = {
    slashing: protection(stack, 'slashing'),
    piercing: protection(stack, 'piercing'),
    bludgeoning: protection(stack, 'bludgeoning'),
  };

  return {
    layers,
    totalProtection,
    vulnerableTo: vulnerability(stack),
  };
}

function dazedNote(cards: readonly InjuryCard[]): string | null {
  const queued = cards.some((card) => card.expiresRound === undefined);
  const expiring = cards
    .map((card) => card.expiresRound)
    .filter((round): round is number => round !== undefined);
  const parts: string[] = [];
  if (queued) parts.push('swaps orders next activation');
  if (expiring.length > 0) {
    parts.push(`swaps orders until end of round ${Math.max(...expiring)}`);
  }
  return parts.length > 0 ? parts.join('; ') : null;
}

function buildWounds(soldier: SoldierState): InspectorView['wounds'] {
  const counts = injurySeverityCounts(soldier);
  const tracks: WoundTrackView[] = SEVERITY_ORDER.map((severity) => ({
    severity,
    label: SEVERITY_LABELS[severity],
    count: counts[severity],
    limit: DEATH_THRESHOLDS[severity],
  }));

  const cardsByKind = new Map<InjuryKind, InjuryCard[]>();
  for (const card of soldier.injuries) {
    const list = cardsByKind.get(card.kind) ?? [];
    list.push(card);
    cardsByKind.set(card.kind, list);
  }

  const canonicalOrder = Object.keys(INJURY_DEFS) as InjuryKind[];
  const groups: WoundGroupView[] = [];
  for (const kind of canonicalOrder) {
    const cards = cardsByKind.get(kind);
    if (!cards || cards.length === 0) continue;
    const def = INJURY_DEFS[kind];
    groups.push({
      kind,
      name: def.name,
      severity: def.severity,
      count: cards.length,
      effect: INJURY_EFFECTS[kind],
      note: kind === 'dazed' ? dazedNote(cards) : null,
    });
  }
  groups.sort((a, b) => {
    const bySeverity =
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (bySeverity !== 0) return bySeverity;
    return canonicalOrder.indexOf(a.kind) - canonicalOrder.indexOf(b.kind);
  });

  return { tracks, groups };
}

function describeOrder(order: Order, soldier: SoldierState): string {
  switch (order.kind) {
    case 'move':
      // Tile numbers stay hidden from players (D1); the board shows the hex.
      return 'Move';
    case 'switch': {
      const nameOf = (uid: string): string => {
        const item = [...soldier.held, ...soldier.stowed].find((i) => i.uid === uid);
        return item ? itemName(item) : uid;
      };
      const parts: string[] = [];
      if (order.stow !== undefined) parts.push(`stow ${nameOf(order.stow)}`);
      if (order.draw !== undefined) parts.push(`draw ${nameOf(order.draw)}`);
      return parts.length > 0 ? `Switch Equipment — ${parts.join(', ')}` : 'Switch Equipment';
    }
    default:
      return ORDER_LABELS[order.kind];
  }
}

function buildDerived(state: GameState, soldier: SoldierState): DerivedStatView[] {
  const weight = carriedWeight(soldier);
  const encumbrance = encumbranceLevel(soldier);
  const miss = missThreshold(soldier);
  const free = freeHands(state, soldier);
  const capacity = handCapacity(state, soldier);

  const handNotes: string[] = [];
  if (soldier.armsLost > 0) {
    handNotes.push(`${soldier.armsLost} arm${soldier.armsLost === 1 ? '' : 's'} lost`);
  }
  if (meleeGrappleCount(state, soldier.id) > 0) handNotes.push('holding a grapple');

  return [
    {
      key: 'encumbrance',
      label: 'Encumbrance',
      value: `Level ${encumbrance}`,
      detail: `Carried weight ${weight}`,
    },
    {
      key: 'move',
      label: 'Move',
      value: `${movementSpeed(soldier)} tile${movementSpeed(soldier) === 1 ? '' : 's'}`,
    },
    {
      key: 'dodge',
      label: 'Dodge',
      value: canDodge(soldier) ? `d4 > ${encumbrance}` : 'Unavailable',
      detail: canDodge(soldier) ? undefined : 'Grappled',
    },
    {
      key: 'miss',
      label: 'Miss roll',
      value: miss <= 1 ? '1 on d20' : `1–${miss} on d20`,
    },
    {
      key: 'hands',
      label: 'Hands',
      value: `${free} free of ${capacity}`,
      detail: handNotes.length > 0 ? handNotes.join(' · ') : undefined,
    },
  ];
}

export function buildInspectorView(
  state: GameState,
  soldier: SoldierState,
  viewer: PlayerId | null,
): InspectorView {
  const ownerLabel = `Player ${soldier.owner + 1}`;
  const letter = soldierLetter(soldier.index);
  const plannedOrders =
    soldier.orders !== null &&
    hasPuncturedOrgan(soldier) &&
    ordersEquivalentForActivation(state, soldier, soldier.orders[0], soldier.orders[1])
      ? [soldier.orders[0]]
      : soldier.orders;
  const orders =
    viewer !== null && viewer === soldier.owner && plannedOrders !== null
      ? plannedOrders.map((order, index) => ({
          index,
          label: describeOrder(order, soldier),
        }))
      : null;

  return {
    identity: {
      id: soldier.id,
      name: soldier.name,
      letter,
      owner: soldier.owner,
      ownerLabel,
      subtitle: `${ownerLabel} · Soldier ${letter}`,
      alive: soldier.alive,
      woundState: woundState(soldier),
    },
    conditions: activeConditions(state, soldier),
    wounds: buildWounds(soldier),
    equipment: {
      held: soldier.held.map(buildItemView),
      stowed: soldier.stowed.map(buildItemView),
      armor: buildArmorView(soldier.armor),
      ammo: (Object.keys(AMMO) as AmmunitionId[]).map((id) => ({
        id,
        name: AMMO[id].name,
        count: soldier.ammo[id],
      })),
    },
    derived: buildDerived(state, soldier),
    orders,
  };
}

export function buildHoverSummary(state: GameState, soldier: SoldierState): HoverSummary {
  return {
    name: soldier.name,
    letter: soldierLetter(soldier.index),
    owner: soldier.owner,
    ownerLabel: `Player ${soldier.owner + 1}`,
    alive: soldier.alive,
    conditions: activeConditions(state, soldier).map((condition) => condition.label),
    held: soldier.held.length > 0 ? soldier.held.map((item) => itemName(item)).join(' + ') : 'Unarmed',
  };
}

/** Loose equipment and ammunition piles on a tile, grouping duplicates. */
export function groundContentsAt(state: GameState, tile: TileId): string[] {
  const counts = new Map<string, { readonly label: string; count: number }>();
  const add = (key: string, label: string, amount = 1): void => {
    const existing = counts.get(key);
    if (existing) existing.count += amount;
    else counts.set(key, { label, count: amount });
  };
  for (const ground of state.groundItems) {
    if (ground.tile !== tile) continue;
    add(`item:${ground.item.id}`, itemName(ground.item));
  }
  for (const pile of state.groundAmmo) {
    if (pile.tile !== tile || pile.count <= 0) continue;
    add(`ammo:${pile.ammo}`, AMMO[pile.ammo].name, pile.count);
  }
  return [...counts.values()].map((entry) =>
    entry.count > 1 ? `${entry.label} ×${entry.count}` : entry.label,
  );
}

export function buildTileHoverSummary(
  state: GameState,
  tile: TileId,
  soldier: SoldierState | null,
): TileHoverSummary {
  return {
    soldier: soldier === null ? null : buildHoverSummary(state, soldier),
    items: groundContentsAt(state, tile),
  };
}
