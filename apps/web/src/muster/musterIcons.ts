import type { ArmorId } from '@arena/engine';
import { EQUIPMENT_GLYPHS } from '../tokens/glyphs';
import { itemHands, type MusterItem, type ShopItem } from './roster';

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
 * Held gear drawn in the mannequin's right hand (viewer's right). A second
 * one-handed item is mirrored into the left hand; two-handed gear is drawn
 * centred in both hands. Same flat, dark-outlined style as the armour layers.
 */
const HELD_ART: Readonly<Record<MusterItem['id'], string>> = {
  longsword: `
    <g transform="rotate(8 90 122)">
      <path class="figure-steel" d="M90 36 L94.4 47 V112 H85.6 V47 Z"/>
      <path class="figure-steel-ridge" d="M90 41 V110"/>
      <rect class="figure-guard" x="79" y="111.5" width="22" height="3.6" rx="1.8"/>
      <rect class="figure-leather" x="87.3" y="115" width="5.4" height="12.5" rx="2.2"/>
      <circle class="figure-guard" cx="90" cy="129" r="3"/>
    </g>`,
  axe: `
    <g transform="rotate(9 90 122)">
      <rect class="figure-wood" x="88.5" y="56" width="3" height="76" rx="1.5"/>
      <path class="figure-steel" d="M90 55 C97 52 104 55 107 63 C103 65 101 69 100 75 C103 76 106 78 107 82 C101 84 95 81 90 77 Z"/>
      <path class="figure-steel-ridge" d="M101 58 C104 62 105 67 104 72 M102 77 C103 79 104 80 105 81"/>
      <path class="figure-steel" d="M90 59 L85 62 L90 66 Z"/>
    </g>`,
  warhammer: `
    <rect class="figure-wood" x="58.2" y="62" width="3.6" height="88" rx="1.8"/>
    <path class="figure-steel" d="M45 50 H75 L80 56 V62 L75 68 H45 L40 62 V56 Z"/>
    <path class="figure-steel-ridge" d="M47 53 V65 M73 53 V65 M60 52 V66"/>
    <rect class="figure-leather" x="57.4" y="112" width="5.2" height="14" rx="2.4"/>`,
  katana: `
    <path class="figure-steel" d="M61 124 C61 100 60 74 56 48 C55 41 56 33 60 26 C63 34 65 42 65 50 C65 76 66 100 66 124 Z"/>
    <path class="figure-steel-ridge" d="M63.5 120 C63.5 98 63 74 60 44"/>
    <rect class="figure-guard" x="51.5" y="122.5" width="17" height="3.4" rx="1.7"/>
    <rect class="figure-leather" x="57.4" y="126" width="5.2" height="20" rx="2.2"/>
    <path class="figure-cord" d="M57.8 131 H62.2 M57.8 136 H62.2 M57.8 141 H62.2"/>
    <circle class="figure-guard" cx="60" cy="147.5" r="2.8"/>`,
  spear: `
    <rect class="figure-wood" x="58.4" y="34" width="3.2" height="126" rx="1.6"/>
    <path class="figure-steel" d="M60 10 C65 18 66 25 60 38 C54 25 55 18 60 10 Z"/>
    <path class="figure-steel-ridge" d="M60 14 V35"/>
    <rect class="figure-guard" x="56.8" y="34" width="6.4" height="3.2" rx="1.2"/>`,
  dagger: `
    <g transform="rotate(9 90 122)">
      <path class="figure-steel" d="M90 84 L93.8 93 V113 H86.2 V93 Z"/>
      <path class="figure-steel-ridge" d="M90 89 V111"/>
      <rect class="figure-guard" x="82" y="112.5" width="16" height="3" rx="1.5"/>
      <rect class="figure-leather" x="87.6" y="115.5" width="4.8" height="10" rx="2"/>
      <circle class="figure-guard" cx="90" cy="127.5" r="2.5"/>
    </g>`,
  longbow: `
    <path class="figure-bow-string" d="M58 46 V162"/>
    <path class="figure-bow-wood" d="M58 46 C82 64 89 86 89 104 C89 122 82 144 58 162"/>
    <rect class="figure-leather" x="85.4" y="95" width="5.2" height="18" rx="2.6"/>`,
  sling: `
    <g transform="rotate(-4 90 122)">
      <path class="figure-cord" d="M88 124 Q82 132 83 143"/>
      <path class="figure-cord" d="M92 124 Q98 133 97 143"/>
      <path class="figure-leather" d="M81 143 Q90 151 99 143 Q94 137 90 139 Q86 137 81 143 Z"/>
      <circle class="figure-stone" cx="90" cy="145" r="3.2"/>
      <path class="figure-cord" d="M86 122 Q90 116 94 122"/>
    </g>`,
  shield: `
    <path class="figure-shield-field" d="M74 87 Q90 80 106 87 V107 Q106 126 90 139 Q74 126 74 107 Z"/>
    <path class="figure-shield-ridge" d="M90 83 V136 M78 101 H102"/>
    <circle class="figure-shield-boss" cx="90" cy="108" r="4.5"/>`,
  bolas: `
    <path class="figure-cord" d="M89 123 Q83 136 81 148"/>
    <path class="figure-cord" d="M90 123 Q91 137 90 152"/>
    <path class="figure-cord" d="M91 123 Q98 135 100 146"/>
    <circle class="figure-stone" cx="80" cy="150" r="3.4"/>
    <circle class="figure-stone" cx="90" cy="154" r="3.4"/>
    <circle class="figure-stone" cx="101" cy="148" r="3.4"/>
    <circle class="figure-guard" cx="90" cy="123" r="2.2"/>`,
};

function heldItemSvg(item: MusterItem): string {
  return `<g class="figure-item figure-item--${item.id}" data-item="${item.id}">${HELD_ART[item.id]}</g>`;
}

function heldGearSvg(held: readonly MusterItem[]): string {
  const twoHanded = held.find((item) => itemHands(item) === 2);
  if (twoHanded) {
    return `<g class="figure-held figure-held--both" data-hand="both">${heldItemSvg(twoHanded)}</g>`;
  }
  const [right, left] = held;
  if (!right) return '';
  const rightHand = `<g class="figure-held figure-held--right" data-hand="right">${heldItemSvg(right)}</g>`;
  const leftHand = left
    ? `<g class="figure-held figure-held--left" data-hand="left" transform="translate(120 0) scale(-1 1)">${heldItemSvg(left)}</g>`
    : '';
  return `${rightHand}${leftHand}`;
}

/**
 * A plain front-facing wooden mannequin on a plinth. Worn armour layers are
 * drawn over the body, outermost last, then held weapons and tools in the
 * hands, so the card reflects the kit at a glance.
 */
export function mannequinSvg(
  armor: readonly ArmorId[],
  held: readonly MusterItem[] = [],
): string {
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
    ${heldGearSvg(held)}
  </svg>`;
}
