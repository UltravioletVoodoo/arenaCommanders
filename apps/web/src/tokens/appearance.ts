import {
  heldArmLayout,
  type ArmSide,
  type ArmorId,
  type HandItem,
} from '@arena/engine';
import type { SoldierArtId } from './art';

export type SoldierArtSide = 'left' | 'right';

/** The parts of a battle or muster soldier that determine its artwork. */
export interface SoldierAppearance {
  readonly held: readonly HandItem[];
  readonly armor: readonly ArmorId[];
  /** A living soldier with one arm gone; null/omitted keeps the intact art. */
  readonly lostArm?: ArmSide | null;
}

/** One PNG layer in paint order. */
export interface SoldierArtLayer {
  readonly id: SoldierArtId;
}

type SingleHandedId = 'longsword' | 'axe' | 'dagger' | 'sling' | 'shield' | 'bolas';
type ArmorTier = 'gambeson' | 'mail' | 'plate';

const INTACT_ARMOR_LAYERS: readonly (readonly [ArmorId, SoldierArtId])[] = [
  ['gambeson', 'gambeson'],
  ['chainmail', 'chain'],
  ['fullPlate', 'plate'],
];

/** Composite body layers are additive: the unarmoured cut body is always first. */
const SEVERED_BODY_ART: Readonly<
  Record<SoldierArtSide, Readonly<Record<'none' | ArmorTier, SoldierArtId>>>
> = {
  left: {
    none: 'severed-body-left-none',
    gambeson: 'severed-body-left-gambeson',
    mail: 'severed-body-left-mail',
    plate: 'severed-body-left-plate',
  },
  right: {
    none: 'severed-body-right-none',
    gambeson: 'severed-body-right-gambeson',
    mail: 'severed-body-right-mail',
    plate: 'severed-body-right-plate',
  },
};

/** Gambeson has no arm artwork: it covers the torso only. */
const SEVERED_ARM_ART: Readonly<
  Record<SoldierArtSide, Readonly<Record<'none' | Exclude<ArmorTier, 'gambeson'>, SoldierArtId>>>
> = {
  left: {
    none: 'severed-arm-left-none',
    mail: 'severed-arm-left-mail',
    plate: 'severed-arm-left-plate',
  },
  right: {
    none: 'severed-arm-right-none',
    mail: 'severed-arm-right-mail',
    plate: 'severed-arm-right-plate',
  },
};

const SINGLE_HANDED_ART: Readonly<
  Record<SingleHandedId, Readonly<Record<SoldierArtSide, SoldierArtId>>>
> = {
  longsword: { left: 'longsword-left', right: 'longsword-right' },
  axe: { left: 'axe-left', right: 'axe-right' },
  dagger: { left: 'dagger-left', right: 'dagger-right' },
  sling: { left: 'sling-left', right: 'sling-right' },
  shield: { left: 'shield-left', right: 'shield-right' },
  bolas: { left: 'bolas-left', right: 'bolas-right' },
};

function singleHandedId(id: HandItem['id']): SingleHandedId | null {
  switch (id) {
    case 'longsword':
    case 'axe':
    case 'dagger':
    case 'sling':
    case 'shield':
    case 'bolas':
      return id;
    default:
      return null;
  }
}

function handFor(side: SoldierArtSide): SoldierArtId {
  return side === 'left' ? 'hand-left' : 'hand-right';
}

function singleHandedLayer(item: HandItem, side: SoldierArtSide): SoldierArtLayer | null {
  const id = singleHandedId(item.id);
  return id ? { id: SINGLE_HANDED_ART[id][side] } : null;
}

/** A two-handed weapon layer plus the hand left bare by its grip artwork. */
function twoHandedLayers(item: HandItem): {
  readonly equipment: SoldierArtLayer | null;
  readonly bareSide: SoldierArtSide | null;
} {
  switch (item.id) {
    case 'warhammer':
      return { equipment: { id: 'warhammer' }, bareSide: null };
    case 'spear':
      return { equipment: { id: 'spear' }, bareSide: null };
    case 'longbow':
      return { equipment: { id: 'bow' }, bareSide: 'right' };
    case 'katana':
      return { equipment: { id: 'katana-right' }, bareSide: 'left' };
    default:
      return { equipment: null, bareSide: null };
  }
}

function intactArmorLayers(armor: readonly ArmorId[]): SoldierArtLayer[] {
  const layers: SoldierArtLayer[] = [];
  for (const [armorId, artId] of INTACT_ARMOR_LAYERS) {
    if (armor.includes(armorId)) layers.push({ id: artId });
  }
  return layers;
}

/** The cut body uses every worn armour overlay, with the bare cut body underneath. */
function severedBodyLayers(side: SoldierArtSide, armor: readonly ArmorId[]): SoldierArtLayer[] {
  const layers: SoldierArtLayer[] = [{ id: SEVERED_BODY_ART[side].none }];
  if (armor.includes('gambeson')) layers.push({ id: SEVERED_BODY_ART[side].gambeson });
  if (armor.includes('chainmail')) layers.push({ id: SEVERED_BODY_ART[side].mail });
  if (armor.includes('fullPlate')) layers.push({ id: SEVERED_BODY_ART[side].plate });
  return layers;
}

/** Cut-arm armour mirrors the intact arm layers; gambeson never appears here. */
function severedArmLayers(side: SoldierArtSide, armor: readonly ArmorId[]): SoldierArtLayer[] {
  const layers: SoldierArtLayer[] = [{ id: SEVERED_ARM_ART[side].none }];
  if (armor.includes('chainmail')) layers.push({ id: SEVERED_ARM_ART[side].mail });
  if (armor.includes('fullPlate')) layers.push({ id: SEVERED_ARM_ART[side].plate });
  return layers;
}

function resolveIntactArt(appearance: SoldierAppearance): SoldierArtLayer[] {
  const equipment: SoldierArtLayer[] = [];
  const bareHands: SoldierArtLayer[] = [];
  const layout = heldArmLayout(appearance.held);

  if (layout.twoHanded) {
    const twoHanded = twoHandedLayers(layout.twoHanded);
    if (twoHanded.equipment) equipment.push(twoHanded.equipment);
    if (twoHanded.bareSide) bareHands.push({ id: handFor(twoHanded.bareSide) });
  } else {
    for (const side of ['left', 'right'] as const) {
      const item = layout[side];
      const layer = item ? singleHandedLayer(item, side) : null;
      if (layer) equipment.push(layer);
      else bareHands.push({ id: handFor(side) });
    }
  }

  return [
    ...equipment,
    { id: 'base' },
    ...intactArmorLayers(appearance.armor),
    ...bareHands,
  ];
}

function resolveSeveredBodyArt(appearance: SoldierAppearance): SoldierArtLayer[] {
  const lost = appearance.lostArm!;
  const survivor = lost === 'left' ? 'right' : 'left';
  const layout = heldArmLayout(appearance.held, lost);
  const survivorItem = layout[survivor];
  const equipment: SoldierArtLayer[] = [];
  if (survivorItem) {
    const layer = singleHandedLayer(survivorItem, survivor);
    if (layer) equipment.push(layer);
  }

  return [
    ...equipment,
    ...severedBodyLayers(lost, appearance.armor),
    ...(survivorItem ? [] : [{ id: handFor(survivor) }]),
  ];
}

/**
 * Resolve a soldier snapshot into ordered body/token art layers.
 *
 * Intact soldiers keep the shared base-and-armour composites. A severed
 * soldier instead stacks the matching cut-body composites, with armour drawn
 * additively over the bare cut body, and draws any surviving item in the hand
 * that remains.
 */
export function resolveSoldierArt(appearance: SoldierAppearance): SoldierArtLayer[] {
  return appearance.lostArm ? resolveSeveredBodyArt(appearance) : resolveIntactArt(appearance);
}

/**
 * The detached overlay for the lost arm: everything that leaves with it.
 *
 * `appearance.held` is the equipment held before the arm was lost. Equipment
 * on that side sits under the cut arm exactly as it sat under the intact body;
 * a bare hand sits on top. A two-handed weapon always leaves with the arm, and
 * the hand its grip artwork left bare joins it when that side is cut.
 */
export function resolveDetachedArmArt(
  appearance: SoldierAppearance,
  side: ArmSide,
): SoldierArtLayer[] {
  const equipment: SoldierArtLayer[] = [];
  const bareHands: SoldierArtLayer[] = [];
  const layout = heldArmLayout(appearance.held);

  if (layout.twoHanded) {
    const twoHanded = twoHandedLayers(layout.twoHanded);
    if (twoHanded.equipment) equipment.push(twoHanded.equipment);
    if (twoHanded.bareSide === side) bareHands.push({ id: handFor(side) });
  } else {
    const item = layout[side];
    const layer = item ? singleHandedLayer(item, side) : null;
    if (layer) equipment.push(layer);
    else bareHands.push({ id: handFor(side) });
  }

  return [...equipment, ...severedArmLayers(side, appearance.armor), ...bareHands];
}
