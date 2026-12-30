import type { AmmunitionId, TileId } from '@arena/engine';
import {
  AMMO_GLYPHS,
  EQUIPMENT_GLYPHS,
  type EquipmentGlyphId,
} from '../tokens/glyphs';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type TileMarkerKind = 'item';
export type TileMarkerGlyph = EquipmentGlyphId | AmmunitionId;

/** A loose-equipment marker on a tile that can coexist with a living token. */
export interface TileMarker {
  readonly id: string;
  readonly tile: TileId;
  readonly kind: TileMarkerKind;
  readonly label: string;
  /** Equipment or ammunition glyph shown on the ground-item marker. */
  readonly glyph?: TileMarkerGlyph;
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

function markerGlyphPaths(glyph: TileMarkerGlyph): string {
  if (glyph === 'arrow' || glyph === 'bullet') return AMMO_GLYPHS[glyph];
  return EQUIPMENT_GLYPHS[glyph];
}

export function renderTileMarker(marker: TileMarker, index: number, count: number): SVGGElement {
  const { x, y } = markerPosition(index, count);
  const group = svgEl('g', {
    class: 'tile-marker tile-marker--item',
    transform: `translate(${x} ${y})`,
    'data-marker-id': marker.id,
    'data-marker-kind': marker.kind,
    'aria-hidden': 'true',
  });

  const title = svgEl('title');
  title.textContent = marker.label;
  group.append(title, svgEl('circle', { class: 'marker-disc', r: 12 }));

  if (marker.glyph) {
    const glyph = svgEl('g', {
      class: 'marker-glyph',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      transform: 'scale(0.82)',
    });
    glyph.innerHTML = markerGlyphPaths(marker.glyph);
    group.append(glyph);
  } else {
    group.append(svgEl('circle', { class: 'marker-dot', r: 3 }));
  }

  return group;
}
