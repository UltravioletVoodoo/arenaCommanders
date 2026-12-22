import type { TileId } from '@arena/engine';
import type { BoardGeometry, Point } from './geometry';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Route palette shared by the board overlay and the route picker legend. */
export const MOVE_ROUTE_COLORS: readonly string[] = [
  '#b8731a',
  '#167d8c',
  '#b23f5c',
  '#56852f',
  '#7650b5',
  '#c25a24',
];

export function moveRouteColor(index: number): string {
  const safe = ((index % MOVE_ROUTE_COLORS.length) + MOVE_ROUTE_COLORS.length) % MOVE_ROUTE_COLORS.length;
  return MOVE_ROUTE_COLORS[safe]!;
}

export function moveRouteLetter(index: number): string {
  return String.fromCharCode(65 + (((index % 26) + 26) % 26));
}

export interface MoveRouteOverlay {
  readonly id: string;
  /** Index into the shared route palette. */
  readonly colorIndex: number;
  /** Full walk including the origin first and the destination last. */
  readonly tiles: readonly TileId[];
  /** Index into `tiles` where the first Move ends; null for a single Move. */
  readonly splitIndex: number | null;
  readonly selected: boolean;
}

export interface MoveOverlay {
  readonly oneMove: readonly TileId[];
  readonly twoMoves: readonly TileId[];
  readonly destination: TileId | null;
  readonly routes: readonly MoveRouteOverlay[];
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

function round(value: number): string {
  return value.toFixed(1);
}

function renderRoute(geometry: BoardGeometry, route: MoveRouteOverlay): SVGGElement {
  const color = moveRouteColor(route.colorIndex);
  const group = svgEl('g', {
    class: `move-route${route.selected ? ' is-selected' : ''}`,
    'data-route-id': route.id,
    'data-route-color': route.colorIndex,
  });

  const centers: Point[] = [];
  for (const tile of route.tiles) {
    const geo = geometry.byTile.get(tile);
    if (geo) centers.push(geo.center);
  }
  if (centers.length < 2) return group;

  // Trim the first segment so the path emerges from beside the soldier's token.
  const points = centers.map((point) => ({ ...point }));
  const first = points[0]!;
  const second = points[1]!;
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const length = Math.hypot(dx, dy);
  if (length > 0) {
    const trim = Math.min(62, length * 0.42);
    points[0] = {
      x: first.x + (dx / length) * trim,
      y: first.y + (dy / length) * trim,
    };
  }

  const d = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)},${round(point.y)}`)
    .join(' ');

  if (route.selected) {
    group.append(
      svgEl('path', {
        class: 'move-route-halo',
        d,
        fill: 'none',
        stroke: '#fffaf0',
        'stroke-opacity': 0.9,
        'stroke-width': 11,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
  }
  group.append(
    svgEl('path', {
      class: 'move-route-line',
      d,
      fill: 'none',
      stroke: color,
      'stroke-opacity': route.selected ? 1 : 0.62,
      'stroke-width': route.selected ? 6 : 3.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );

  for (let i = 1; i < points.length - 1; i += 1) {
    if (route.splitIndex === i) continue;
    const point = points[i]!;
    group.append(
      svgEl('circle', {
        class: 'move-route-step',
        cx: round(point.x),
        cy: round(point.y),
        r: route.selected ? 4.6 : 3.1,
        fill: color,
        stroke: '#fffaf0',
        'stroke-width': route.selected ? 2 : 1.2,
      }),
    );
  }

  if (route.splitIndex !== null && route.splitIndex > 0 && route.splitIndex < points.length - 1) {
    const point = points[route.splitIndex]!;
    const size = route.selected ? 9 : 6;
    group.append(
      svgEl('rect', {
        class: 'move-route-handoff',
        x: -size,
        y: -size,
        width: size * 2,
        height: size * 2,
        transform: `translate(${round(point.x)} ${round(point.y)}) rotate(45)`,
        fill: '#fffaf0',
        stroke: color,
        'stroke-width': route.selected ? 3 : 2,
      }),
    );
  }

  const destination = points[points.length - 1]!;
  const previous = points[points.length - 2]!;
  const angle = Math.atan2(destination.y - previous.y, destination.x - previous.x);
  const size = route.selected ? 18 : 12;
  const half = size * 0.52;
  const backX = destination.x - Math.cos(angle) * size;
  const backY = destination.y - Math.sin(angle) * size;
  const perpX = -Math.sin(angle);
  const perpY = Math.cos(angle);
  const arrowPoints = [
    `${round(destination.x)},${round(destination.y)}`,
    `${round(backX + perpX * half)},${round(backY + perpY * half)}`,
    `${round(backX - perpX * half)},${round(backY - perpY * half)}`,
  ].join(' ');
  group.append(
    svgEl('polygon', {
      class: 'move-route-arrow',
      points: arrowPoints,
      fill: color,
      stroke: route.selected ? '#fffaf0' : 'none',
      'stroke-width': route.selected ? 2 : 0,
      'stroke-linejoin': 'round',
    }),
  );

  return group;
}

/** Draw all candidate routes; the selected route is painted last so it sits on top. */
export function renderMoveOverlay(geometry: BoardGeometry, overlay: MoveOverlay): SVGGElement {
  const group = svgEl('g', { class: 'move-overlay' });
  const ordered = overlay.routes
    .map((route, index) => ({ route, index }))
    .sort((a, b) => Number(a.route.selected) - Number(b.route.selected) || a.index - b.index);
  for (const { route } of ordered) {
    group.append(renderRoute(geometry, route));
  }
  return group;
}
