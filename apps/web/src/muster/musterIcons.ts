import type { ArmorId } from '@arena/engine';
import { AMMO_GLYPHS, EQUIPMENT_GLYPHS } from '../tokens/glyphs';
import type { MusterItem, ShopItem } from './roster';

function glyphFrame(inner: string, className = 'gear-svg'): string {
  return `<svg class="${className}" viewBox="-10 -10 20 20" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
}

const ARMOR_PATHS: Readonly<Record<ArmorId, string>> = {
  gambeson: `
    <path d="M-6.4 -6 L-3 -8 L0 -6.4 L3 -8 L6.4 -6 L5.2 1.4 L6 8 H-6 L-5.2 1.4 Z" fill="currentColor" fill-opacity="0.14"/>
    <path d="M0 -6.4 V8 M-4.4 -1.6 H4.4 M-4.7 2.6 H4.7 M-2.5 -4 V6 M2.5 -4 V6" stroke-width="0.8" stroke-opacity="0.75"/>
  `,
  chainmail: `
    <path d="M-6.4 -6 L-3 -8 L0 -6.4 L3 -8 L6.4 -6 L5.2 1.4 L6 8 H-6 L-5.2 1.4 Z" fill="currentColor" fill-opacity="0.18"/>
    <path d="M-4.8 -4.2 H4.8 M-5 -1.6 H5 M-5 1 H5 M-4.6 3.6 H4.6 M-4.4 5.8 H4.4 M-2.6 -6 V7.4 M1.4 -6 V7.4" stroke-width="0.7" stroke-opacity="0.8"/>
  `,
  fullPlate: `
    <path d="M-7.2 -6.2 L-3 -8.2 L0 -6.2 L3 -8.2 L7.2 -6.2 L6 -1.4 L4.3 0.8 L5.2 7.8 H-5.2 L-4.3 0.8 L-6 -1.4 Z" fill="currentColor" fill-opacity="0.22"/>
    <path d="M0 -6.2 V7.8 M-4.3 0.8 H4.3 M-5.7 -3 H-2.2 M2.2 -3 H5.7" stroke-width="0.8" stroke-opacity="0.8"/>
  `,
};

export function armorGlyphSvg(id: ArmorId): string {
  return glyphFrame(ARMOR_PATHS[id], 'gear-svg armor-svg');
}

export function gearGlyphSvg(item: MusterItem): string {
  return glyphFrame(EQUIPMENT_GLYPHS[item.id], 'gear-svg');
}

export function ammoGlyphSvg(type: 'arrow' | 'bullet'): string {
  return glyphFrame(AMMO_GLYPHS[type], 'gear-svg');
}

export function shopGlyphSvg(item: ShopItem): string {
  return item.kind === 'armor' ? armorGlyphSvg(item.id) : gearGlyphSvg(item);
}
