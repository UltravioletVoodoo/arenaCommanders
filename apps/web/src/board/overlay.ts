import type { Direction, TileId } from '@arena/engine';
import { facingAngleDeg } from '../tokens/model';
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
      renderRotateButton(-1, -46, 57, onRotate),
      renderRotateButton(1, 46, 57, onRotate),
    );
    group.append(controls);
  }
  return group;
}
