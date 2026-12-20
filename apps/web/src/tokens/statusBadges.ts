import {
  statusMarks,
  type SoldierStatusSnapshot,
  type StatusMarkKind,
} from '../soldiers/status';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Badges sit along the token's right rim, mirroring the tile-number badge. */
const BADGE_RADIUS = 10;
const BADGE_ORBIT = 72;

const BADGE_COLORS: Readonly<Record<StatusMarkKind, string>> = {
  bleeding: '#e2584a',
  grapple: '#b39bea',
  bolas: '#c8b3f0',
  dazed: '#e6c35a',
  blinded: '#9fb4c9',
  wounded: '#e0a54a',
  grave: '#ff6b5a',
  noReaction: '#9a9183',
};

/** Status glyphs drawn in a ±6.5 box; stroke uses the badge colour. */
const BADGE_GLYPHS: Readonly<Record<StatusMarkKind, string>> = {
  bleeding: `
    <path d="M0 -6.8 C3 -2.8 4.8 -0.2 4.8 2.2 A4.8 4.8 0 0 1 -4.8 2.2 C-4.8 -0.2 -3 -2.8 0 -6.8 Z" fill="currentColor" stroke="none"/>
  `,
  grapple: `
    <circle cx="-2.4" cy="0" r="3.5" fill="none" stroke-width="1.7"/>
    <circle cx="2.4" cy="0" r="3.5" fill="none" stroke-width="1.7"/>
  `,
  bolas: `
    <path d="M0 -3.4 L-3.6 2.4 M0 -3.4 L3.6 2.4 M-4.6 3.4 H4.6" fill="none" stroke-width="1.5"/>
    <circle cx="0" cy="-4.6" r="1.7" fill="currentColor" stroke="none"/>
    <circle cx="-4.8" cy="4.1" r="1.7" fill="currentColor" stroke="none"/>
    <circle cx="4.8" cy="4.1" r="1.7" fill="currentColor" stroke="none"/>
  `,
  dazed: `
    <path d="M0.4 0.4 C1.2 -1.4 3.8 -1 3.8 1.1 C3.8 3.6 0.3 4.4 -2 2.8 C-4.7 0.9 -3.6 -3.4 0.2 -4.7 C3.4 -5.8 6 -3.1 5.6 0.5" fill="none" stroke-width="1.7"/>
  `,
  blinded: `
    <path d="M-6 0 C-3.4 -3.8 3.4 -3.8 6 0 C3.4 3.8 -3.4 3.8 -6 0 Z" fill="none" stroke-width="1.5"/>
    <circle cx="0" cy="0" r="1.6" fill="currentColor" stroke="none"/>
    <path d="M-5.4 5.6 L5.4 -5.6" fill="none" stroke-width="1.8"/>
  `,
  wounded: `
    <path d="M0 -6.4 L1.7 -2.1 L5.8 -1 L2.3 1.8 L3 6.2 L-0.5 3.1 L-4.9 4.5 L-2.7 -0.2 L-5.4 -4.2 L-1 -3 Z" fill="currentColor" stroke="none"/>
  `,
  grave: `
    <path d="M0 -6.4 L1.7 -2.1 L5.8 -1 L2.3 1.8 L3 6.2 L-0.5 3.1 L-4.9 4.5 L-2.7 -0.2 L-5.4 -4.2 L-1 -3 Z" fill="currentColor" stroke="none"/>
  `,
  noReaction: `
    <circle cx="0" cy="0" r="4.9" fill="none" stroke-width="1.6"/>
    <path d="M-3.4 3.4 L3.4 -3.4" fill="none" stroke-width="1.7"/>
  `,
};

interface Point {
  readonly x: number;
  readonly y: number;
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Arc positions for `count` badges around the upper-right rim of the token.
 * A single mark lands at the corner opposite the tile-number badge; more
 * marks fan down the right side.
 */
export function statusBadgePositions(count: number): Point[] {
  if (count <= 0) return [];
  const step = count === 1 ? 0 : Math.min(20, 72 / (count - 1));
  const start = Math.max(-74, -45 - (step * (count - 1)) / 2);
  const positions: Point[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = ((start + step * i) * Math.PI) / 180;
    positions.push({
      x: round(BADGE_ORBIT * Math.cos(angle)),
      y: round(BADGE_ORBIT * Math.sin(angle)),
    });
  }
  return positions;
}

/**
 * Condition and wound badges for a token. Returns an empty group when the
 * soldier has nothing to flag, so callers can append unconditionally.
 */
export function renderStatusBadges(status: SoldierStatusSnapshot | undefined): SVGGElement {
  const marks = statusMarks(status);
  const group = el('g', { class: 'status-badges', 'aria-hidden': 'true' });
  if (marks.length === 0) return group;

  group.setAttribute('filter', 'url(#tk-chip-shadow)');
  const positions = statusBadgePositions(marks.length);
  marks.forEach((mark, i) => {
    const pos = positions[i];
    if (!pos) return;
    const color = BADGE_COLORS[mark.kind];
    const badge = el('g', {
      class: `status-badge status-badge--${mark.kind}`,
      transform: `translate(${pos.x} ${pos.y})`,
    });
    badge.style.color = color;
    const disc = el('circle', {
      r: BADGE_RADIUS,
      fill: '#1a1510',
      'fill-opacity': 0.94,
      stroke: color,
      'stroke-width': 1.6,
    });
    const glyph = el('g', {
      class: 'status-badge-glyph',
      transform: 'scale(0.88)',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    glyph.innerHTML = BADGE_GLYPHS[mark.kind];
    badge.append(disc, glyph);
    group.append(badge);
  });
  return group;
}
