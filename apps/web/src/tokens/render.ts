import type { ArmorId, HandItem, PlayerId } from '@arena/engine';
import type { BoardOrientation } from '../board/geometry';
import { escapeHtml } from '../match/html';
import { SOLDIER_ART, type SoldierArtId } from './art';
import { resolveSoldierArt, type SoldierAppearance, type SoldierArtLayer } from './appearance';
import { facingAngleDeg, type TokenSoldier } from './model';
import { renderStatusBadges } from './statusBadges';
import './tokens.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
type AttrValue = string | number;

/** Every source PNG is drawn in this shared 500×500 coordinate space. */
export const SOLDIER_ART_CANVAS = 500;

/**
 * Board placement for the shared art canvas. The pivot is the soldier's body
 * centre rather than the middle of the PNG, so facings rotate in place. The
 * scale keeps the full base inside a hex while taller weapons overhang above.
 */
export const TOKEN_ART_FRAME = {
  pivotX: 250,
  pivotY: 345,
  scale: 0.34,
  ownerRingRadius: 72,
} as const;

/** The muster figure uses the full sprite width and crops empty lower canvas. */
export const MUSTER_FIGURE_VIEWBOX = '0 0 500 445';

/** Baseline of the upright name label near the lower rim of the token. */
export const TOKEN_NAME_Y = 64;

interface OwnerPalette {
  readonly ring: string;
  readonly ringHalo: string;
  readonly nameInk: string;
  readonly nameHalo: string;
}

const PALETTES: Readonly<Record<PlayerId, OwnerPalette>> = {
  0: {
    ring: '#e7bf78',
    ringHalo: '#c99549',
    nameInk: '#fff1d6',
    nameHalo: '#42280c',
  },
  1: {
    ring: '#92dfe2',
    ringHalo: '#4eafb7',
    nameInk: '#ecfeff',
    nameHalo: '#0d353c',
  },
};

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

function layerClass(id: SoldierArtId): string {
  return `soldier-art-layer soldier-art-layer--${id}`;
}

function appendArtLayer(group: SVGGElement, layer: SoldierArtLayer): void {
  group.append(
    el('image', {
      class: layerClass(layer.id),
      'data-layer': layer.id,
      href: SOLDIER_ART[layer.id],
      x: 0,
      y: 0,
      width: SOLDIER_ART_CANVAS,
      height: SOLDIER_ART_CANVAS,
      preserveAspectRatio: 'none',
    }),
  );
}

function layerMarkup(layer: SoldierArtLayer): string {
  return `<image class="${layerClass(layer.id)}" data-layer="${layer.id}" href="${escapeHtml(
    SOLDIER_ART[layer.id],
  )}" x="0" y="0" width="${SOLDIER_ART_CANVAS}" height="${SOLDIER_ART_CANVAS}" preserveAspectRatio="none" />`;
}

/** DOM version of already-resolved layered art, shared by tokens and detached limbs. */
export function renderSoldierArtLayers(layers: readonly SoldierArtLayer[]): SVGGElement {
  const group = el('g', { class: 'soldier-art' });
  for (const layer of layers) appendArtLayer(group, layer);
  return group;
}

/** DOM version of the shared layered soldier art, used on the board. */
export function renderSoldierArt(appearance: SoldierAppearance): SVGGElement {
  return renderSoldierArtLayers(resolveSoldierArt(appearance));
}

/** Markup version of the shared layered soldier art, used by muster cards. */
export function renderMusterFigureSvg(
  armor: readonly ArmorId[],
  held: readonly HandItem[],
): string {
  const layers = resolveSoldierArt({ armor, held });
  return `<svg class="figure-svg figure-svg--art" viewBox="${MUSTER_FIGURE_VIEWBOX}" aria-hidden="true" focusable="false"><g class="soldier-art">${layers
    .map(layerMarkup)
    .join('')}</g></svg>`;
}

function renderNameLabel(token: TokenSoldier, palette: OwnerPalette): SVGTextElement {
  const label = el('text', {
    class: 'token-name token-name-label',
    x: 0,
    y: TOKEN_NAME_Y,
    'text-anchor': 'middle',
    fill: palette.nameInk,
    stroke: palette.nameHalo,
  });
  label.textContent = token.name?.trim() || `Soldier ${token.index + 1}`;
  return label;
}

export interface TokenRenderOptions {
  readonly orientation: BoardOrientation;
}

/** Render one battle token: owner base, rotating layered art, then upright chrome. */
export function renderToken(token: TokenSoldier, options: TokenRenderOptions): SVGGElement {
  const palette = PALETTES[token.owner];
  const root = el('g', {
    class: `token token--p${token.owner + 1}`,
    'data-token-id': token.id,
    'data-token-tile': token.tile,
    'data-owner': token.owner,
    'aria-hidden': 'true',
  });

  const ground = el('g', { class: 'token-ground' });
  ground.append(
    el('circle', {
      class: 'token-owner-halo',
      r: TOKEN_ART_FRAME.ownerRingRadius,
      fill: 'none',
      stroke: palette.ringHalo,
      'stroke-width': 8,
      opacity: 0.18,
    }),
    el('circle', {
      class: 'token-owner-ring',
      r: TOKEN_ART_FRAME.ownerRingRadius,
      fill: 'none',
      stroke: palette.ring,
      'stroke-width': 2.8,
      opacity: 0.9,
    }),
  );

  const shadow = el('ellipse', {
    class: 'token-shadow',
    cx: 0,
    cy: 2,
    rx: 58,
    ry: 39,
    fill: '#160f08',
    opacity: 0.24,
  });

  const angle = facingAngleDeg(token.facing, options.orientation);
  // Fold the shared canvas into board units around the body pivot, then rotate
  // the whole framed soldier. The facing wrapper is what turn animations
  // update, and the artwork stays centred on its tile at every angle.
  const art = el('g', {
    class: 'token-art',
    transform: `scale(${TOKEN_ART_FRAME.scale}) translate(${-TOKEN_ART_FRAME.pivotX} ${-TOKEN_ART_FRAME.pivotY})`,
  });
  art.append(
    renderSoldierArt({
      held: token.held,
      armor: token.armor,
      lostArm: token.lostArm ?? null,
    }),
  );
  const facing = el('g', {
    class: 'token-facing',
    transform: `rotate(${angle})`,
  });
  facing.append(shadow, art);

  const chrome = el('g', { class: 'token-chrome' });
  chrome.append(renderNameLabel(token, palette), renderStatusBadges(token.status));

  root.append(ground, facing, chrome);
  if (token.status && !token.status.alive) root.classList.add('token--dead');
  return root;
}
