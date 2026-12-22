import { describe, expect, it } from 'vitest';
import { makeTool, makeWeapon } from '@arena/engine';
import { renderToken } from '../src/tokens/render';
import { renderStatusBadges } from '../src/tokens/statusBadges';
import type { TokenSoldier } from '../src/tokens/model';
import type { SoldierStatusSnapshot } from '../src/soldiers/status';

function token(overrides: Partial<TokenSoldier> = {}): TokenSoldier {
  return {
    id: 'p1-s1',
    owner: 0,
    index: 0,
    tile: 11,
    facing: 0,
    held: [makeWeapon('w1', 'longsword')],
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

describe('token renderer', () => {
  it('renders every variant for both owners and orientations', () => {
    for (const variant of ['medallion', 'crest', 'miniature'] as const) {
      for (const owner of [0, 1] as const) {
        for (const orientation of ['p1-bottom', 'p2-bottom'] as const) {
          const root = renderToken(token({ owner }), { variant, orientation });
          expect(root.classList.contains(`token--${variant}`)).toBe(true);
          expect(root.classList.contains(`token--p${owner + 1}`)).toBe(true);
          expect(root.getAttribute('data-owner')).toBe(String(owner));
          expect(root.querySelector('.token-facing')).not.toBeNull();
          expect(root.querySelector('.token-art')).not.toBeNull();
        }
      }
    }
  });

  it('renders equipment chips for zero, one and two held items', () => {
    const none = renderToken(token({ held: [] }), {
      variant: 'medallion',
      orientation: 'p1-bottom',
    });
    expect(none.querySelectorAll('.gear-chip')).toHaveLength(0);

    const one = renderToken(token({ held: [makeWeapon('w1', 'dagger')] }), {
      variant: 'medallion',
      orientation: 'p1-bottom',
    });
    expect(one.querySelectorAll('.gear-chip')).toHaveLength(1);

    const two = renderToken(
      token({ held: [makeWeapon('w1', 'longsword'), makeTool('t1', 'shield')] }),
      { variant: 'crest', orientation: 'p2-bottom' },
    );
    expect(two.querySelectorAll('.gear-chip')).toHaveLength(2);
  });

  it('renders dead tokens with the dead class and upright letters', () => {
    const root = renderToken(
      token({ status: snapshot({ alive: false, bleeding: true }) }),
      { variant: 'miniature', orientation: 'p1-bottom' },
    );
    expect(root.classList.contains('token--dead')).toBe(true);
    expect(root.querySelectorAll('.token-letter')).toHaveLength(2);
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
    const root = renderToken(token({ status }), {
      variant: 'crest',
      orientation: 'p2-bottom',
    });
    const badges = root.querySelectorAll('.status-badge');
    expect(badges).toHaveLength(6);

    for (const mark of ['bleeding', 'grapple', 'dazed', 'blinded', 'grave', 'noReaction']) {
      expect(root.querySelector(`.status-badge--${mark}`)).not.toBeNull();
    }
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
