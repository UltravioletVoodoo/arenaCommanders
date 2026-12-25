import type { ArmorId, Item } from '@arena/engine';
import type { SoldierArtId } from './art';

export type SoldierArtSide = 'left' | 'right';

/** The parts of a battle or muster soldier that determine its artwork. */
export interface SoldierAppearance {
  readonly held: readonly Pick<Item, 'kind' | 'id'>[];
  readonly armor: readonly ArmorId[];
}

/** One PNG layer in paint order, from the body up to hands and equipment. */
export interface SoldierArtLayer {
  readonly id: SoldierArtId;
}

type SingleHandedId = 'longsword' | 'axe' | 'dagger' | 'sling' | 'shield' | 'bolas';

const ARMOR_LAYERS: readonly (readonly [ArmorId, SoldierArtId])[] = [
  ['gambeson', 'gambeson'],
  ['chainmail', 'chain'],
  ['fullPlate', 'plate'],
];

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

const TWO_HANDED_IDS: ReadonlySet<Item['id']> = new Set([
  'warhammer',
  'katana',
  'spear',
  'longbow',
]);

function singleHandedId(id: Item['id']): SingleHandedId | null {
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

/** Tools guard the off hand; everything else defaults to the main hand. */
function prefersLeft(id: SingleHandedId): boolean {
  return id === 'shield' || id === 'bolas';
}

function handFor(side: SoldierArtSide): SoldierArtId {
  return side === 'left' ? 'hand-left' : 'hand-right';
}

/**
 * Resolve a soldier snapshot into ordered art layers.
 *
 * Armour always appears lightest to heaviest, regardless of acquisition order.
 * Single-handed items prefer a side (shield/bolas left, everything else right);
 * if both prefer the same side the first in held order keeps it and the second
 * fills the other. The bow and katana images only contain one grip, so their
 * other hand stays drawn as a bare hand.
 */
export function resolveSoldierArt(appearance: SoldierAppearance): SoldierArtLayer[] {
  const layers: SoldierArtLayer[] = [{ id: 'base' }];

  for (const [armorId, artId] of ARMOR_LAYERS) {
    if (appearance.armor.includes(armorId)) layers.push({ id: artId });
  }

  const twoHanded = appearance.held.find((item) => TWO_HANDED_IDS.has(item.id));
  if (twoHanded) {
    switch (twoHanded.id) {
      case 'warhammer':
        layers.push({ id: 'warhammer' });
        break;
      case 'spear':
        layers.push({ id: 'spear' });
        break;
      case 'longbow':
        layers.push({ id: 'hand-right' }, { id: 'bow' });
        break;
      case 'katana':
        layers.push({ id: 'hand-left' }, { id: 'katana-right' });
        break;
      default:
        break;
    }
    return layers;
  }

  const assigned: Record<SoldierArtSide, SingleHandedId | null> = {
    left: null,
    right: null,
  };
  for (const item of appearance.held) {
    const id = singleHandedId(item.id);
    if (!id) continue;
    const preferred: SoldierArtSide = prefersLeft(id) ? 'left' : 'right';
    const other: SoldierArtSide = preferred === 'left' ? 'right' : 'left';
    if (assigned[preferred] === null) assigned[preferred] = id;
    else if (assigned[other] === null) assigned[other] = id;
  }

  for (const side of ['left', 'right'] as const) {
    const id = assigned[side];
    layers.push({ id: id ? SINGLE_HANDED_ART[id][side] : handFor(side) });
  }
  return layers;
}
