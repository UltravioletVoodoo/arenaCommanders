import type { ArmorId } from '@arena/engine';
import { EQUIPMENT_GLYPHS } from '../tokens/glyphs';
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

const AMMO_PATHS = {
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

export function armorGlyphSvg(id: ArmorId): string {
  return glyphFrame(ARMOR_PATHS[id], 'gear-svg armor-svg');
}

export function gearGlyphSvg(item: MusterItem): string {
  return glyphFrame(EQUIPMENT_GLYPHS[item.id], 'gear-svg');
}

export function ammoGlyphSvg(type: 'arrow' | 'bullet'): string {
  return glyphFrame(AMMO_PATHS[type], 'gear-svg');
}

export function shopGlyphSvg(item: ShopItem): string {
  return item.kind === 'armor' ? armorGlyphSvg(item.id) : gearGlyphSvg(item);
}

/**
 * A plain front-facing wooden mannequin on a plinth. Worn armour layers are
 * drawn over the body, outermost last, so the card reflects the kit at a glance.
 */
export function mannequinSvg(armor: readonly ArmorId[]): string {
  const has = (id: ArmorId): boolean => armor.includes(id);
  const gambeson = has('gambeson')
    ? `<g class="figure-layer figure-layer--gambeson">
        <path d="M43 55 Q60 48 77 55 L74 97 Q67 115 60 115 Q53 115 46 97 Z"/>
        <path d="M43 55 Q33 63 29 86 L26 116 Q26 123 31 123 Q36 123 37 116 L41 91 L47 71 Z"/>
        <path d="M77 55 Q87 63 91 86 L94 116 Q94 123 89 123 Q84 123 83 116 L79 91 L73 71 Z"/>
        <path class="figure-stitch" d="M60 52 V112 M48 70 H72 M48 84 H72 M50 98 H70 M36 75 L41 80 M84 75 L79 80"/>
        <path class="figure-hem" d="M46 110 Q60 118 74 110"/>
      </g>`
    : '';
  const chainmail = has('chainmail')
    ? `<g class="figure-layer figure-layer--chainmail">
        <path d="M44 53 Q60 46 76 53 L74 93 Q67 109 60 109 Q53 109 46 93 Z"/>
        <path d="M44 53 Q31 61 27 85 L23 115 Q23 124 30 124 Q36 124 38 116 L42 89 L47 70 Z"/>
        <path d="M76 53 Q89 61 93 85 L97 115 Q97 124 90 124 Q84 124 82 116 L78 89 L73 70 Z"/>
        <path class="figure-coif" d="M43 30 Q43 12 60 11 Q77 12 77 30 L74 40 Q68 47 60 47 Q52 47 46 40 Z"/>
        <path class="figure-rings" d="M47 60 H73 M47 67 H73 M46 74 H74 M46 81 H74 M47 88 H73 M49 95 H71 M32 78 L44 82 M88 78 L76 82 M28 101 L41 105 M92 101 L79 105 M50 20 H70 M47 27 H73 M48 35 H72"/>
      </g>`
    : '';
  const plate = has('fullPlate')
    ? `<g class="figure-layer figure-layer--plate">
        <path d="M45 54 Q60 47 75 54 L73 88 Q66 104 60 104 Q54 104 47 88 Z"/>
        <path class="figure-plate-ridge" d="M60 50 V101 M49 66 H71 M49 82 H71"/>
        <path d="M43 55 Q33 54 28 66 Q25 76 34 80 Q42 81 45 68 Z"/>
        <path d="M77 55 Q87 54 92 66 Q95 76 86 80 Q78 81 75 68 Z"/>
        <path class="figure-plate-hip" d="M46 92 L44 110 L55 115 L60 99 L65 115 L76 110 L74 92 Q67 105 60 105 Q53 105 46 92 Z"/>
      </g>`
    : '';

  return `<svg class="figure-svg" viewBox="0 0 120 184" aria-hidden="true" focusable="false">
    <ellipse class="figure-shadow" cx="60" cy="175" rx="36" ry="6"/>
    <path class="figure-plinth" d="M36 164 H84 L90 173 H30 Z"/>
    <g class="figure-body">
      <path d="M51 111 L47 157 H57 L60 123 L63 157 H73 L69 111 Z"/>
      <path d="M44 56 Q60 49 76 56 L73 97 Q67 114 60 114 Q53 114 47 97 Z"/>
      <path d="M44 56 Q32 64 28 86 L24 118 Q24 126 30 126 Q35 126 36 118 L40 90 L46 72 Z"/>
      <path d="M76 56 Q88 64 92 86 L96 118 Q96 126 90 126 Q85 126 84 118 L80 90 L74 72 Z"/>
      <path d="M55 42 H65 V55 H55 Z"/>
      <circle cx="60" cy="27" r="15"/>
    </g>
    ${gambeson}
    ${chainmail}
    ${plate}
  </svg>`;
}
