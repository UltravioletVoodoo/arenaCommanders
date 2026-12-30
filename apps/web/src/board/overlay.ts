import type { Direction, TileId } from '@arena/engine';
import { facingAngleDeg } from '../tokens/model';
import {
  HEX_RADIUS,
  hexCorners,
  hexPoints,
  type BoardGeometry,
  type Point,
} from './geometry';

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

/** Planned facing marker and optional clockwise/counterclockwise controls. */
export interface RotationOverlay {
  readonly tile: TileId;
  readonly facing: Direction;
  readonly controls: boolean;
  /** Selected soldier's marker stays interactive so clicking it keeps selection. */
  readonly selected?: boolean;
}

/** An attack about to land, drawn from the attacker to the victim. */
export interface AttackIndicator {
  readonly attackerTile: TileId;
  readonly defenderTile: TileId;
  readonly kind: 'melee' | 'ranged';
}

export interface AttackReachLayerOverlay {
  readonly category: 'melee' | 'ranged';
  readonly maxReach: number;
  readonly bands: readonly {
    readonly reach: number;
    readonly tiles: readonly TileId[];
  }[];
}

/**
 * Planned Attack reach from one or more Attack orders that resolve on the
 * same tile and facing. This is a preview of targetable tiles, not a target.
 */
export interface AttackReachOverlay {
  readonly id: string;
  readonly orderKind: 'attack' | 'grapple';
  readonly soldierId: string;
  readonly orders: readonly (0 | 1)[];
  /** Tile where the Attack order(s) execute. */
  readonly tile: TileId;
  readonly facing: Direction;
  /** Separate melee and ranged coverages; a tile may appear in both. */
  readonly layers: readonly AttackReachLayerOverlay[];
  /** Tiles currently occupied by enemies inside either reach layer. */
  readonly targetTiles: readonly TileId[];
  /** Strong zones belong to the focused/selected attack; overview zones are faint. */
  readonly emphasis: 'strong' | 'faint';
}

/** Melee and ranged use the same colours as the execution attack preview. */
const ATTACK_REACH_COLORS: Readonly<Record<AttackReachLayerOverlay['category'], string>> = {
  melee: '#b23f5c',
  ranged: '#5b4b9e',
};

/** Rotation control centres from the tile centre, in board SVG units. */
export const ROTATION_CONTROL_OFFSET_X = 46;
export const ROTATION_CONTROL_OFFSET_Y = 57;

const ATTACK_REACH_PATTERNS: Readonly<Record<AttackReachLayerOverlay['category'], string>> = {
  melee: 'attack-hatch',
  ranged: 'attack-ranged-pattern',
};

const ATTACK_INDICATOR_COLORS: Readonly<Record<AttackIndicator['kind'], string>> = {
  melee: '#b23f5c',
  ranged: '#5b4b9e',
};

const ATTACK_START_CLEARANCE = 50;
const ATTACK_END_CLEARANCE = 62;
const ATTACK_TARGET_RING_RADIUS = 68;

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

function renderRotateButton(
  delta: -1 | 1,
  x: number,
  y: number,
  onRotate: ((delta: -1 | 1) => void) | undefined,
): SVGGElement {
  const clockwise = delta === 1;
  const label = clockwise ? 'Rotate clockwise' : 'Rotate counterclockwise';
  const button = svgEl('g', {
    class: `rotation-button rotation-button--${clockwise ? 'cw' : 'ccw'}`,
    'data-rotate': delta,
    transform: `translate(${x} ${y})`,
    role: 'button',
    tabindex: 0,
    'aria-label': label,
  });
  const title = svgEl('title');
  title.textContent = label;
  const glyph = svgEl('text', {
    class: 'rotation-button-glyph',
    x: 0,
    y: 6.5,
    'text-anchor': 'middle',
    'aria-hidden': 'true',
  });
  glyph.textContent = clockwise ? '↻' : '↺';
  button.append(
    title,
    svgEl('circle', { class: 'rotation-button-disc', r: 17 }),
    glyph,
  );
  const activate = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    onRotate?.(delta);
  };
  button.addEventListener('click', activate);
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') activate(event);
  });
  return button;
}

/**
 * Draw the pending attack from attacker to victim. Melee attacks are a solid
 * crimson thrust; ranged and thrown attacks are a bowed, dashed violet arc.
 * Both get an arrowhead at the victim, a target ring and a MELEE/RANGED tag.
 */
export function renderAttackIndicator(
  geometry: BoardGeometry,
  indicator: AttackIndicator,
): SVGGElement {
  const { kind } = indicator;
  const color = ATTACK_INDICATOR_COLORS[kind];
  const group = svgEl('g', {
    class: `attack-indicator attack-indicator--${kind}`,
    'data-attacker-tile': indicator.attackerTile,
    'data-defender-tile': indicator.defenderTile,
    'data-kind': kind,
    'aria-hidden': 'true',
  });
  const attacker = geometry.byTile.get(indicator.attackerTile);
  const defender = geometry.byTile.get(indicator.defenderTile);
  if (!attacker || !defender) return group;

  const from = attacker.center;
  const to = defender.center;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return group;

  const ux = dx / distance;
  const uy = dy / distance;
  const px = -uy;
  const py = ux;
  const start = {
    x: from.x + ux * ATTACK_START_CLEARANCE,
    y: from.y + uy * ATTACK_START_CLEARANCE,
  };
  const end = {
    x: to.x - ux * ATTACK_END_CLEARANCE,
    y: to.y - uy * ATTACK_END_CLEARANCE,
  };
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const bow = kind === 'ranged' ? Math.min(42, Math.max(18, distance * 0.16)) : 0;
  const control = { x: midpoint.x + px * bow, y: midpoint.y + py * bow };
  const pathD =
    kind === 'ranged'
      ? `M${round(start.x)},${round(start.y)} Q${round(control.x)},${round(control.y)} ${round(end.x)},${round(end.y)}`
      : `M${round(start.x)},${round(start.y)} L${round(end.x)},${round(end.y)}`;

  // Tangent of the path at the arrow tip.
  let tx = end.x - control.x;
  let ty = end.y - control.y;
  const tangentLength = Math.hypot(tx, ty) || 1;
  tx /= tangentLength;
  ty /= tangentLength;

  const dashed = kind === 'ranged';
  const dash: Record<string, string> = dashed ? { 'stroke-dasharray': '13 8' } : {};
  const arrowLength = kind === 'melee' ? 26 : 23;
  const arrowHalf = kind === 'melee' ? 13 : 10;
  const backX = end.x - tx * arrowLength;
  const backY = end.y - ty * arrowLength;
  const notchX = end.x - tx * arrowLength * 0.62;
  const notchY = end.y - ty * arrowLength * 0.62;
  const arrowPoints = [
    `${round(end.x)},${round(end.y)}`,
    `${round(backX - ty * arrowHalf)},${round(backY + tx * arrowHalf)}`,
    `${round(notchX)},${round(notchY)}`,
    `${round(backX + ty * arrowHalf)},${round(backY - tx * arrowHalf)}`,
  ].join(' ');

  const ring = svgEl('g', { class: 'attack-indicator-target' });
  ring.append(
    svgEl('circle', {
      class: 'attack-indicator-target-halo',
      cx: round(to.x),
      cy: round(to.y),
      r: ATTACK_TARGET_RING_RADIUS,
      fill: 'none',
      stroke: '#fffaf0',
      'stroke-opacity': 0.8,
      'stroke-width': 10,
      ...(dashed ? { 'stroke-dasharray': '10 6' } : {}),
    }),
    svgEl('circle', {
      class: 'attack-indicator-target-ring',
      cx: round(to.x),
      cy: round(to.y),
      r: ATTACK_TARGET_RING_RADIUS,
      fill: 'none',
      stroke: color,
      'stroke-width': kind === 'melee' ? 4.5 : 3.6,
      ...(dashed ? { 'stroke-dasharray': '10 6' } : {}),
    }),
  );
  if (dashed) {
    // Crosshair ticks make the ranged target read as an aimed shot.
    for (let i = 0; i < 4; i += 1) {
      const angle = (Math.PI / 2) * i;
      const cos = Math.round(Math.cos(angle) * 1000) / 1000;
      const sin = Math.round(Math.sin(angle) * 1000) / 1000;
      const inner = ATTACK_TARGET_RING_RADIUS - 9;
      const outer = ATTACK_TARGET_RING_RADIUS + 9;
      ring.append(
        svgEl('line', {
          class: 'attack-indicator-target-tick',
          x1: round(to.x + cos * inner),
          y1: round(to.y + sin * inner),
          x2: round(to.x + cos * outer),
          y2: round(to.y + sin * outer),
          stroke: color,
          'stroke-width': 3,
          'stroke-linecap': 'round',
        }),
      );
    }
  }

  const labelPeakX = kind === 'ranged' ? 0.25 * start.x + 0.5 * control.x + 0.25 * end.x : midpoint.x;
  const labelPeakY = kind === 'ranged' ? 0.25 * start.y + 0.5 * control.y + 0.25 * end.y : midpoint.y;
  const labelX = labelPeakX + px * 26;
  const labelY = labelPeakY + py * 26;
  const labelWidth = kind === 'ranged' ? 66 : 58;
  const label = svgEl('g', {
    class: 'attack-indicator-label',
    transform: `translate(${round(labelX)} ${round(labelY)})`,
  });
  const labelText = svgEl('text', {
    class: 'attack-indicator-label-text',
    x: 0,
    y: 3.4,
    'text-anchor': 'middle',
  });
  labelText.textContent = kind === 'melee' ? 'MELEE' : 'RANGED';
  label.append(
    svgEl('rect', {
      class: 'attack-indicator-label-bg',
      x: -labelWidth / 2,
      y: -11,
      width: labelWidth,
      height: 22,
      rx: 11,
      fill: '#1e1913',
      'fill-opacity': 0.94,
      stroke: color,
      'stroke-width': 1.5,
    }),
    labelText,
  );

  group.append(
    ring,
    svgEl('path', {
      class: 'attack-indicator-halo',
      d: pathD,
      fill: 'none',
      stroke: '#fffaf0',
      'stroke-opacity': 0.82,
      'stroke-width': kind === 'melee' ? 12 : 10,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      ...dash,
    }),
    svgEl('path', {
      class: 'attack-indicator-line',
      d: pathD,
      fill: 'none',
      stroke: color,
      'stroke-width': kind === 'melee' ? 6 : 4.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      ...dash,
    }),
    svgEl('polygon', {
      class: 'attack-indicator-arrow',
      points: arrowPoints,
      fill: color,
      stroke: '#fffaf0',
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
    }),
    svgEl('circle', {
      class: 'attack-indicator-origin-halo',
      cx: round(start.x),
      cy: round(start.y),
      r: 7.5,
      fill: '#fffaf0',
      'fill-opacity': 0.85,
    }),
    svgEl('circle', {
      class: 'attack-indicator-origin',
      cx: round(start.x),
      cy: round(start.y),
      r: 5,
      fill: color,
    }),
    label,
  );
  return group;
}

function quantizePoint(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

function pointKey(point: Point): string {
  return `${quantizePoint(point.x)},${quantizePoint(point.y)}`;
}

/**
 * Outline of a set of full-size hexes as one or more closed paths. Edges
 * shared by two selected tiles are cancelled, leaving only the outer boundary
 * (including any holes). Full-radius hexes tile exactly, so the path follows
 * the selected region rather than each tile's inset basin.
 */
export function attackReachOutline(geometry: BoardGeometry, tiles: readonly TileId[]): string {
  const edges = new Map<string, { readonly a: string; readonly b: string }>();
  const points = new Map<string, Point>();
  const local = hexCorners(HEX_RADIUS);

  for (const tile of tiles) {
    const center = geometry.byTile.get(tile)?.center;
    if (!center) continue;
    const corners = local.map((corner) => ({
      x: center.x + corner.x,
      y: center.y + corner.y,
    }));
    for (const corner of corners) points.set(pointKey(corner), corner);
    for (let i = 0; i < corners.length; i += 1) {
      const a = pointKey(corners[i]!);
      const b = pointKey(corners[(i + 1) % corners.length]!);
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (edges.has(key)) edges.delete(key);
      else edges.set(key, { a, b });
    }
  }

  if (edges.size === 0) return '';

  const adjacency = new Map<string, string[]>();
  for (const { a, b } of edges.values()) {
    adjacency.set(a, [...(adjacency.get(a) ?? []), b]);
    adjacency.set(b, [...(adjacency.get(b) ?? []), a]);
  }

  const unused = new Set(edges.keys());
  const edgeKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const loops: string[] = [];

  while (unused.size > 0) {
    const firstKey = unused.values().next().value as string;
    const first = edges.get(firstKey)!;
    unused.delete(firstKey);
    const start = first.a;
    let previous = first.a;
    let current = first.b;
    const vertices: string[] = [first.a, first.b];

    while (current !== start) {
      const next = (adjacency.get(current) ?? []).find((candidate) => {
        if (candidate === previous) return false;
        return unused.has(edgeKey(current, candidate));
      });
      if (next === undefined) break;
      unused.delete(edgeKey(current, next));
      previous = current;
      current = next;
      if (current !== start) vertices.push(current);
    }

    if (current !== start || vertices.length < 3) continue;
    const path = vertices
      .map((key, index) => {
        const point = points.get(key);
        if (!point) return '';
        return `${index === 0 ? 'M' : 'L'}${round(point.x)},${round(point.y)}`;
      })
      .join(' ');
    loops.push(`${path} Z`);
  }

  return loops.join(' ');
}

function renderAttackReachRange(
  geometry: BoardGeometry,
  group: SVGGElement,
  layer: AttackReachLayerOverlay,
  strong: boolean,
  idPrefix: string,
): void {
  const { category } = layer;
  const color = ATTACK_REACH_COLORS[category];
  const range = svgEl('g', { class: `attack-reach-range attack-reach-range--${category}` });
  const allTiles = layer.bands.flatMap((band) => band.tiles);

  const drawFill = (tiles: readonly TileId[], attrs: Record<string, string | number>): void => {
    for (const tile of tiles) {
      const center = geometry.byTile.get(tile)?.center;
      if (!center) continue;
      range.append(
        svgEl('polygon', {
          class: `attack-reach-fill attack-reach-fill--${category}`,
          points: hexPoints(HEX_RADIUS),
          transform: `translate(${round(center.x)} ${round(center.y)})`,
          ...attrs,
        }),
      );
    }
  };

  if (strong) {
    const baseOpacity = category === 'melee' ? 0.2 : 0.13;
    layer.bands.forEach((band, index) => {
      drawFill(band.tiles, {
        fill: color,
        'fill-opacity': Math.max(0.06, baseOpacity - index * 0.035),
      });
    });
    drawFill(allTiles, {
      fill: `url(#${idPrefix}-${ATTACK_REACH_PATTERNS[category]})`,
      'fill-opacity': category === 'melee' ? 0.7 : 0.78,
    });
  }

  const outline = attackReachOutline(geometry, allTiles);
  if (outline) {
    if (strong) {
      range.append(
        svgEl('path', {
          class: `attack-reach-outline-halo attack-reach-outline-halo--${category}`,
          d: outline,
          fill: 'none',
          stroke: '#fffaf0',
          'stroke-opacity': category === 'melee' ? 0.78 : 0.68,
          'stroke-width': category === 'melee' ? 7 : 6,
          'stroke-linejoin': 'round',
        }),
      );
    }
    const outlineAttrs: Record<string, string | number> = {
      class: `attack-reach-outline attack-reach-outline--${category}`,
      d: outline,
      fill: 'none',
      stroke: color,
      'stroke-opacity': strong ? 1 : 0.58,
      'stroke-width': strong ? (category === 'melee' ? 3.4 : 3.2) : 2,
      'stroke-linejoin': 'round',
    };
    if (category === 'ranged') {
      // Dashed violet contour distinguishes ranged reach even without colour.
      outlineAttrs['stroke-dasharray'] = '9 6';
      outlineAttrs['stroke-linecap'] = 'round';
    }
    range.append(svgEl('path', outlineAttrs));
  }
  group.append(range);
}

function renderAttackReachZone(
  geometry: BoardGeometry,
  overlay: AttackReachOverlay,
  idPrefix: string,
): SVGGElement {
  const strong = overlay.emphasis === 'strong';
  const group = svgEl('g', {
    class: `attack-reach attack-reach--${overlay.emphasis} attack-reach--${overlay.orderKind}`,
    'data-attack-reach': overlay.id,
    'data-order-kind': overlay.orderKind,
    'data-soldier-id': overlay.soldierId,
    'data-orders': overlay.orders.join(','),
    'data-tile': overlay.tile,
    'aria-hidden': 'true',
  });

  // Strong zones paint ranged first so the melee overlay stays crisp on top.
  // Faint zones paint melee first so ranged dashes remain visible where the
  // two contours coincide.
  const byCategory = new Map(overlay.layers.map((layer) => [layer.category, layer]));
  const order = strong ? (['ranged', 'melee'] as const) : (['melee', 'ranged'] as const);
  for (const category of order) {
    const layer = byCategory.get(category);
    if (layer) renderAttackReachRange(geometry, group, layer, strong, idPrefix);
  }
  return group;
}

/** Faint overview zones and the focused force's strong envelope, under tokens. */
export function renderAttackReachZones(
  geometry: BoardGeometry,
  overlays: readonly AttackReachOverlay[],
  idPrefix = 'ac-board',
): SVGGElement {
  const group = svgEl('g', { class: 'attack-reach-layer', 'aria-hidden': 'true' });
  // Paint faint zones first so the focused envelope sits above its neighbours.
  const ordered = [...overlays].sort(
    (a, b) => Number(a.emphasis === 'strong') - Number(b.emphasis === 'strong'),
  );
  for (const overlay of ordered) {
    group.append(renderAttackReachZone(geometry, overlay, idPrefix));
  }
  return group;
}

function renderAttackTargetRing(geometry: BoardGeometry, tile: TileId): SVGGElement {
  const center = geometry.byTile.get(tile)?.center;
  const group = svgEl('g', {
    class: 'plan-attack-target',
    'data-tile': tile,
    'aria-hidden': 'true',
  });
  if (!center) return group;
  group.append(
    svgEl('circle', {
      class: 'plan-attack-target-halo',
      cx: round(center.x),
      cy: round(center.y),
      r: 70,
      fill: 'none',
      stroke: '#fffaf0',
      'stroke-opacity': 0.78,
      'stroke-width': 8,
      'stroke-dasharray': '1 12',
      'stroke-linecap': 'round',
    }),
    svgEl('circle', {
      class: 'plan-attack-target-ring',
      cx: round(center.x),
      cy: round(center.y),
      r: 70,
      fill: 'none',
      stroke: ATTACK_REACH_COLORS.melee,
      'stroke-width': 3.4,
      'stroke-dasharray': '1 12',
      'stroke-linecap': 'round',
    }),
  );
  return group;
}

function renderAttackReachMark(
  geometry: BoardGeometry,
  overlay: AttackReachOverlay,
  offsetX = 0,
): SVGGElement {
  const center = geometry.byTile.get(overlay.tile)?.center;
  const group = svgEl('g', {
    class: `plan-attack-mark plan-attack-mark--${overlay.emphasis} plan-attack-mark--${overlay.orderKind}`,
    'data-attack-mark': overlay.id,
    'data-order-kind': overlay.orderKind,
    'data-soldier-id': overlay.soldierId,
    'data-tile': overlay.tile,
    'data-orders': overlay.orders.join(','),
    'aria-hidden': 'true',
  });
  if (!center) return group;

  // Sit on the bottom rim: clear of the upper-left tile-number badge, the
  // right-rim condition pips and the two bottom-corner rotation buttons.
  group.setAttribute(
    'transform',
    `translate(${round(center.x + offsetX)} ${round(center.y + 69)})`,
  );
  const label = svgEl('text', {
    class: 'plan-attack-mark-label',
    x: -9,
    y: 3.4,
    'text-anchor': 'middle',
    fill: overlay.orderKind === 'grapple' ? '#f0d7a0' : '#f0b7c2',
  });
  label.textContent = overlay.orderKind === 'grapple' ? 'GRP' : 'ATK';
  const orders = svgEl('text', {
    class: 'plan-attack-mark-orders',
    x: 13,
    y: 4,
    'text-anchor': 'middle',
    fill: '#f4e6cb',
  });
  orders.textContent = overlay.orders.map((index) => index + 1).join('·');
  group.append(
    svgEl('path', {
      class: 'plan-attack-mark-plaque',
      d: 'M-18 -12 H18 L23 -7 V7 L18 12 H-18 L-23 7 V-7 Z',
      fill: '#1e1913',
      'fill-opacity': 0.94,
      stroke: ATTACK_REACH_COLORS.melee,
      'stroke-width': 1.9,
      'stroke-linejoin': 'round',
    }),
    label,
    orders,
  );
  return group;
}

/** Off-token Attack/Grapple stamps and possible-target rings, drawn above tokens. */
export function renderAttackReachMarks(
  geometry: BoardGeometry,
  overlays: readonly AttackReachOverlay[],
): SVGGElement {
  const group = svgEl('g', { class: 'attack-plan-marks', 'aria-hidden': 'true' });
  const rings = new Set<TileId>();
  for (const overlay of overlays) {
    if (overlay.emphasis !== 'strong') continue;
    for (const tile of overlay.targetTiles) {
      if (rings.has(tile)) continue;
      rings.add(tile);
      group.append(renderAttackTargetRing(geometry, tile));
    }
  }
  const counts = new Map<TileId, number>();
  for (const overlay of overlays) {
    counts.set(overlay.tile, (counts.get(overlay.tile) ?? 0) + 1);
  }
  const seen = new Map<TileId, number>();
  for (const overlay of overlays) {
    const index = seen.get(overlay.tile) ?? 0;
    seen.set(overlay.tile, index + 1);
    const total = counts.get(overlay.tile) ?? 1;
    const offsetX = total > 1 ? (index - (total - 1) / 2) * 52 : 0;
    group.append(renderAttackReachMark(geometry, overlay, offsetX));
  }
  return group;
}

/** Draw the committed-facing arrow and board rotation buttons on the target tile. */
export function renderRotationOverlay(
  geometry: BoardGeometry,
  overlay: RotationOverlay,
  onRotate?: (delta: -1 | 1) => void,
): SVGGElement {
  const group = svgEl('g', {
    class: `rotation-overlay${overlay.selected ? ' is-selected' : ''}`,
    'data-tile': overlay.tile,
  });
  const tile = geometry.byTile.get(overlay.tile);
  if (!tile) return group;
  const { x, y } = tile.center;
  const angle = facingAngleDeg(overlay.facing, geometry.orientation);
  const facing = svgEl('g', {
    class: 'rotation-facing',
    transform: `translate(${round(x)} ${round(y)}) rotate(${angle})`,
  });
  facing.append(
    svgEl('path', {
      class: 'rotation-facing-wedge',
      d: 'M0 -85 L14 -70 L0 -75 L-14 -70 Z',
    }),
  );
  group.append(facing);
  if (overlay.controls) {
    const controls = svgEl('g', {
      class: 'rotation-controls',
      transform: `translate(${round(x)} ${round(y)})`,
    });
    controls.append(
      renderRotateButton(-1, -ROTATION_CONTROL_OFFSET_X, ROTATION_CONTROL_OFFSET_Y, onRotate),
      renderRotateButton(1, ROTATION_CONTROL_OFFSET_X, ROTATION_CONTROL_OFFSET_Y, onRotate),
    );
    group.append(controls);
  }
  return group;
}
