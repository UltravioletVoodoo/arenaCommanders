import type { PlayerId, TileId } from '@arena/engine';
import { EQUIPMENT_GLYPHS, type EquipmentGlyphId } from '../tokens/glyphs';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type TileMarkerKind = 'corpse' | 'item';

/** A marker on a tile that can coexist with a living token or other markers (D41). */
export interface TileMarker {
  readonly id: string;
  readonly tile: TileId;
  readonly kind: TileMarkerKind;
  readonly label: string;
  readonly owner?: PlayerId;
  /** Soldier letter shown on a corpse marker. */
  readonly letter?: string;
  /** Equipment glyph shown on a ground item marker. */
  readonly glyph?: EquipmentGlyphId;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

/** Layout for the nth marker in a row of `count` markers on one tile. */
export function markerPosition(index: number, count: number): { readonly x: number; readonly y: number } {
  const safeCount = Math.max(1, count);
  const spacing = 26;
  return {
    x: (index - (safeCount - 1) / 2) * spacing,
    y: 58,
  };
}

export function renderTileMarker(marker: TileMarker, index: number, count: number): SVGGElement {
  const { x, y } = markerPosition(index, count);
  const classes = ['tile-marker', `tile-marker--${marker.kind}`];
  if (marker.owner !== undefined) classes.push(`owner-p${marker.owner + 1}`);
  const group = svgEl('g', {
    class: classes.join(' '),
    transform: `translate(${x} ${y})`,
    'data-marker-id': marker.id,
    'data-marker-kind': marker.kind,
    'aria-hidden': 'true',
  });

  const title = svgEl('title');
  title.textContent = marker.label;
  group.append(title, svgEl('circle', { class: 'marker-disc', r: 12 }));

  if (marker.kind === 'corpse') {
    const letter = svgEl('text', {
      class: 'marker-letter',
      x: 0,
      y: 4.5,
      'text-anchor': 'middle',
    });
    letter.textContent = marker.letter ?? '†';
    group.append(letter);
  } else if (marker.glyph) {
    const glyph = svgEl('g', {
      class: 'marker-glyph',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      transform: 'scale(0.82)',
    });
    glyph.innerHTML = EQUIPMENT_GLYPHS[marker.glyph];
    group.append(glyph);
  } else {
    group.append(svgEl('circle', { class: 'marker-dot', r: 3 }));
  }

  return group;
}
