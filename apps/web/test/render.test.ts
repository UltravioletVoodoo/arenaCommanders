import { describe, expect, it } from 'vitest';
import { makeTool, makeWeapon } from '@arena/engine';
import { SOLDIER_ART } from '../src/tokens/art';
import {
  MUSTER_FIGURE_VIEWBOX,
  TOKEN_ART_FRAME,
  TOKEN_NAME_Y,
  renderMusterFigureSvg,
  renderToken,
} from '../src/tokens/render';
import { renderStatusBadges } from '../src/tokens/statusBadges';
import type { TokenSoldier } from '../src/tokens/model';
import type { SoldierStatusSnapshot } from '../src/soldiers/status';

function token(overrides: Partial<TokenSoldier> = {}): TokenSoldier {
  return {
    id: 'p1-s1',
    owner: 0,
    index: 0,
    name: 'Aldric',
    tile: 11,
    facing: 0,
    held: [makeWeapon('w1', 'longsword')],
    armor: [],
    ...overrides,
  };
}

function snapshot(overrides: Partial<SoldierStatusSnapshot> = {}): SoldierStatusSnapshot {
  return {
    alive: true,
    bleeding: false,
    grapple: null,
    dazed: false,
    blindLeft: false,
    blindRight: false,
    reactionAvailable: true,
    woundState: 'healthy',
    ...overrides,
  };
}

function layers(root: ParentNode): (string | null)[] {
  return [...root.querySelectorAll('[data-layer]')].map((layer) => layer.getAttribute('data-layer'));
}

describe('token renderer', () => {
  it('renders layered tokens for both owners and orientations', () => {
    for (const owner of [0, 1] as const) {
      for (const orientation of ['p1-bottom', 'p2-bottom'] as const) {
        const root = renderToken(token({ owner }), { orientation });
        expect(root.classList.contains('token')).toBe(true);
        expect(root.classList.contains(`token--p${owner + 1}`)).toBe(true);
        expect(root.getAttribute('data-owner')).toBe(String(owner));
        expect(root.querySelector('.token-art')).not.toBeNull();
        expect(root.querySelector('.token-owner-ring')).not.toBeNull();
        expect(root.querySelectorAll('.token--medallion, .token--crest, .token--miniature')).toHaveLength(0);
      }
    }
  });

  it('renders the resolved art images in order with their imported URLs', () => {
    const root = renderToken(
      token({
        held: [makeWeapon('w1', 'axe'), makeTool('t1', 'shield')],
        armor: ['gambeson', 'fullPlate'],
      }),
      { orientation: 'p1-bottom' },
    );
    expect(layers(root)).toEqual([
      'shield-left',
      'axe-right',
      'base',
      'gambeson',
      'plate',
    ]);
    for (const image of root.querySelectorAll('.soldier-art-layer')) {
      const id = image.getAttribute('data-layer') as keyof typeof SOLDIER_ART;
      expect(image.getAttribute('href')).toBe(SOLDIER_ART[id]);
    }
  });

  it('uses separate bare-hand images and no equipment chips', () => {
    const none = renderToken(token({ held: [], armor: [] }), { orientation: 'p1-bottom' });
    expect(layers(none)).toEqual(['base', 'hand-left', 'hand-right']);
    expect(none.querySelectorAll('.gear-chip')).toHaveLength(0);
  });

  it('rotates only the facing group for facing and never rotates the chrome', () => {
    const rotated = renderToken(token({ facing: 2, owner: 1 }), { orientation: 'p1-bottom' });
    const art = rotated.querySelector<SVGGElement>('.token-art')!;
    expect(art.getAttribute('transform')).toBe(
      `scale(${TOKEN_ART_FRAME.scale}) translate(${-TOKEN_ART_FRAME.pivotX} ${-TOKEN_ART_FRAME.pivotY})`,
    );
    const facing = rotated.querySelector<SVGGElement>('.token-facing')!;
    expect(facing.getAttribute('transform')).toBe('rotate(300)');
    expect(facing.querySelectorAll('[data-layer]').length).toBeGreaterThan(0);
    // The ground shadow turns with the soldier art rather than staying fixed.
    expect(facing.querySelector('.token-shadow')).not.toBeNull();
    expect(rotated.querySelectorAll('.token-shadow')).toHaveLength(1);
    const chrome = rotated.querySelector<SVGGElement>('.token-chrome')!;
    expect(chrome.getAttribute('transform')).toBeNull();
    const name = chrome.querySelector<SVGTextElement>('.token-name')!;
    expect(name.getAttribute('x')).toBe('0');
    expect(name.getAttribute('y')).toBe(String(TOKEN_NAME_Y));
    expect(name.getAttribute('text-anchor')).toBe('middle');
    expect(name.textContent).toBe('Aldric');
    expect(chrome.querySelector('.token-letter-badge')).toBeNull();
    expect(chrome.querySelector('.token-letter')).toBeNull();
    expect(rotated.classList.contains('token--p2')).toBe(true);
  });

  it('gives Player 2 the team-treatment class while Player 1 stays untinted', () => {
    const p1 = renderToken(token({ owner: 0 }), { orientation: 'p2-bottom' });
    const p2 = renderToken(token({ owner: 1 }), { orientation: 'p2-bottom' });
    expect(p1.classList.contains('token--p1')).toBe(true);
    expect(p1.classList.contains('token--p2')).toBe(false);
    expect(p2.classList.contains('token--p2')).toBe(true);
  });

  it('renders dead tokens with the dead class and upright names', () => {
    const root = renderToken(
      token({ status: snapshot({ alive: false, bleeding: true }) }),
      { orientation: 'p1-bottom' },
    );
    expect(root.classList.contains('token--dead')).toBe(true);
    expect(root.querySelectorAll('.token-name')).toHaveLength(1);
    expect(root.querySelector('.token-name')?.textContent).toBe('Aldric');
    expect(root.querySelectorAll('.status-badge')).toHaveLength(0);
  });

  it('appends status badges for every mark kind', () => {
    const status = snapshot({
      bleeding: true,
      grapple: 'melee',
      dazed: true,
      blindLeft: true,
      blindRight: true,
      woundState: 'grave',
      reactionAvailable: false,
    });
    const root = renderToken(token({ status }), { orientation: 'p2-bottom' });
    const badges = root.querySelectorAll('.status-badge');
    expect(badges).toHaveLength(6);

    for (const mark of ['bleeding', 'grapple', 'dazed', 'blinded', 'grave', 'noReaction']) {
      expect(root.querySelector(`.status-badge--${mark}`)).not.toBeNull();
    }
  });
});

describe('muster soldier figure', () => {
  it('renders the same layered art upright for a card', () => {
    const markup = renderMusterFigureSvg(
      ['gambeson', 'fullPlate'],
      [makeWeapon('w1', 'katana')],
    );
    const host = document.createElement('div');
    host.innerHTML = markup;
    const svg = host.querySelector('svg')!;
    expect(svg.classList.contains('figure-svg--art')).toBe(true);
    expect(svg.getAttribute('viewBox')).toBe(MUSTER_FIGURE_VIEWBOX);
    expect(layers(svg)).toEqual(['katana-right', 'base', 'gambeson', 'plate', 'hand-left']);
    for (const image of svg.querySelectorAll('.soldier-art-layer')) {
      const id = image.getAttribute('data-layer') as keyof typeof SOLDIER_ART;
      expect(image.getAttribute('href')).toBe(SOLDIER_ART[id]);
    }
    expect(svg.querySelector('.token-owner-ring')).toBeNull();
    expect(svg.querySelector('.status-badge')).toBeNull();
  });

  it('updates from the supplied armour and held items alone', () => {
    const noKit = document.createElement('div');
    noKit.innerHTML = renderMusterFigureSvg([], []);
    expect(layers(noKit)).toEqual(['base', 'hand-left', 'hand-right']);

    const bow = document.createElement('div');
    bow.innerHTML = renderMusterFigureSvg([], [makeWeapon('bow', 'longbow')]);
    expect(layers(bow)).toEqual(['bow', 'base', 'hand-right']);
  });
});

describe('status badges', () => {
  it('renders an empty group when there is nothing to flag', () => {
    const empty = renderStatusBadges(undefined);
    expect(empty.classList.contains('status-badges')).toBe(true);
    expect(empty.children).toHaveLength(0);

    const healthy = renderStatusBadges(snapshot());
    expect(healthy.children).toHaveLength(0);
  });

  it('renders a coloured badge with a glyph for every mark kind', () => {
    const status = snapshot({
      bleeding: true,
      grapple: 'bolas',
      dazed: true,
      blindLeft: true,
      woundState: 'wounded',
      reactionAvailable: false,
    });
    const group = renderStatusBadges(status);
    const kinds = [...group.querySelectorAll('.status-badge')].map(
      (badge) =>
        [...badge.classList]
          .find((name) => name.startsWith('status-badge--'))
          ?.replace('status-badge--', ''),
    );
    expect(kinds).toEqual(['bleeding', 'bolas', 'dazed', 'blinded', 'wounded', 'noReaction']);
    for (const badge of group.querySelectorAll<SVGGElement>('.status-badge')) {
      expect(badge.style.color).toBeTruthy();
      expect(badge.querySelector('.status-badge-glyph')?.innerHTML.length).toBeGreaterThan(0);
    }
  });
});
