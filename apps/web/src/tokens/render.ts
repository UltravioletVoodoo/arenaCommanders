import type { PlayerId } from '@arena/engine';
import type { BoardOrientation } from '../board/geometry';
import { CREST_INNER, CREST_OUTER } from './defs';
import { EQUIPMENT_GLYPHS, equipmentGlyphId } from './glyphs';
import {
  facingAngleDeg,
  soldierLetter,
  type TokenSoldier,
  type TokenVariant,
} from './model';
import { renderStatusBadges } from './statusBadges';
import './tokens.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
type AttrValue = string | number;

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

interface OwnerPalette {
  readonly metal: string;
  readonly metalEdge: string;
  readonly field: string;
  readonly pointer: string;
  readonly letterStroke: string;
  readonly letterShadow: string;
  readonly beadStroke: string;
  readonly pattern: string;
  readonly cloak: string;
  readonly plume: string;
  readonly chipRim: string;
  readonly ink: string;
}

const PALETTES: Readonly<Record<PlayerId, OwnerPalette>> = {
  0: {
    metal: 'url(#tk-metal-p1)',
    metalEdge: '#3a220b',
    field: 'url(#tk-field-p1)',
    pointer: 'url(#tk-pointer-p1)',
    letterStroke: '#3b2109',
    letterShadow: '#281405',
    beadStroke: '#ffe8ba',
    pattern: '#ffd58b',
    cloak: 'url(#tk-cloak-p1)',
    plume: 'url(#tk-plume-p1)',
    chipRim: '#e7bf78',
    ink: '#522b0b',
  },
  1: {
    metal: 'url(#tk-metal-p2)',
    metalEdge: '#0c2a2e',
    field: 'url(#tk-field-p2)',
    pointer: 'url(#tk-pointer-p2)',
    letterStroke: '#07252a',
    letterShadow: '#04191d',
    beadStroke: '#e4f5f3',
    pattern: '#9fe2e5',
    cloak: 'url(#tk-cloak-p2)',
    plume: 'url(#tk-plume-p2)',
    chipRim: '#a8dcdf',
    ink: '#0b3d45',
  },
};

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

function tokenRoot(token: TokenSoldier, variant: TokenVariant): SVGGElement {
  return el('g', {
    class: `token token--${variant} token--p${token.owner + 1}`,
    'data-token-id': token.id,
    'data-token-tile': token.tile,
    'data-owner': token.owner,
    'aria-hidden': 'true',
  });
}

/** Raised ivory letter: dark cast shadow, dark outline, porcelain face. */
function buildRaisedLetter(
  letter: string,
  palette: OwnerPalette,
  size: number,
  baseline: number,
): SVGGElement {
  const group = el('g', { class: 'token-letter-group' });
  const shadow = el('text', {
    class: 'token-letter',
    x: 1.1,
    y: baseline + 1.7,
    'text-anchor': 'middle',
    'font-size': size,
    fill: palette.letterShadow,
    'fill-opacity': 0.55,
  });
  const main = el('text', {
    class: 'token-letter',
    x: 0,
    y: baseline,
    'text-anchor': 'middle',
    'font-size': size,
    fill: '#f8f1e1',
    stroke: palette.letterStroke,
    'stroke-width': Math.round(size * 0.045 * 10) / 10,
    'paint-order': 'stroke',
    'stroke-linejoin': 'round',
  });
  shadow.textContent = letter;
  main.textContent = letter;
  group.append(shadow, main);
  return group;
}

/** Engraved ink letter on porcelain (miniature boss): light cut below, ink above. */
function buildInkLetter(
  letter: string,
  palette: OwnerPalette,
  size: number,
  baseline: number,
): SVGGElement {
  const group = el('g', { class: 'token-letter-group' });
  const cut = el('text', {
    class: 'token-letter',
    x: 0.6,
    y: baseline + 1.2,
    'text-anchor': 'middle',
    'font-size': size,
    fill: '#fffdf6',
    'fill-opacity': 0.85,
  });
  const ink = el('text', {
    class: 'token-letter',
    x: 0,
    y: baseline,
    'text-anchor': 'middle',
    'font-size': size,
    fill: palette.ink,
  });
  cut.textContent = letter;
  ink.textContent = letter;
  group.append(cut, ink);
  return group;
}

/** Equipment chips shown only while the occupied tile is selected. */
function buildGearChips(token: TokenSoldier, palette: OwnerPalette): SVGGElement {
  const chips = el('g', { class: 'gear-chips', 'aria-hidden': 'true' });
  const items = token.held.slice(0, 2);
  if (items.length === 0) return chips;

  chips.setAttribute('filter', 'url(#tk-chip-shadow)');
  const xs = items.length === 1 ? [0] : [-15, 15];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const x = xs[i] ?? 0;
    const chip = el('g', { class: 'gear-chip', transform: `translate(${x} 56)` });
    chip.append(
      el('circle', {
        r: 11.5,
        fill: 'url(#tk-chip-bg)',
        stroke: palette.chipRim,
        'stroke-width': 1.5,
      }),
      el('circle', {
        r: 9.8,
        fill: 'none',
        stroke: '#ffffff',
        'stroke-opacity': 0.14,
        'stroke-width': 0.9,
      }),
    );
    const glyph = el('g', {
      class: 'gear-glyph',
      transform: 'scale(0.92)',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    glyph.innerHTML = EQUIPMENT_GLYPHS[equipmentGlyphId(item)];
    chip.append(glyph);
    chips.append(chip);
  }
  return chips;
}

/* ------------------------------------------------------------------ */
/* 1. Porcelain & brass medallions                                     */
/* ------------------------------------------------------------------ */

function buildMedallion(
  token: TokenSoldier,
  letter: string,
  palette: OwnerPalette,
  orientation: BoardOrientation,
): SVGGElement {
  const root = tokenRoot(token, 'medallion');
  const art = el('g', { class: 'token-art', filter: 'url(#tk-shadow)' });

  // Facing pointer sits behind the bezel, like a compass needle on the rim.
  const facing = el('g', {
    class: 'token-facing',
    transform: `rotate(${facingAngleDeg(token.facing, orientation)})`,
  });
  facing.append(
    el('path', {
      d: 'M0 -76 L8.6 -58 L0 -51 L-8.6 -58 Z',
      fill: palette.pointer,
      stroke: palette.metalEdge,
      'stroke-width': 1.5,
      'stroke-linejoin': 'round',
    }),
    el('path', {
      d: 'M0 -71.5 L1.6 -59 L0 -53.4 L-1.6 -59 Z',
      fill: '#ffffff',
      'fill-opacity': 0.4,
    }),
  );
  art.append(facing);

  // Bezel.
  art.append(
    el('circle', { r: 58, fill: palette.metal, stroke: palette.metalEdge, 'stroke-width': 1.7 }),
    el('circle', {
      r: 54.2,
      fill: 'none',
      stroke: palette.metalEdge,
      'stroke-opacity': 0.35,
      'stroke-width': 1.3,
    }),
  );

  // Owner cue: Player 1 has a smooth double ring; Player 2 has a beaded rim.
  if (token.owner === 0) {
    art.append(
      el('circle', {
        r: 48.6,
        fill: 'none',
        stroke: palette.beadStroke,
        'stroke-opacity': 0.78,
        'stroke-width': 1.5,
      }),
      el('circle', {
        r: 46.2,
        fill: 'none',
        stroke: palette.metalEdge,
        'stroke-opacity': 0.4,
        'stroke-width': 1,
      }),
    );
  } else {
    const shadowRing = el('g', { transform: 'translate(0.6 0.9)' });
    shadowRing.append(
      el('circle', {
        r: 48.6,
        pathLength: 44,
        fill: 'none',
        stroke: '#05242a',
        'stroke-opacity': 0.65,
        'stroke-width': 3.4,
        'stroke-linecap': 'round',
        'stroke-dasharray': '0.01 1',
      }),
    );
    art.append(
      shadowRing,
      el('circle', {
        r: 48.6,
        pathLength: 44,
        fill: 'none',
        stroke: palette.beadStroke,
        'stroke-opacity': 0.92,
        'stroke-width': 3.2,
        'stroke-linecap': 'round',
        'stroke-dasharray': '0.01 1',
      }),
    );
  }

  // Recessed enamel field.
  art.append(
    el('circle', { r: 43, fill: palette.field }),
    el('circle', {
      r: 43,
      fill: 'none',
      stroke: palette.metalEdge,
      'stroke-opacity': 0.7,
      'stroke-width': 2.2,
    }),
    el('circle', {
      r: 41.2,
      fill: 'none',
      stroke: palette.beadStroke,
      'stroke-opacity': 0.25,
      'stroke-width': 0.9,
    }),
    el('ellipse', {
      cx: -13,
      cy: -17,
      rx: 25,
      ry: 12,
      transform: 'rotate(-30 -13 -17)',
      fill: '#ffffff',
      'fill-opacity': 0.13,
    }),
    el('circle', {
      r: 37.2,
      fill: 'none',
      stroke: palette.pattern,
      'stroke-opacity': 0.5,
      'stroke-width': 1.1,
    }),
    el('circle', { cy: 29.5, r: 1.25, fill: palette.pattern, 'fill-opacity': 0.65 }),
    el('path', {
      d: 'M -7.5 29.5 H -3.2 M 3.2 29.5 H 7.5',
      fill: 'none',
      stroke: palette.pattern,
      'stroke-opacity': 0.5,
      'stroke-width': 1,
      'stroke-linecap': 'round',
    }),
  );

  art.append(buildRaisedLetter(letter, palette, 42, 14.6));
  root.append(art, buildGearChips(token, palette));
  return root;
}

/* ------------------------------------------------------------------ */
/* 2. Heraldic crests                                                  */
/* ------------------------------------------------------------------ */

function buildCrestPattern(owner: PlayerId, palette: OwnerPalette): SVGGElement {
  const group = el('g', { 'clip-path': 'url(#tk-crest-clip)', 'aria-hidden': 'true' });
  group.append(
    el('ellipse', {
      cx: -14,
      cy: -30,
      rx: 34,
      ry: 14,
      transform: 'rotate(-16 -14 -30)',
      fill: '#ffffff',
      'fill-opacity': 0.12,
    }),
  );

  if (owner === 0) {
    // Radiant sunburst behind the letter.
    for (let i = 0; i < 12; i += 1) {
      const angle = (Math.PI / 6) * i;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      group.append(
        el('line', {
          x1: cos * 18,
          y1: 2 + sin * 18,
          x2: cos * 82,
          y2: 2 + sin * 82,
          stroke: palette.pattern,
          'stroke-opacity': 0.18,
          'stroke-width': 2.6,
        }),
      );
    }
  } else {
    // Lozenge lattice behind the letter.
    for (let i = -4; i <= 4; i += 1) {
      const offset = i * 19;
      group.append(
        el('line', {
          x1: -70,
          y1: offset - 70,
          x2: 70,
          y2: offset + 70,
          stroke: palette.pattern,
          'stroke-opacity': 0.17,
          'stroke-width': 2.2,
        }),
        el('line', {
          x1: -70,
          y1: offset + 70,
          x2: 70,
          y2: offset - 70,
          stroke: palette.pattern,
          'stroke-opacity': 0.17,
          'stroke-width': 2.2,
        }),
      );
    }
  }
  return group;
}

function buildCrest(
  token: TokenSoldier,
  letter: string,
  palette: OwnerPalette,
  orientation: BoardOrientation,
): SVGGElement {
  const root = tokenRoot(token, 'crest');
  const art = el('g', { class: 'token-art', filter: 'url(#tk-shadow)' });

  // The crest is drawn tip-down; offset by 180° so its tip follows facing.
  const rotation = (facingAngleDeg(token.facing, orientation) + 180) % 360;
  const body = el('g', { class: 'token-facing', transform: `rotate(${rotation})` });

  body.append(
    el('path', {
      d: CREST_OUTER,
      fill: palette.metal,
      stroke: palette.metalEdge,
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
    }),
    el('path', { d: CREST_INNER, fill: palette.field }),
    buildCrestPattern(token.owner, palette),
  );

  // Owner cue: solid bright fillet for P1, beaded inner border for P2.
  if (token.owner === 0) {
    body.append(
      el('path', {
        d: CREST_INNER,
        fill: 'none',
        stroke: palette.metalEdge,
        'stroke-opacity': 0.55,
        'stroke-width': 3.2,
        'stroke-linejoin': 'round',
      }),
      el('path', {
        d: CREST_INNER,
        fill: 'none',
        stroke: palette.pattern,
        'stroke-opacity': 0.85,
        'stroke-width': 1.6,
        'stroke-linejoin': 'round',
      }),
    );
  } else {
    body.append(
      el('path', {
        d: CREST_INNER,
        fill: 'none',
        stroke: palette.metalEdge,
        'stroke-opacity': 0.65,
        'stroke-width': 3.2,
        'stroke-linejoin': 'round',
      }),
      el('path', {
        d: CREST_INNER,
        pathLength: 100,
        fill: 'none',
        stroke: palette.beadStroke,
        'stroke-opacity': 0.92,
        'stroke-width': 2.8,
        'stroke-linecap': 'round',
        'stroke-dasharray': '0.01 2.5',
      }),
    );
  }

  // Small metal studs at the shoulders of the shield.
  body.append(
    el('circle', { cx: -31.5, cy: -39.5, r: 2, fill: palette.beadStroke, 'fill-opacity': 0.7 }),
    el('circle', { cx: 31.5, cy: -39.5, r: 2, fill: palette.beadStroke, 'fill-opacity': 0.7 }),
  );

  art.append(body);
  // Letter stays upright while the crest rotates to show facing.
  art.append(buildRaisedLetter(letter, palette, 44, 12.4));
  root.append(art, buildGearChips(token, palette));
  return root;
}

/* ------------------------------------------------------------------ */
/* 3. Top-down miniature bases                                         */
/* ------------------------------------------------------------------ */

function buildMiniature(
  token: TokenSoldier,
  letter: string,
  palette: OwnerPalette,
  orientation: BoardOrientation,
): SVGGElement {
  const root = tokenRoot(token, 'miniature');
  const art = el('g', { class: 'token-art', filter: 'url(#tk-shadow)' });

  // Turned base with an owner-metal rim.
  art.append(
    el('circle', { r: 58, fill: palette.metal, stroke: palette.metalEdge, 'stroke-width': 1.8 }),
  );
  if (token.owner === 0) {
    art.append(
      el('circle', {
        r: 53.8,
        fill: 'none',
        stroke: palette.beadStroke,
        'stroke-opacity': 0.65,
        'stroke-width': 1.3,
      }),
      el('circle', {
        r: 52,
        fill: 'none',
        stroke: palette.metalEdge,
        'stroke-opacity': 0.35,
        'stroke-width': 1,
      }),
    );
  } else {
    const shadowRing = el('g', { transform: 'translate(0.6 0.9)' });
    shadowRing.append(
      el('circle', {
        r: 53.8,
        pathLength: 48,
        fill: 'none',
        stroke: '#05242a',
        'stroke-opacity': 0.6,
        'stroke-width': 3,
        'stroke-linecap': 'round',
        'stroke-dasharray': '0.01 1',
      }),
    );
    art.append(
      shadowRing,
      el('circle', {
        r: 53.8,
        pathLength: 48,
        fill: 'none',
        stroke: palette.beadStroke,
        'stroke-opacity': 0.9,
        'stroke-width': 2.8,
        'stroke-linecap': 'round',
        'stroke-dasharray': '0.01 1',
      }),
    );
  }
  art.append(
    el('circle', {
      r: 49.5,
      fill: 'url(#tk-base-surface)',
      stroke: palette.metalEdge,
      'stroke-width': 2.2,
    }),
    el('circle', { r: 45.8, fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.08, 'stroke-width': 1 }),
    el('circle', { r: 38, fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.055, 'stroke-width': 1 }),
    el('circle', { r: 29, fill: 'none', stroke: '#000000', 'stroke-opacity': 0.32, 'stroke-width': 1.2 }),
    el('path', {
      d: 'M -39 -25 Q -32 -39 -18 -43',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-opacity': 0.14,
      'stroke-width': 2.2,
      'stroke-linecap': 'round',
    }),
  );

  // Rotating top-down figure: forward is up (negative y).
  const figure = el('g', {
    class: 'token-facing token-figure',
    transform: `rotate(${facingAngleDeg(token.facing, orientation)})`,
  });
  figure.append(
    // Cloak trailing behind the shoulders.
    el('path', {
      d: 'M -23 -1 C -31 14 -25 30 0 43 C 25 30 31 14 23 -1 C 12 3 -12 3 -23 -1 Z',
      fill: palette.cloak,
      stroke: palette.metalEdge,
      'stroke-width': 1.4,
      'stroke-linejoin': 'round',
    }),
    el('path', {
      d: 'M 0 12 V 39',
      fill: 'none',
      stroke: '#000000',
      'stroke-opacity': 0.35,
      'stroke-width': 1.3,
    }),
    el('path', {
      d: 'M -17 15 C -14 25 -8 33 0 39 M 17 15 C 14 25 8 33 0 39',
      fill: 'none',
      stroke: palette.pattern,
      'stroke-opacity': 0.35,
      'stroke-width': 1.1,
    }),
    // Pauldrons.
    el('ellipse', {
      cx: -23,
      cy: 1,
      rx: 13.5,
      ry: 10,
      transform: 'rotate(-10 -23 1)',
      fill: 'url(#tk-steel)',
      stroke: '#1c2428',
      'stroke-width': 1.6,
    }),
    el('ellipse', {
      cx: 23,
      cy: 1,
      rx: 13.5,
      ry: 10,
      transform: 'rotate(10 23 1)',
      fill: 'url(#tk-steel)',
      stroke: '#1c2428',
      'stroke-width': 1.6,
    }),
    el('path', {
      d: 'M -31 3 Q -26 8 -18 7',
      fill: 'none',
      stroke: palette.beadStroke,
      'stroke-opacity': 0.55,
      'stroke-width': 1.3,
    }),
    el('path', {
      d: 'M 31 3 Q 26 8 18 7',
      fill: 'none',
      stroke: palette.beadStroke,
      'stroke-opacity': 0.55,
      'stroke-width': 1.3,
    }),
    // Helm.
    el('circle', {
      cx: 0,
      cy: -12,
      r: 16,
      fill: 'url(#tk-steel)',
      stroke: '#1c2428',
      'stroke-width': 1.7,
    }),
    el('circle', {
      cx: 0,
      cy: -10.5,
      r: 10.5,
      fill: 'none',
      stroke: '#1c2428',
      'stroke-opacity': 0.45,
      'stroke-width': 1.3,
    }),
    el('ellipse', {
      cx: -4.5,
      cy: -18,
      rx: 6.5,
      ry: 3.8,
      transform: 'rotate(-25 -4.5 -18)',
      fill: '#ffffff',
      'fill-opacity': 0.4,
    }),
    // Plume sweeps forward, making facing readable from above.
    el('path', {
      d: 'M 0 -35 C 4.8 -30 5.6 -21 4.6 -11 C 3.9 -4.5 2 -0.5 0 1 C -2 -0.5 -3.9 -4.5 -4.6 -11 C -5.6 -21 -4.8 -30 0 -35 Z',
      fill: palette.plume,
      stroke: palette.metalEdge,
      'stroke-width': 1.3,
      'stroke-linejoin': 'round',
    }),
    el('path', {
      d: 'M 0 -31 V -4',
      fill: 'none',
      stroke: '#ffffff',
      'stroke-opacity': 0.35,
      'stroke-width': 1.2,
      'stroke-linecap': 'round',
    }),
  );
  art.append(figure);

  // Porcelain boss on the back: holds the upright identity letter.
  art.append(
    el('circle', { r: 24.5, fill: palette.metal, stroke: palette.metalEdge, 'stroke-width': 1.7 }),
    el('circle', {
      r: 20.6,
      fill: 'url(#tk-ivory)',
      stroke: palette.metalEdge,
      'stroke-opacity': 0.55,
      'stroke-width': 1.4,
    }),
    el('circle', {
      r: 17.4,
      fill: 'none',
      stroke: palette.metalEdge,
      'stroke-opacity': 0.16,
      'stroke-width': 0.8,
    }),
    el('ellipse', {
      cx: -6,
      cy: -11,
      rx: 8.5,
      ry: 3,
      transform: 'rotate(-25 -6 -11)',
      fill: '#ffffff',
      'fill-opacity': 0.5,
    }),
  );
  art.append(buildInkLetter(letter, palette, 25, 8.4));

  root.append(art, buildGearChips(token, palette));
  return root;
}

/* ------------------------------------------------------------------ */
/* Public entry                                                        */
/* ------------------------------------------------------------------ */

export interface TokenRenderOptions {
  readonly variant: TokenVariant;
  readonly orientation: BoardOrientation;
}

export function renderToken(token: TokenSoldier, options: TokenRenderOptions): SVGGElement {
  const letter = soldierLetter(token.index);
  const palette = PALETTES[token.owner];
  let root: SVGGElement;
  switch (options.variant) {
    case 'medallion':
      root = buildMedallion(token, letter, palette, options.orientation);
      break;
    case 'crest':
      root = buildCrest(token, letter, palette, options.orientation);
      break;
    case 'miniature':
      root = buildMiniature(token, letter, palette, options.orientation);
      break;
  }
  if (token.status && !token.status.alive) {
    root.classList.add('token--dead');
  }
  // Status badges sit above the token art and stay upright on the board.
  root.append(renderStatusBadges(token.status));
  return root;
}
