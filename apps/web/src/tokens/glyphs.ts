import type { AmmunitionId, Item, ToolId, WeaponId } from '@arena/engine';

/** Every holdable item id doubles as its glyph id. */
export type EquipmentGlyphId = WeaponId | ToolId;

export function equipmentGlyphId(item: Item): EquipmentGlyphId {
  return item.id;
}

/**
 * Compact monochrome glyphs drawn in a ±8.4 box around the origin. They are
 * rendered inside a dark chip with `currentColor` as the ink, so the same
 * paths work for both owners and every token variant.
 */
export const EQUIPMENT_GLYPHS: Readonly<Record<EquipmentGlyphId, string>> = {
  longsword: `
    <path d="M0 -8.4 L2.2 -4.4 V2.6 H-2.2 V-4.4 Z" fill="currentColor" stroke="none"/>
    <rect x="-5" y="2.5" width="10" height="1.9" rx="0.95" fill="currentColor" stroke="none"/>
    <path d="M0 4.4 V7.1"/>
    <circle cx="0" cy="7.6" r="1.25" fill="currentColor" stroke="none"/>
  `,
  axe: `
    <path d="M-1 -7.4 V7.6" stroke-width="1.9"/>
    <path d="M-1.2 -7 C2.6 -8 6.6 -6 7.2 -3.4 C7.6 -1.4 5.6 -0.1 3.1 0.1 L-1.2 0.1 Z" fill="currentColor" stroke="none"/>
  `,
  warhammer: `
    <path d="M0 -2.4 V7.6" stroke-width="1.9"/>
    <rect x="-6.2" y="-7.3" width="12.4" height="5.2" rx="1.2" fill="currentColor" stroke="none"/>
    <path d="M0 -8.6 L1.5 -7.3 H-1.5 Z" fill="currentColor" stroke="none"/>
  `,
  katana: `
    <path d="M6.2 -7.4 C2.6 -6.8 -0.4 -4.2 -1.9 -0.8" stroke-width="2.1"/>
    <path d="M-3.4 -1.1 L-1.2 1.3" stroke-width="1.8"/>
    <path d="M-2.3 0.4 L-5.6 4.3" stroke-width="2"/>
    <circle cx="-5.9" cy="4.7" r="1.1" fill="currentColor" stroke="none"/>
  `,
  spear: `
    <path d="M0 -1 V7.8" stroke-width="1.7"/>
    <path d="M0 -8.6 C2.5 -5.8 2.5 -3.6 0 -1.2 C-2.5 -3.6 -2.5 -5.8 0 -8.6 Z" fill="currentColor" stroke="none"/>
    <path d="M-1.7 -1.4 H1.7" stroke-width="1.6"/>
  `,
  dagger: `
    <path d="M6.1 -7.1 L2.1 0.4 L-0.3 -1.4 Z" fill="currentColor" stroke="none"/>
    <path d="M-0.7 -1.7 L2.5 0.7" stroke-width="1.7"/>
    <path d="M0.8 -0.4 L-2.2 3.2" stroke-width="1.9"/>
    <circle cx="-2.5" cy="3.6" r="1.05" fill="currentColor" stroke="none"/>
  `,
  longbow: `
    <path d="M-2 -7.6 C6 -4.6 6 4.6 -2 7.6" stroke-width="1.9"/>
    <path d="M-2 -7.6 V7.6" stroke-width="1.1"/>
    <path d="M-6.2 0 H2.6" stroke-width="1.3"/>
    <path d="M1 -1.4 L2.8 0 L1 1.4" stroke-width="1.3"/>
  `,
  sling: `
    <path d="M-6.6 -6.6 L-1.6 2.2 M6.6 -6.6 L1.6 2.2" stroke-width="1.5"/>
    <path d="M-3.2 3.4 Q0 7.2 3.2 3.4" stroke-width="1.7"/>
    <circle cx="0" cy="3.6" r="1.9" fill="currentColor" stroke="none"/>
  `,
  shield: `
    <path d="M0 -7.4 L5.8 -5.3 V-0.4 C5.8 3.5 2.5 6.1 0 7.4 C-2.5 6.1 -5.8 3.5 -5.8 -0.4 V-5.3 Z" fill="currentColor" fill-opacity="0.24" stroke-width="1.7"/>
    <path d="M0 -6 V5.6 M-4.3 -1.8 H4.3" stroke-width="1.1" stroke-opacity="0.85"/>
  `,
  bolas: `
    <path d="M0 -4.4 L-4.4 2.9 M0 -4.4 L4.4 2.9 M-3.6 4 H3.6" stroke-width="1.3"/>
    <circle cx="0" cy="-5.6" r="1.9" fill="currentColor" stroke="none"/>
    <circle cx="-5.4" cy="4" r="1.9" fill="currentColor" stroke="none"/>
    <circle cx="5.4" cy="4" r="1.9" fill="currentColor" stroke="none"/>
  `,
};

/** Loose ammunition pile glyphs, shared by the muster shop and board markers. */
export const AMMO_GLYPHS: Readonly<Record<AmmunitionId, string>> = {
  arrow: `
    <path d="M-6.4 6.4 L5.4 -5.4" stroke-width="1.4"/>
    <path d="M1.2 -5.8 L5.8 -5.8 L5.8 -1.2 M-6.2 1.4 L-1.6 6.2 M-6.6 4.4 L-4.4 6.6" stroke-width="1.3"/>
    <path d="M-4.4 -4.8 L4.8 4.4 M-6 1 L-1 6" stroke-opacity="0.4" stroke-width="0.9"/>
  `,
  bullet: `
    <circle cx="-3.7" cy="3.4" r="2.7" fill="currentColor" fill-opacity="0.2"/>
    <circle cx="3.7" cy="3.4" r="2.7" fill="currentColor" fill-opacity="0.2"/>
    <circle cx="0" cy="-3.7" r="2.7" fill="currentColor" fill-opacity="0.2"/>
  `,
};
