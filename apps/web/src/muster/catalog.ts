import { ARMOR, type ArmorId, type ToolId, type WeaponId } from '@arena/engine';
import {
  itemHands,
  shopItemCost,
  shopItemName,
  shopItemWeight,
  type ShopItem,
} from './roster';

const WEAPON_NOTES: Readonly<Record<WeaponId, string>> = {
  longsword:
    'Automatically picks piercing against piercing-vulnerable armour, otherwise slashing; unarmoured targets take slashing. A slashing blow uses bludgeoning to damage bludgeoning-vulnerable armour.',
  axe: 'Bludgeoning, with slashing as a secondary for armour damage. May be thrown up to 3 tiles.',
  warhammer:
    'Two-handed. Brutal: armour or a parry that stops all damage still leaves a minor injury.',
  katana: 'Two-handed. Deadly: against an unarmoured target the injury is upgraded one step.',
  spear:
    'Two-handed. Reaching: attacks only targets exactly 2 tiles away, never adjacent ones. May be thrown 3 tiles.',
  dagger:
    'Light and throwable. A slashing attack is a Flurry of two downgraded strikes; piercing may Backstab.',
  longbow:
    'Two-handed. Shoots up to 5 tiles with arrows, never at adjacent targets. Its improvised bash is a melee bludgeon that needs no arrow.',
  sling: 'Shoots up to 3 tiles with bullets, never at adjacent targets. Cannot parry.',
};

const TOOL_NOTES: Readonly<Record<ToolId, string>> = {
  shield: 'Occupies one hand. May be used to parry; it has 5 durability.',
  bolas:
    'Occupies one hand. Throw at a target 2–3 tiles away to grapple them; intervening soldiers can block. Cannot parry.',
};

const ARMOR_NOTES: Readonly<Record<ArmorId, string>> = {
  gambeson:
    'Padded layer. Protects 1 slashing and 2 bludgeoning. Vulnerable to slashing; fails after 1 damaging hit.',
  chainmail:
    'Mail layer. Protects 2 slashing and 2 piercing. Vulnerable to piercing; fails after 2 damaging hits.',
  fullPlate:
    'Heavy plate. Protects 3 slashing, 2 piercing and 2 bludgeoning. Vulnerable to bludgeoning; fails after 3 damaging hits.',
};

export function shopItemDescription(item: ShopItem): string {
  if (item.kind === 'weapon') return WEAPON_NOTES[item.id];
  if (item.kind === 'tool') return TOOL_NOTES[item.id];
  return ARMOR_NOTES[item.id];
}

/** Short line of facts for an armory row. */
export function shopItemMeta(item: ShopItem): string {
  const weight = `${shopItemWeight(item)} lb`;
  if (item.kind === 'armor') {
    return `${weight} · worn · ${ARMOR[item.id].grade} hit${ARMOR[item.id].grade === 1 ? '' : 's'} to fail`;
  }
  return `${weight} · ${itemHands(item) === 2 ? 'two hands' : 'one hand'}`;
}

/** Price and handling facts for the armory detail panel. */
export function shopItemFacts(item: ShopItem): string {
  const cost = shopItemCost(item);
  const parts: string[] = [`${cost} coin${cost === 1 ? '' : 's'}`, `${shopItemWeight(item)} lb`];
  if (item.kind === 'armor') {
    parts.push('worn (no hands)');
  } else {
    parts.push(itemHands(item) === 2 ? 'two hands' : 'one hand');
  }
  return parts.join(' · ');
}

/** Display name for any armory entry. */
export function shopItemLabel(item: ShopItem): string {
  return shopItemName(item);
}

export const AMMO_NOTES = {
  arrow:
    'Sold in bundles of 10 for 1 coin each, up to 2 bundles. Each arrow weighs 1 lb. Pick a bundle and click a soldier, or use the − / + buttons on a card; Longbows consume arrows when shooting.',
  bullet:
    'One bundle of 10 bullets, free, for Slings only. Each bullet weighs 5 lb, so a full bundle adds 50 lb. Pick the bundle and click a soldier, or use the − / + buttons on a card.',
} as const;
