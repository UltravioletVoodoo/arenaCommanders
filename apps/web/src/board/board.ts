import { offset, type Direction, type PlayerId, type TileId } from '@arena/engine';
import {
  CELL_GAP,
  HEX_HEIGHT,
  HEX_RADIUS,
  SLAB_FRAME_INSET,
  SLAB_RADIUS,
  buildBoardGeometry,
  hexPoints,
  type BoardGeometry,
  type BoardOrientation,
  type Point,
  type Rect,
  type TileGeometry,
} from './geometry';
import { statusMarks } from '../soldiers/status';
import { soldierLabel, type TokenSoldier } from '../tokens/model';
import { TOKEN_ART_FRAME, renderToken } from '../tokens/render';
import { renderTileMarker, type TileMarker } from './markers';
import {
  renderAttackIndicator,
  renderAttackReachMarks,
  renderAttackReachZones,
  renderMoveOverlay,
  renderRotationOverlay,
  type AttackIndicator,
  type AttackReachOverlay,
  type MoveOverlay,
  type RotationOverlay,
} from './overlay';
import './board.css';

export type { TileMarker } from './markers';
export type {
  AttackIndicator,
  AttackReachOverlay,
  MoveOverlay,
  MoveRouteOverlay,
  RotationOverlay,
} from './overlay';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Radius of the inlaid deployment-zone ring inside each zone tile. */
const ZONE_RING_RADIUS = 70;
/** Porcelain disc that carries the tile number on an occupied tile. */
const TILE_NUMBER_BADGE_RADIUS = 14.5;
/** Hover ring sits clearly inside the basin edge. */
const HOVER_RING_RADIUS = 88;
/** Selection ring hugs the basin edge. */
const SELECT_RING_RADIUS = HEX_RADIUS - CELL_GAP - 1;
/** Roving tab stop when nothing is selected: the centre tile (col C, level 4). */
const DEFAULT_TAB_TILE: TileId = 12;
/** Makes SVG defs IDs unique per mounted board (e.g. deployment and battle). */
let boardIdCounter = 0;

type ActivationHighlightTone = 'green' | 'yellow';

const ACTIVATION_HIGHLIGHT_STYLES: Readonly<
  Record<ActivationHighlightTone, { readonly fill: string; readonly stroke: string; readonly glow: string }>
> = {
  green: {
    fill: 'rgba(63, 178, 108, 0.16)',
    stroke: '#3fb26c',
    glow: 'rgba(63, 178, 108, 0.6)',
  },
  yellow: {
    fill: 'rgba(226, 183, 76, 0.18)',
    stroke: '#e2b74c',
    glow: 'rgba(226, 183, 76, 0.62)',
  },
};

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

function rectAttrs(rect: Rect): Record<string, number> {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

/* ------------------------------------------------------------------ */
/* SVG defs: porcelain slab, basins, texture filters                   */
/* ------------------------------------------------------------------ */

function defsMarkup(g: BoardGeometry, idPrefix: string): string {
  const slab = rectAttrs(g.slab);
  const rx = SLAB_RADIUS;
  const svgId = (name: string): string => `${idPrefix}-${name}`;
  return `
    <linearGradient id="${svgId('slab-fill')}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f8f3e8"/>
      <stop offset="0.4" stop-color="#eee7d7"/>
      <stop offset="0.78" stop-color="#e2d9c5"/>
      <stop offset="1" stop-color="#d2c7b0"/>
    </linearGradient>
    <linearGradient id="${svgId('slab-edge')}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fffdf8" stop-opacity="0.95"/>
      <stop offset="0.45" stop-color="#fffdf8" stop-opacity="0.2"/>
      <stop offset="0.55" stop-color="#6d5c42" stop-opacity="0.1"/>
      <stop offset="1" stop-color="#66553c" stop-opacity="0.6"/>
    </linearGradient>
    <radialGradient id="${svgId('slab-sheen')}" cx="0.18" cy="0.06" r="0.95">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="0.45" stop-color="#ffffff" stop-opacity="0.06"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${svgId('cell-fill')}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d8cfba"/>
      <stop offset="0.5" stop-color="#e9e1d0"/>
      <stop offset="1" stop-color="#f5efe3"/>
    </linearGradient>

    <!-- Planned Attack reach hatch: melee crimson strokes, ranged violet dots. -->
    <pattern id="${svgId('attack-hatch')}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="12" stroke="#b23f5c" stroke-opacity="0.62" stroke-width="3"/>
    </pattern>
    <pattern id="${svgId('attack-ranged-pattern')}" width="10" height="10" patternUnits="userSpaceOnUse">
      <circle cx="2.5" cy="2.5" r="1.55" fill="#5b4b9e" fill-opacity="0.9"/>
      <circle cx="7.5" cy="7.5" r="1.55" fill="#5b4b9e" fill-opacity="0.9"/>
    </pattern>

    <clipPath id="${svgId('slab-clip')}">
      <rect ${attrString(slab)} rx="${rx}"/>
    </clipPath>

    <filter id="${svgId('slab-shadow')}" x="-25%" y="-20%" width="150%" height="145%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="12" stdDeviation="7" flood-color="#040302" flood-opacity="0.5"/>
      <feDropShadow dx="0" dy="36" stdDeviation="24" flood-color="#040302" flood-opacity="0.55"/>
    </filter>

    <filter id="${svgId('grain')}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="11" stitchTiles="stitch"/>
      <feColorMatrix type="matrix"
        values="0 0 0 0 0.26  0 0 0 0 0.21  0 0 0 0 0.14  0.9 0 0 0 -0.3"/>
    </filter>

    <filter id="${svgId('mottle')}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.011 0.014" numOctaves="3" seed="5" stitchTiles="stitch"/>
      <feColorMatrix type="matrix"
        values="0 0 0 0 0.55  0 0 0 0 0.46  0 0 0 0 0.32  0.8 0 0 0 -0.22"/>
    </filter>

    <!-- Debossed basin: inner shadow from the top-left, inner highlight from the bottom-right. -->
    <filter id="${svgId('basin')}" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feOffset in="SourceAlpha" dx="4" dy="5" result="shadowOffset"/>
      <feGaussianBlur in="shadowOffset" stdDeviation="5" result="shadowBlur"/>
      <feComposite in="SourceAlpha" in2="shadowBlur" operator="out" result="shadowMask"/>
      <feFlood flood-color="#382a17" flood-opacity="0.56" result="shadowColor"/>
      <feComposite in="shadowColor" in2="shadowMask" operator="in" result="innerShadow"/>
      <feComposite in="innerShadow" in2="SourceGraphic" operator="over" result="shaded"/>
      <feOffset in="SourceAlpha" dx="-3" dy="-4" result="lightOffset"/>
      <feGaussianBlur in="lightOffset" stdDeviation="2.4" result="lightBlur"/>
      <feComposite in="SourceAlpha" in2="lightBlur" operator="out" result="lightMask"/>
      <feFlood flood-color="#fffdf6" flood-opacity="0.95" result="lightColor"/>
      <feComposite in="lightColor" in2="lightMask" operator="in" result="innerLight"/>
      <feComposite in="innerLight" in2="shaded" operator="over"/>
    </filter>
  `;
}

function attrString(attrs: Record<string, string | number>): string {
  return Object.entries(attrs)
    .map(([key, value]) => `${key}="${value}"`)
    .join(' ');
}

/* ------------------------------------------------------------------ */
/* Slab furniture: engraved frame and player labels                    */
/* ------------------------------------------------------------------ */

function buildFrame(g: BoardGeometry): SVGGElement {
  const group = el('g', { class: 'slab-frame', 'aria-hidden': 'true' });
  const baseRx = SLAB_RADIUS - SLAB_FRAME_INSET;
  const lines: readonly { readonly inset: number; readonly name: string }[] = [
    { inset: 0, name: 'frame-groove' },
    { inset: 8, name: 'frame-hairline' },
  ];
  for (const { inset, name } of lines) {
    const x = g.frame.x + inset;
    const y = g.frame.y + inset;
    const width = g.frame.width - 2 * inset;
    const height = g.frame.height - 2 * inset;
    const rx = Math.max(baseRx - inset, 4);
    group.append(
      el('rect', { x, y: y + 1.6, width, height, rx, class: `${name}-hi` }),
      el('rect', { x, y, width, height, rx, class: `${name}-ink` }),
    );
  }
  return group;
}

function playerLabelText(
  player: PlayerId,
  x: number,
  y: number,
  anchor: 'start' | 'end',
  kind: 'ink' | 'hi',
): SVGTextElement {
  const text = el('text', { x, y, class: `slab-label-${kind}`, 'text-anchor': anchor });
  text.append('PLAYER ');
  const number = el('tspan', {
    class: `label-number player-${player + 1}`,
  });
  number.textContent = String(player + 1);
  text.append(number);
  return text;
}

/**
 * Engraved PLAYER 1 / PLAYER 2 marks. Each player's label sits on their own
 * home corner (bottom-right for the player at the bottom, rotated 180 degrees
 * at top-left for the player opposite), so it is upright from their seat.
 */
function buildPlayerLabels(g: BoardGeometry): SVGGElement {
  const group = el('g', { class: 'slab-labels', 'aria-hidden': 'true' });
  for (const player of [0, 1] as const) {
    const bottom = g.homeEdge[player] === 'bottom';
    const label = el('g', { class: 'slab-player-label' });
    if (!bottom) {
      label.setAttribute('transform', `rotate(180 ${g.center.x} ${g.center.y})`);
    }
    const x = g.slab.x + g.slab.width - 56;
    const y = g.slab.y + g.slab.height - 41;
    // Light comes from the top-left, so the cut catches light below-right.
    // The rotated label mirrors the local offset so the screen offset matches.
    const dx = bottom ? 1 : -1;
    const dy = bottom ? 1.5 : -1.5;
    label.append(
      playerLabelText(player, x + dx, y + dy, 'end', 'hi'),
      playerLabelText(player, x, y, 'end', 'ink'),
    );
    group.append(label);
  }
  return group;
}

function buildSlab(g: BoardGeometry, idPrefix: string): SVGGElement {
  const svgId = (name: string): string => `url(#${idPrefix}-${name})`;
  const group = el('g', { class: 'board-slab', filter: svgId('slab-shadow') });
  const slab = rectAttrs(g.slab);

  group.append(
    el('rect', { ...slab, rx: SLAB_RADIUS, class: 'slab-body', fill: svgId('slab-fill') }),
  );

  const texture = el('g', { 'clip-path': svgId('slab-clip'), 'aria-hidden': 'true' });
  texture.append(
    el('rect', { ...slab, class: 'slab-mottle', filter: svgId('mottle') }),
    el('rect', { ...slab, class: 'slab-grain', filter: svgId('grain') }),
  );
  group.append(texture);

  group.append(
    el('rect', { ...slab, rx: SLAB_RADIUS, class: 'slab-sheen', fill: svgId('slab-sheen') }),
  );
  group.append(buildFrame(g));
  group.append(buildPlayerLabels(g));
  group.append(
    el('rect', {
      ...slab,
      rx: SLAB_RADIUS,
      class: 'slab-bevel',
      fill: 'none',
      stroke: svgId('slab-edge'),
      'stroke-width': 3,
    }),
  );
  return group;
}

/* ------------------------------------------------------------------ */
/* Tile ornaments                                                      */
/* ------------------------------------------------------------------ */

/**
 * Single engraved tile number centred in the basin. It is revealed while the
 * tile is hovered, keyboard-focused, or selected (D1: numbers are otherwise
 * hidden).
 */
function buildTileNumber(tile: TileId): SVGGElement {
  const group = el('g', { class: 'tile-number', 'aria-hidden': 'true' });
  // Explicit baseline keeps the digits optically centred (Palatino cap height
  // is about 0.7em, so a 54px numeral sits centred with its baseline at +19).
  const hi = el('text', { class: 'num-hi', x: 1, y: 20.8, 'text-anchor': 'middle' });
  const ink = el('text', { class: 'num-ink', x: 0, y: 19, 'text-anchor': 'middle' });
  hi.textContent = String(tile);
  ink.textContent = String(tile);
  group.append(hi, ink);
  return group;
}

/**
 * Compact tile-number badge for an occupied tile. The token covers the centre
 * of the basin, so the hover number moves to the upper-left corner instead.
 */
function buildTileNumberBadge(tile: TileId): SVGGElement {
  // Sit in the left corner, tangent to the two leftmost basin edges, clear of
  // the order pips at the top of an occupied tile.
  const badgeX = -(HEX_RADIUS - CELL_GAP) + (2 * TILE_NUMBER_BADGE_RADIUS) / Math.sqrt(3);
  const group = el('g', {
    class: 'tile-number-badge',
    'aria-hidden': 'true',
    transform: `translate(${badgeX.toFixed(2)} 0)`,
  });
  const disc = el('circle', { class: 'badge-disc', r: TILE_NUMBER_BADGE_RADIUS });
  // Explicit baseline keeps two-digit numerals optically centred (font 19px).
  const hi = el('text', { class: 'badge-hi', x: 0.8, y: 7.6, 'text-anchor': 'middle' });
  const ink = el('text', { class: 'badge-ink', x: 0, y: 6.6, 'text-anchor': 'middle' });
  hi.textContent = String(tile);
  ink.textContent = String(tile);
  group.append(disc, hi, ink);
  return group;
}

function tileAriaLabel(
  tileGeo: TileGeometry,
  token: TokenSoldier | undefined,
  markers: readonly TileMarker[],
): string {
  const zone = tileGeo.zone;
  let label = `Arena tile${zone !== null ? `, Player ${zone + 1} deployment zone` : ''}`;
  if (token) {
    label += `, ${soldierLabel(token)}`;
    const marks = statusMarks(token.status);
    if (marks.length > 0) label += `, ${marks.map((mark) => mark.label).join(', ')}`;
  }
  for (const marker of markers) {
    label += `, ${marker.label}`;
  }
  return label;
}

/* ------------------------------------------------------------------ */
/* Keyboard navigation                                                 */
/* ------------------------------------------------------------------ */

/**
 * Visual neighbour of `tile` for an arrow key. Flat-top hexes have no direct
 * east/west neighbour, so Left/Right choose whichever of the two westerly or
 * easterly neighbours is closer in screen height.
 */
function visualNeighbour(
  tile: TileId,
  key: string,
  geometry: BoardGeometry,
): TileId | undefined {
  const flipped = geometry.orientation === 'p1-bottom';
  const dir = (visual: Direction): Direction =>
    flipped ? (((visual + 3) % 6) as Direction) : visual;
  const step = (visual: Direction): TileId | undefined => offset(tile, dir(visual));

  if (key === 'ArrowUp') return step(0);
  if (key === 'ArrowDown') return step(3);

  let candidates: (TileId | undefined)[];
  if (key === 'ArrowLeft') {
    candidates = [step(5), step(4)];
  } else if (key === 'ArrowRight') {
    candidates = [step(1), step(2)];
  } else {
    return undefined;
  }

  const current = geometry.byTile.get(tile)!;
  let best: TileId | undefined;
  let bestDy = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (candidate === undefined) continue;
    const other = geometry.byTile.get(candidate)!;
    const dy = Math.abs(other.center.y - current.center.y);
    if (dy < bestDy - 1e-6) {
      bestDy = dy;
      best = candidate;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Public board view                                                   */
/* ------------------------------------------------------------------ */

export interface BoardViewOptions {
  /** Which player's home edge sits at the bottom of the screen. Default P1. */
  readonly orientation?: BoardOrientation;
  /** Soldiers to draw on the board, at most one per tile. */
  readonly tokens?: readonly TokenSoldier[];
  /** Loose ground items; several markers may share a tile or a token. */
  readonly markers?: readonly TileMarker[];
  readonly onSelect?: (tile: TileId | null) => void;
  /** Fires for every tile activation, even when it only clears the selection. */
  readonly onTileActivate?: (tile: TileId) => void;
  readonly onHover?: (tile: TileId | null) => void;
  /** Right-click (context menu) on a tile that holds a soldier. */
  readonly onContextSelect?: (tile: TileId) => void;
  /**
   * Right-click (context menu) on any tile when provided. Suppresses the
   * browser menu and runs alongside `onContextSelect` on occupied tiles.
   */
  readonly onContextTile?: (tile: TileId) => void;
  /**
   * Pointerdown on an occupied tile starts a possible soldier drag. Return
   * `false` to reject the drag (the press remains a normal tile click).
   */
  readonly onSoldierDragStart?: (soldierId: string, tile: TileId) => boolean | void;
  /** Pointer entered a new board tile while dragging a soldier. */
  readonly onSoldierDragMove?: (soldierId: string, tile: TileId) => void;
  /** Pointer released after a drag; `tile` is null when released off-board. */
  readonly onSoldierDragEnd?: (soldierId: string, tile: TileId | null) => void;
  /** Press ended without dragging, or the drag was cancelled. */
  readonly onSoldierDragCancel?: (soldierId: string) => void;
  /** Clockwise (+1) or counterclockwise (-1) rotation from the board controls. */
  readonly onRotate?: (delta: -1 | 1) => void;
}

export interface OrderHighlight {
  readonly tile: TileId;
  /** Number of orders chosen for the soldier on this tile (0 = green, 1 = yellow, 2 = none). */
  readonly orders: 0 | 1 | 2;
}

export interface BoardView {
  readonly element: SVGSVGElement;
  /** Geometry for the current viewpoint. */
  readonly geometry: BoardGeometry;
  getOrientation(): BoardOrientation;
  /**
   * Re-render the board from another viewpoint (e.g. a future online match
   * viewed from the other seat). The selected tile is kept; tile 1 is still
   * tile 1, only the view rotates.
   */
  setOrientation(orientation: BoardOrientation): void;
  getSelectedTile(): TileId | null;
  /** Programmatic selection; does not fire `onSelect`. */
  setSelectedTile(tile: TileId | null): void;
  getHoveredTile(): TileId | null;
  /** Client-space box of a rendered tile, for anchoring overlays. */
  getTileClientRect(tile: TileId): DOMRect | null;
  /** Replace the soldiers shown on the board without rebuilding the tiles. */
  setTokens(tokens: readonly TokenSoldier[]): void;
  /** Replace one live token in place, for an animation whose end state is shown first. */
  replaceToken(token: TokenSoldier): void;
  /**
   * Draw translucent destination copies of soldiers on top of the board.
   * Clicking a preview token selects its destination tile, and preview tokens
   * sit below the order overlays.
   */
  setPreviewTokens(tokens: readonly TokenSoldier[]): void;
  /** Stable preview anchor for a soldier's planned destination, if any. */
  getPreviewTokenNode(soldierId: string): SVGGElement | null;
  /** Replace loose ground-item markers without rebuilding the tiles (D41). */
  setMarkers(markers: readonly TileMarker[]): void;
  /** Replace the contextual movement range and route preview overlay. */
  setMoveOverlay(overlay: MoveOverlay | null): void;
  /** Highlight the enemy soldiers an Attack prompt can currently target. */
  setAttackTargets(tiles: readonly TileId[]): void;
  /** Highlight the soldiers an activation prompt can currently choose. */
  setActivationTargets(tiles: readonly TileId[]): void;
  /**
   * Highlight planning soldiers by chosen order count: zero orders uses the
   * green activation highlight, one order is yellow, two orders is unhighlighted.
   */
  setOrderHighlights(highlights: readonly OrderHighlight[]): void;
  /** Replace the committed-facing marker and rotation controls. */
  setRotationOverlay(overlay: RotationOverlay | null): void;
  /** Replace all planned-facing markers; only the selected one has controls. */
  setRotationOverlays(overlays: readonly RotationOverlay[]): void;
  /** Show or clear the incoming attack arrow between two soldiers. */
  setAttackIndicator(indicator: AttackIndicator | null): void;
  /**
   * Replace the planned Attack reach envelopes, enemy-target rings and
   * off-token order marks. Zones sit under tokens; marks and rings sit above.
   */
  setAttackReachOverlays(overlays: readonly AttackReachOverlay[]): void;
  /** Enable or disable tile interaction and rotation controls while presenting. */
  setInteractive(interactive: boolean): void;
  /** Stable token anchor node for a living soldier, used by the animator. */
  getTokenNode(soldierId: string): SVGGElement | null;
  /** Screen-space centre of a tile in the current board geometry. */
  getTileCenter(tile: TileId): Point | null;
  /**
   * Stable client-space box around a soldier's token (or planned-destination
   * preview) at its tile centre. Token rotation never changes this box, so
   * HTML controls anchored to it stay put.
   */
  getTokenAnchorRect(soldierId: string): DOMRect | null;
  /** Overlay layer for transient effects (projectiles, flashes, labels). */
  readonly effectLayer: SVGGElement | null;
  destroy(): void;
}

interface SoldierDragGesture {
  readonly pointerId: number | undefined;
  readonly soldierId: string;
  readonly originTile: TileId;
  /** Last tile under the pointer; null while the pointer is off the tiles. */
  lastTile: TileId | null;
  /** True once the pointer has entered a tile other than the origin. */
  active: boolean;
}

export function createBoardView(
  mount: HTMLElement,
  options: BoardViewOptions = {},
): BoardView {
  const idPrefix = `ac-board-${++boardIdCounter}`;
  let orientation: BoardOrientation = options.orientation ?? 'p1-bottom';
  let geometry = buildBoardGeometry(orientation);
  let tokensByTile = new Map<TileId, TokenSoldier>();
  let currentTokens: readonly TokenSoldier[] = [];
  let markersByTile = new Map<TileId, TileMarker[]>();
  let tileNodes = new Map<TileId, SVGGElement>();
  let tokenLayer: SVGGElement | null = null;
  let effectLayer: SVGGElement | null = null;
  let tokenNodes = new Map<string, SVGGElement>();
  let tokenSignatures = new Map<string, string>();
  let markerSlots = new Map<TileId, SVGGElement>();
  let tileNumberSlots = new Map<TileId, SVGGElement>();
  let moveOverlay: MoveOverlay | null = null;
  let attackReachOverlays: readonly AttackReachOverlay[] = [];
  let rotationOverlays: readonly RotationOverlay[] = [];
  let attackIndicator: AttackIndicator | null = null;
  let attackTargets = new Set<TileId>();
  let activationTargets = new Set<TileId>();
  let orderHighlights = new Map<TileId, 0 | 1 | 2>();
  let planZoneLayer: SVGGElement | null = null;
  let previewLayer: SVGGElement | null = null;
  let overlayLayer: SVGGElement | null = null;
  let previewTokens: readonly TokenSoldier[] = [];
  let previewTokenNodes = new Map<string, SVGGElement>();
  let previewSignatures = new Map<string, string>();
  let interactive = true;
  let dragGesture: SoldierDragGesture | null = null;
  let suppressClick = false;
  let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;

  const indexTokens = (tokens: readonly TokenSoldier[]): void => {
    tokensByTile = new Map();
    currentTokens = tokens;
    for (const token of tokens) {
      tokensByTile.set(token.tile, token);
    }
  };
  indexTokens(options.tokens ?? []);

  const indexMarkers = (markers: readonly TileMarker[]): void => {
    markersByTile = new Map();
    for (const marker of markers) {
      const onTile = markersByTile.get(marker.tile) ?? [];
      onTile.push(marker);
      markersByTile.set(marker.tile, onTile);
    }
  };
  indexMarkers(options.markers ?? []);

  let selected: TileId | null = null;
  let hovered: TileId | null = null;
  let tabStop: TileId = DEFAULT_TAB_TILE;

  const svg = el('svg', {
    class: 'board-svg',
    preserveAspectRatio: 'xMidYMid meet',
    role: 'group',
    'aria-label': 'Arena board, 24 hex tiles',
  });

  const pointFromClient = (clientX: number, clientY: number): Point | null => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scale = Math.min(rect.width / geometry.width, rect.height / geometry.height);
    if (!(scale > 0)) return null;
    const offsetX = rect.left + (rect.width - geometry.width * scale) / 2;
    const offsetY = rect.top + (rect.height - geometry.height * scale) / 2;
    return { x: (clientX - offsetX) / scale, y: (clientY - offsetY) / scale };
  };

  const tileAtPoint = (point: Point): TileId | null => {
    for (const tileGeo of geometry.tiles) {
      const dx = Math.abs(point.x - tileGeo.center.x);
      const dy = Math.abs(point.y - tileGeo.center.y);
      if (dy <= HEX_HEIGHT / 2 && dx <= HEX_RADIUS - dy / Math.sqrt(3)) {
        return tileGeo.tile;
      }
    }
    return null;
  };

  const tileFromTarget = (target: EventTarget | null): TileId | null => {
    if (!(target instanceof Element)) return null;
    const node = target.closest<SVGGElement>('.tile[data-tile]');
    if (!node || !svg.contains(node)) return null;
    const tile = Number(node.getAttribute('data-tile'));
    return Number.isInteger(tile) && tileNodes.has(tile) ? (tile as TileId) : null;
  };

  const dragTileForEvent = (event: PointerEvent): TileId | null => {
    const fromTarget = tileFromTarget(event.target);
    if (fromTarget !== null) return fromTarget;
    const point = pointFromClient(event.clientX, event.clientY);
    return point ? tileAtPoint(point) : null;
  };

  const samePointer = (gesture: SoldierDragGesture, event: PointerEvent): boolean =>
    gesture.pointerId === undefined ||
    event.pointerId === undefined ||
    gesture.pointerId === event.pointerId;

  const moveDraggedAnchor = (event: PointerEvent, tile: TileId | null): void => {
    if (!dragGesture) return;
    const anchor = tokenNodes.get(dragGesture.soldierId);
    if (!anchor) return;
    const point = pointFromClient(event.clientX, event.clientY);
    const pos = point ?? (tile !== null ? geometry.byTile.get(tile)?.center : null);
    if (pos) anchor.setAttribute('transform', `translate(${pos.x} ${pos.y})`);
  };

  const clearDragVisual = (soldierId: string): void => {
    svg.classList.remove('is-dragging-soldier');
    const anchor = tokenNodes.get(soldierId);
    if (!anchor) return;
    anchor.classList.remove('is-dragging');
    const tile = Number(anchor.getAttribute('data-token-tile'));
    const center = geometry.byTile.get(tile)?.center;
    if (center) anchor.setAttribute('transform', `translate(${center.x} ${center.y})`);
  };

  const cancelDrag = (): void => {
    const gesture = dragGesture;
    if (!gesture) return;
    dragGesture = null;
    clearDragVisual(gesture.soldierId);
    options.onSoldierDragCancel?.(gesture.soldierId);
  };

  const beginSoldierDrag = (
    tile: TileId,
    token: TokenSoldier,
    event: PointerEvent,
  ): void => {
    if (!interactive || dragGesture || !options.onSoldierDragStart) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (options.onSoldierDragStart(token.id, tile) === false) return;
    dragGesture = {
      pointerId: event.pointerId,
      soldierId: token.id,
      originTile: tile,
      lastTile: tile,
      active: false,
    };
    svg.classList.add('is-dragging-soldier');
    tokenNodes.get(token.id)?.classList.add('is-dragging');
  };

  const handleDragPointerMove = (event: PointerEvent): void => {
    const gesture = dragGesture;
    if (!gesture || !samePointer(gesture, event)) return;
    const tile = dragTileForEvent(event);
    moveDraggedAnchor(event, tile);
    if (tile === null) {
      gesture.lastTile = null;
      return;
    }
    if (tile === gesture.lastTile) return;
    gesture.lastTile = tile;
    if (!gesture.active && tile !== gesture.originTile) gesture.active = true;
    if (gesture.active) options.onSoldierDragMove?.(gesture.soldierId, tile);
  };

  const handleDragPointerUp = (event: PointerEvent): void => {
    const gesture = dragGesture;
    if (!gesture || !samePointer(gesture, event)) return;
    const tile = dragTileForEvent(event);
    moveDraggedAnchor(event, tile);
    if (tile !== null && tile !== gesture.lastTile) {
      gesture.lastTile = tile;
      if (!gesture.active && tile !== gesture.originTile) gesture.active = true;
      if (gesture.active) options.onSoldierDragMove?.(gesture.soldierId, tile);
    }
    dragGesture = null;
    clearDragVisual(gesture.soldierId);
    if (!gesture.active) {
      options.onSoldierDragCancel?.(gesture.soldierId);
      return;
    }
    suppressClick = true;
    if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
    suppressClickTimer = setTimeout(() => {
      suppressClick = false;
      suppressClickTimer = null;
    }, 0);
    options.onSoldierDragEnd?.(gesture.soldierId, tile);
  };

  const handleDragPointerCancel = (event: PointerEvent): void => {
    if (!dragGesture || !samePointer(dragGesture, event)) return;
    cancelDrag();
  };

  const handleWindowBlur = (): void => {
    cancelDrag();
  };

  window.addEventListener('pointermove', handleDragPointerMove);
  window.addEventListener('pointerup', handleDragPointerUp);
  window.addEventListener('pointercancel', handleDragPointerCancel);
  window.addEventListener('blur', handleWindowBlur);

  const setTabStop = (tile: TileId): void => {
    if (tabStop === tile) return;
    tileNodes.get(tabStop)?.setAttribute('tabindex', '-1');
    tileNodes.get(tile)?.setAttribute('tabindex', '0');
    tabStop = tile;
  };

  const refreshTokenSelection = (): void => {
    for (const anchor of tokenNodes.values()) {
      anchor.classList.toggle(
        'is-selected',
        selected !== null && Number(anchor.getAttribute('data-token-tile')) === selected,
      );
    }
    for (const anchor of previewTokenNodes.values()) {
      anchor.classList.toggle(
        'is-selected',
        selected !== null &&
          Number(anchor.getAttribute('data-preview-token-tile')) === selected,
      );
    }
  };

  /** Numbers sit in their own layer above tokens, driven by tile state. */
  const refreshTileNumbers = (): void => {
    for (const [tile, slot] of tileNumberSlots) {
      slot.classList.toggle('has-token', tokensByTile.has(tile));
      slot.classList.toggle('is-hovered', hovered === tile);
      slot.classList.toggle('is-selected', selected === tile);
    }
  };

  const setSelected = (tile: TileId | null, notify: boolean): void => {
    if (tile !== null && !tileNodes.has(tile)) {
      throw new RangeError(`Unknown tile ${String(tile)}`);
    }
    if (selected === tile) return;
    selected = tile;
    for (const [id, node] of tileNodes) {
      const isSelected = id === selected;
      node.classList.toggle('is-selected', isSelected);
      node.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
    refreshTokenSelection();
    refreshTileNumbers();
    if (notify) options.onSelect?.(selected);
  };

  const setHovered = (tile: TileId | null): void => {
    if (hovered === tile) return;
    hovered = tile;
    refreshTileNumbers();
    options.onHover?.(hovered);
  };

  const toggleSelected = (tile: TileId): void => {
    setSelected(selected === tile ? null : tile, true);
  };

  const activateTile = (tile: TileId): void => {
    toggleSelected(tile);
    options.onTileActivate?.(tile);
  };

  const focusTile = (tile: TileId): void => {
    setTabStop(tile);
    tileNodes.get(tile)?.focus();
  };

  const buildTile = (tileGeo: TileGeometry): SVGGElement => {
    const { tile, center, zone } = tileGeo;
    const token = tokensByTile.get(tile);
    const markers = markersByTile.get(tile) ?? [];
    const classes = ['tile'];
    if (zone !== null) classes.push(`zone-p${zone + 1}`);
    if (token) classes.push('has-token');
    if (markers.length > 0) classes.push('has-markers');

    const group = el('g', {
      class: classes.join(' '),
      'data-tile': tile,
      transform: `translate(${center.x} ${center.y})`,
      tabindex: tile === tabStop ? 0 : -1,
      role: 'button',
      'aria-label': tileAriaLabel(tileGeo, token, markers),
      'aria-pressed': 'false',
    });

    group.append(
      el('polygon', { class: 'tile-hit', points: hexPoints(HEX_RADIUS) }),
      el('polygon', {
        class: 'tile-basin',
        points: tileGeo.points,
        fill: `url(#${idPrefix}-cell-fill)`,
        filter: `url(#${idPrefix}-basin)`,
      }),
    );
    if (zone !== null) {
      group.append(el('circle', { class: 'zone-ring', r: ZONE_RING_RADIUS }));
    }
    group.append(
      el('polygon', { class: 'tile-edge', points: tileGeo.points }),
      // Hidden with presentation attributes too, so it can never paint black
      // before the movement-reach stylesheet applies.
      el('polygon', {
        class: 'tile-move-reach',
        points: hexPoints(HOVER_RING_RADIUS),
        fill: 'none',
        stroke: 'none',
        opacity: 0,
      }),
      el('polygon', { class: 'tile-hover', points: hexPoints(HOVER_RING_RADIUS) }),
      el('polygon', { class: 'tile-select', points: hexPoints(SELECT_RING_RADIUS) }),
      // Hidden with presentation attributes too, so it can never paint black
      // before the attack-target stylesheet applies.
      el('polygon', {
        class: 'tile-attack-target',
        points: hexPoints(HOVER_RING_RADIUS),
        fill: 'none',
        stroke: 'none',
        opacity: 0,
      }),
      // Hidden with presentation attributes too, so it can never paint black
      // before the activation-target stylesheet applies.
      el('polygon', {
        class: 'tile-activation-target',
        points: hexPoints(HOVER_RING_RADIUS),
        fill: 'none',
        stroke: 'none',
        opacity: 0,
      }),
    );

    // Living tokens are drawn in a shared, stable token layer above the tiles
    // so the animation layer can move them between hexes. Markers stay tied
    // to their tile slot below the token layer.
    const markerSlot = el('g', { class: 'tile-markers' });
    markerSlot.append(
      ...markers.map((marker, index) => renderTileMarker(marker, index, markers.length)),
    );
    markerSlots.set(tile, markerSlot);
    group.append(markerSlot);

    group.addEventListener('pointerenter', () => {
      if (interactive) setHovered(tile);
    });
    group.addEventListener('pointerleave', () => {
      if (hovered === tile) setHovered(null);
    });
    group.addEventListener('focus', () => {
      setTabStop(tile);
      if (interactive) setHovered(tile);
    });
    group.addEventListener('blur', () => {
      if (hovered === tile) setHovered(null);
    });
    group.addEventListener('pointerdown', (event) => {
      if (!interactive || !options.onSoldierDragStart) return;
      const token = tokensByTile.get(tile);
      if (!token) return;
      beginSoldierDrag(tile, token, event);
    });
    group.addEventListener('click', () => {
      if (!interactive) return;
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      activateTile(tile);
    });
    group.addEventListener('contextmenu', (event) => {
      const occupied = tokensByTile.has(tile);
      if (!occupied && !options.onContextTile) return;
      // Locked/presenting boards keep left-click and drag inert, but
      // right-clicking an occupied soldier still opens the inspector.
      if (!interactive && (!occupied || (!options.onContextSelect && !options.onContextTile))) {
        return;
      }
      event.preventDefault();
      if (occupied) options.onContextSelect?.(tile);
      options.onContextTile?.(tile);
    });
    group.addEventListener('keydown', (event) => {
      if (!interactive) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activateTile(tile);
        return;
      }
      const next = visualNeighbour(tile, event.key, geometry);
      if (next !== undefined) {
        event.preventDefault();
        focusTile(next);
      }
    });

    return group;
  };

  const applyAttackTarget = (tileNode: SVGGElement, active: boolean): void => {
    tileNode.classList.toggle('is-attack-target', active);
    const ring = tileNode.querySelector<SVGPolygonElement>('.tile-attack-target');
    if (!ring) return;
    // Inline styles guarantee the ring is visible even if the stylesheet is stale.
    ring.style.opacity = active ? '1' : '0';
    ring.style.fill = active ? 'rgba(178, 63, 92, 0.2)' : 'none';
    ring.style.stroke = active ? '#b23f5c' : 'none';
    ring.style.strokeWidth = active ? '4' : '0';
    ring.style.strokeLinejoin = 'round';
    ring.style.filter = active ? 'drop-shadow(0 0 8px rgba(178, 63, 92, 0.65))' : 'none';
  };

  const refreshAttackTargets = (): void => {
    for (const tileGeo of geometry.tiles) {
      const tileNode = tileNodes.get(tileGeo.tile);
      if (tileNode) applyAttackTarget(tileNode, attackTargets.has(tileGeo.tile));
    }
  };

  const applyActivationTarget = (
    tileNode: SVGGElement,
    tone: ActivationHighlightTone | null,
  ): void => {
    const active = tone !== null;
    tileNode.classList.toggle('is-activation-target', active);
    tileNode.classList.toggle('is-activation-target--partial', tone === 'yellow');
    const ring = tileNode.querySelector<SVGPolygonElement>('.tile-activation-target');
    if (!ring) return;
    const style = tone === null ? null : ACTIVATION_HIGHLIGHT_STYLES[tone];
    // Inline styles guarantee the ring is visible even if the stylesheet is stale.
    ring.style.opacity = style ? '1' : '0';
    ring.style.fill = style ? style.fill : 'none';
    ring.style.stroke = style ? style.stroke : 'none';
    ring.style.strokeWidth = style ? '4' : '0';
    ring.style.strokeLinejoin = 'round';
    ring.style.filter = style ? `drop-shadow(0 0 8px ${style.glow})` : 'none';
  };

  const activationHighlightTone = (tile: TileId): ActivationHighlightTone | null => {
    if (activationTargets.has(tile)) return 'green';
    const orders = orderHighlights.get(tile);
    if (orders === 0) return 'green';
    if (orders === 1) return 'yellow';
    return null;
  };

  const refreshActivationTargets = (): void => {
    for (const tileGeo of geometry.tiles) {
      const tileNode = tileNodes.get(tileGeo.tile);
      if (tileNode) {
        applyActivationTarget(tileNode, activationHighlightTone(tileGeo.tile));
      }
    }
  };

  const render = (): void => {
    geometry = buildBoardGeometry(orientation);
    // The old tile elements are discarded, so any hover state ends with them.
    if (hovered !== null) {
      hovered = null;
      options.onHover?.(null);
    }

    svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`);
    const defs = el('defs');
    defs.innerHTML = defsMarkup(geometry, idPrefix);

    const tilesGroup = el('g', { class: 'tiles' });
    const nextTileNodes = new Map<TileId, SVGGElement>();
    const nextMarkerSlots = new Map<TileId, SVGGElement>();
    markerSlots = nextMarkerSlots;
    for (const tileGeo of geometry.tiles) {
      const node = buildTile(tileGeo);
      tilesGroup.append(node);
      nextTileNodes.set(tileGeo.tile, node);
    }
    tileNodes = nextTileNodes;

    // Selection is by tile identity, so it survives a viewpoint change.
    if (selected !== null) {
      const node = tileNodes.get(selected);
      node?.classList.add('is-selected');
      node?.setAttribute('aria-pressed', 'true');
    }
    refreshAttackTargets();
    refreshActivationTargets();

    const nextPlanZoneLayer = el('g', { class: 'plan-zone-layer', 'aria-hidden': 'true' });
    planZoneLayer = nextPlanZoneLayer;
    const nextTokenLayer = el('g', { class: 'token-layer', 'aria-hidden': 'true' });
    tokenLayer = nextTokenLayer;
    const nextPreviewLayer = el('g', {
      class: 'preview-token-layer',
      'aria-hidden': 'true',
      'pointer-events': 'none',
    });
    previewLayer = nextPreviewLayer;
    const nextNumberLayer = el('g', {
      class: 'tile-number-layer',
      'aria-hidden': 'true',
      'pointer-events': 'none',
    });
    const nextTileNumberSlots = new Map<TileId, SVGGElement>();
    for (const tileGeo of geometry.tiles) {
      const slot = el('g', {
        class: 'tile-number-slot',
        'data-tile': tileGeo.tile,
        transform: `translate(${tileGeo.center.x} ${tileGeo.center.y})`,
      });
      slot.append(buildTileNumber(tileGeo.tile), buildTileNumberBadge(tileGeo.tile));
      nextNumberLayer.append(slot);
      nextTileNumberSlots.set(tileGeo.tile, slot);
    }
    tileNumberSlots = nextTileNumberSlots;
    const nextOverlayLayer = el('g', { class: 'move-overlay-layer' });
    overlayLayer = nextOverlayLayer;
    const nextEffectLayer = el('g', { class: 'effect-layer', 'aria-hidden': 'true' });
    effectLayer = nextEffectLayer;
    tokenNodes = new Map();
    tokenSignatures = new Map();
    previewTokenNodes = new Map();
    previewSignatures = new Map();
    svg.replaceChildren(
      defs,
      buildSlab(geometry, idPrefix),
      tilesGroup,
      nextPlanZoneLayer,
      nextTokenLayer,
      nextPreviewLayer,
      nextNumberLayer,
      nextOverlayLayer,
      nextEffectLayer,
    );
    refreshTokens();
    refreshPreviewTokens();
    refreshOverlay();
  };

  const refreshAria = (tileGeo: TileGeometry): void => {
    tileNodes
      .get(tileGeo.tile)
      ?.setAttribute(
        'aria-label',
        tileAriaLabel(
          tileGeo,
          tokensByTile.get(tileGeo.tile),
          markersByTile.get(tileGeo.tile) ?? [],
        ),
      );
  };

  /** Visual inputs of a token; unchanged tokens keep their DOM and animation. */
  const tokenSignature = (token: TokenSoldier): string =>
    JSON.stringify({
      owner: token.owner,
      index: token.index,
      name: token.name,
      facing: token.facing,
      held: token.held.map((item) => [item.uid, item.id, item.hp]),
      armor: token.armor,
      lostArm: token.lostArm ?? null,
      status: token.status,
      orientation,
    });

  /**
   * Reconcile the persistent token layer with the current tokens. Anchors are
   * keyed by soldier id so movement animations can tween their transform;
   * token art is only rebuilt when its visible inputs change.
   */
  const refreshTokens = (): void => {
    if (!tokenLayer) return;
    const present = new Set(currentTokens.map((token) => token.id));
    for (const [id, node] of tokenNodes) {
      if (present.has(id)) continue;
      node.remove();
      tokenNodes.delete(id);
      tokenSignatures.delete(id);
    }
    for (const token of currentTokens) {
      const tileGeo = geometry.byTile.get(token.tile);
      if (!tileGeo) continue;
      let anchor = tokenNodes.get(token.id);
      if (!anchor) {
        anchor = el('g', {
          class: 'token-anchor',
          'data-token-id': token.id,
          'aria-hidden': 'true',
        });
        tokenNodes.set(token.id, anchor);
        tokenLayer.append(anchor);
      }
      anchor.setAttribute('data-token-tile', String(token.tile));
      // A token being dragged follows the pointer; re-rendering the planning
      // tokens as the path grows must not snap it back to its origin tile.
      if (dragGesture?.soldierId !== token.id) {
        anchor.setAttribute('transform', `translate(${tileGeo.center.x} ${tileGeo.center.y})`);
      }
      anchor.classList.toggle('is-selected', selected === token.tile);
      const signature = tokenSignature(token);
      if (tokenSignatures.get(token.id) !== signature) {
        anchor.replaceChildren(renderToken(token, { orientation }));
        tokenSignatures.set(token.id, signature);
      }
    }
    // Paint lower soldiers above higher ones so weapons and bases overlap
    // naturally. Anchors keep their identity, so animation references survive.
    const painted = currentTokens
      .map((token) => ({ token, center: geometry.byTile.get(token.tile)?.center }))
      .filter(
        (entry): entry is { token: TokenSoldier; center: Point } =>
          entry.center !== undefined && tokenNodes.has(entry.token.id),
      )
      .sort(
        (a, b) =>
          a.center.y - b.center.y ||
          a.center.x - b.center.x ||
          a.token.id.localeCompare(b.token.id),
      );
    for (const { token } of painted) {
      const anchor = tokenNodes.get(token.id);
      if (anchor) tokenLayer.append(anchor);
    }
    for (const tileGeo of geometry.tiles) {
      const tileNode = tileNodes.get(tileGeo.tile);
      if (!tileNode) continue;
      tileNode.classList.toggle('has-token', tokensByTile.has(tileGeo.tile));
      refreshAria(tileGeo);
    }
    refreshTileNumbers();
  };

  /**
   * Reconcile translucent destination copies of soldiers. Anchors are keyed
   * by soldier id so a planned Move updates its ghost token in place while
   * order overlays, facing controls and the command ring stay above it.
   */
  const refreshPreviewTokens = (): void => {
    if (!previewLayer) return;
    const present = new Set(previewTokens.map((token) => token.id));
    for (const [id, node] of previewTokenNodes) {
      if (present.has(id)) continue;
      node.remove();
      previewTokenNodes.delete(id);
      previewSignatures.delete(id);
    }
    for (const token of previewTokens) {
      const tileGeo = geometry.byTile.get(token.tile);
      if (!tileGeo) continue;
      let anchor = previewTokenNodes.get(token.id);
      if (!anchor) {
        const created = el('g', {
          class: 'preview-token-anchor',
          'data-preview-token-id': token.id,
          'data-preview-token-tile': String(token.tile),
          'aria-hidden': 'true',
        });
        const previewTile = (): TileId | null => {
          const tile = Number(created.getAttribute('data-preview-token-tile'));
          return Number.isInteger(tile) && tileNodes.has(tile) ? (tile as TileId) : null;
        };
        created.addEventListener('pointerenter', () => {
          const tile = previewTile();
          if (interactive && tile !== null) setHovered(tile);
        });
        created.addEventListener('pointerleave', () => {
          const tile = previewTile();
          if (tile !== null && hovered === tile) setHovered(null);
        });
        created.addEventListener('click', (event) => {
          if (!interactive) return;
          event.stopPropagation();
          if (suppressClick) {
            suppressClick = false;
            return;
          }
          const tile = previewTile();
          if (tile !== null) activateTile(tile);
        });
        created.addEventListener('contextmenu', (event) => {
          if (!interactive) return;
          const tile = previewTile();
          if (tile === null) return;
          event.preventDefault();
          event.stopPropagation();
          options.onContextSelect?.(tile);
          options.onContextTile?.(tile);
        });
        anchor = created;
        previewTokenNodes.set(token.id, anchor);
        previewLayer.append(anchor);
      }
      anchor.setAttribute('data-preview-token-tile', String(token.tile));
      anchor.setAttribute('transform', `translate(${tileGeo.center.x} ${tileGeo.center.y})`);
      anchor.classList.toggle('is-selected', selected === token.tile);
      const signature = tokenSignature(token);
      if (previewSignatures.get(token.id) !== signature) {
        anchor.replaceChildren(renderToken(token, { orientation }));
        previewSignatures.set(token.id, signature);
      }
    }
  };

  /** Rebuild loose ground-item markers in place (D41). */
  const refreshMarkers = (): void => {
    for (const tileGeo of geometry.tiles) {
      const tileNode = tileNodes.get(tileGeo.tile);
      const slot = markerSlots.get(tileGeo.tile);
      if (!tileNode || !slot) continue;
      const markers = markersByTile.get(tileGeo.tile) ?? [];
      slot.replaceChildren(
        ...markers.map((marker, index) => renderTileMarker(marker, index, markers.length)),
      );
      tileNode.classList.toggle('has-markers', markers.length > 0);
      refreshAria(tileGeo);
    }
  };

  /** Planned Attack envelopes live beneath the token layer. */
  const refreshPlanZones = (): void => {
    if (!planZoneLayer) return;
    planZoneLayer.replaceChildren(
      ...(attackReachOverlays.length > 0
        ? [renderAttackReachZones(geometry, attackReachOverlays, idPrefix)]
        : []),
    );
  };

  /** Refresh movement reach classes and the route preview layer in place. */
  const refreshOverlay = (): void => {
    refreshPlanZones();
    const oneMove = new Set(moveOverlay?.oneMove ?? []);
    const twoMoves = new Set(moveOverlay?.twoMoves ?? []);
    const rotationTiles = new Set(rotationOverlays.map((overlay) => overlay.tile));
    for (const tileGeo of geometry.tiles) {
      const tileNode = tileNodes.get(tileGeo.tile);
      if (!tileNode) continue;
      tileNode.classList.toggle('is-move-1', oneMove.has(tileGeo.tile));
      tileNode.classList.toggle('is-move-2', twoMoves.has(tileGeo.tile));
      tileNode.classList.toggle('is-move-destination', moveOverlay?.destination === tileGeo.tile);
      tileNode.classList.toggle('is-rotation-target', rotationTiles.has(tileGeo.tile));
    }
    if (!overlayLayer) return;
    overlayLayer.replaceChildren();
    if (moveOverlay) overlayLayer.append(renderMoveOverlay(geometry, moveOverlay));
    for (const overlay of rotationOverlays) {
      overlayLayer.append(renderRotationOverlay(geometry, overlay, options.onRotate));
    }
    if (attackIndicator) {
      overlayLayer.append(renderAttackIndicator(geometry, attackIndicator));
    }
    if (attackReachOverlays.length > 0) {
      overlayLayer.append(renderAttackReachMarks(geometry, attackReachOverlays));
    }
  };

  // Clicking the slab (outside any tile or rotation controls) clears the selection.
  svg.addEventListener('pointerdown', () => {
    suppressClick = false;
  });
  svg.addEventListener('click', (event) => {
    if (!interactive) return;
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const target = event.target;
    if (
      target instanceof Element &&
      (target.closest('.tile') || target.closest('.rotation-overlay'))
    ) {
      return;
    }
    setSelected(null, true);
  });

  render();
  mount.append(svg);

  return {
    element: svg,
    get geometry() {
      return geometry;
    },
    getOrientation: () => orientation,
    setOrientation: (next) => {
      if (next === orientation) return;
      cancelDrag();
      orientation = next;
      render();
    },
    getSelectedTile: () => selected,
    setSelectedTile: (tile) => setSelected(tile, false),
    getHoveredTile: () => hovered,
    getTileClientRect: (tile) => tileNodes.get(tile)?.getBoundingClientRect() ?? null,
    setTokens: (tokens) => {
      indexTokens(tokens);
      refreshTokens();
    },
    replaceToken: (token) => {
      const index = currentTokens.findIndex((candidate) => candidate.id === token.id);
      if (index < 0) return;
      const next = [...currentTokens];
      next[index] = token;
      indexTokens(next);
      refreshTokens();
    },
    setPreviewTokens: (tokens) => {
      previewTokens = [...tokens];
      refreshPreviewTokens();
    },
    getPreviewTokenNode: (soldierId) => previewTokenNodes.get(soldierId) ?? null,
    setMarkers: (markers) => {
      indexMarkers(markers);
      refreshMarkers();
    },
    setMoveOverlay: (overlay) => {
      moveOverlay = overlay;
      refreshOverlay();
    },
    setAttackTargets: (tiles) => {
      attackTargets = new Set(tiles);
      refreshAttackTargets();
    },
    setActivationTargets: (tiles) => {
      activationTargets = new Set(tiles);
      refreshActivationTargets();
    },
    setOrderHighlights: (highlights) => {
      orderHighlights = new Map(highlights.map((highlight) => [highlight.tile, highlight.orders]));
      refreshActivationTargets();
    },
    setRotationOverlay: (overlay) => {
      rotationOverlays = overlay ? [overlay] : [];
      refreshOverlay();
    },
    setRotationOverlays: (overlays) => {
      rotationOverlays = [...overlays];
      refreshOverlay();
    },
    setAttackIndicator: (indicator) => {
      attackIndicator = indicator;
      refreshOverlay();
    },
    setAttackReachOverlays: (overlays) => {
      attackReachOverlays = [...overlays];
      refreshOverlay();
    },
    setInteractive: (next) => {
      if (next === interactive) return;
      interactive = next;
      if (!next) cancelDrag();
      svg.classList.toggle('is-locked', !next);
      if (!next && hovered !== null) {
        hovered = null;
        options.onHover?.(null);
      }
    },
    getTokenNode: (soldierId) => tokenNodes.get(soldierId) ?? null,
    getTokenAnchorRect: (soldierId) => {
      const preview = previewTokenNodes.get(soldierId);
      const node = preview ?? tokenNodes.get(soldierId);
      if (!node) return null;
      const tileAttr = preview
        ? node.getAttribute('data-preview-token-tile')
        : node.getAttribute('data-token-tile');
      const tile = Number(tileAttr);
      const tileNode = Number.isInteger(tile) ? tileNodes.get(tile as TileId) : undefined;
      if (!tileNode) return null;
      const rect = tileNode.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const side = rect.width * (TOKEN_ART_FRAME.ownerRingRadius / HEX_RADIUS);
      return new DOMRect(centerX - side / 2, centerY - side / 2, side, side);
    },
    getTileCenter: (tile) => geometry.byTile.get(tile)?.center ?? null,
    get effectLayer() {
      return effectLayer;
    },
    destroy: () => {
      cancelDrag();
      if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
      window.removeEventListener('pointermove', handleDragPointerMove);
      window.removeEventListener('pointerup', handleDragPointerUp);
      window.removeEventListener('pointercancel', handleDragPointerCancel);
      window.removeEventListener('blur', handleWindowBlur);
      svg.remove();
    },
  };
}
