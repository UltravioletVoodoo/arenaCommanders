import { beforeEach, describe, expect, it } from 'vitest';
import { createGame, makeTool, makeWeapon } from '@arena/engine';
import { markerPosition, renderTileMarker, type TileMarker } from '../src/board/markers';
import { markersFromState, planningTokens, tokensFromState } from '../src/match/boardTokens';
import { makeSetups } from '../src/match/presets';
import {
  createPlanDraft,
  rotateDraftFacing,
  setMoveDestination,
} from '../src/match/planning';
import { equipmentGlyphId } from '../src/tokens/glyphs';

const SVG_NS = 'http://www.w3.org/2000/svg';

function renderInto(marker: TileMarker, index = 0, count = 1): SVGGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const group = renderTileMarker(marker, index, count);
  svg.append(group);
  document.body.append(svg);
  return group;
}

describe('tile markers', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('lays out markers evenly in a row', () => {
    expect(markerPosition(0, 0)).toEqual({ x: 0, y: 58 });
    expect(markerPosition(0, 1)).toEqual({ x: 0, y: 58 });
    expect(markerPosition(0, 2)).toEqual({ x: -13, y: 58 });
    expect(markerPosition(1, 2)).toEqual({ x: 13, y: 58 });
    expect(markerPosition(0, 3)).toEqual({ x: -26, y: 58 });
    expect(markerPosition(2, 3)).toEqual({ x: 26, y: 58 });
  });

  it('renders corpse markers with owner colour, letter and default dagger', () => {
    const group = renderInto({
      id: 'corpse-1',
      tile: 11,
      kind: 'corpse',
      label: 'Player 1 Soldier A (corpse: Longsword)',
      owner: 0,
      letter: 'A',
    });
    expect(group.classList.contains('tile-marker')).toBe(true);
    expect(group.classList.contains('tile-marker--corpse')).toBe(true);
    expect(group.classList.contains('owner-p1')).toBe(true);
    expect(group.getAttribute('data-marker-id')).toBe('corpse-1');
    expect(group.getAttribute('data-marker-kind')).toBe('corpse');
    expect(group.getAttribute('transform')).toBe('translate(0 58)');
    expect(group.querySelector('title')?.textContent).toBe(
      'Player 1 Soldier A (corpse: Longsword)',
    );
    expect(group.querySelector('.marker-letter')?.textContent).toBe('A');
    expect(group.querySelector('.marker-disc')).not.toBeNull();

    const fallback = renderInto({
      id: 'corpse-2',
      tile: 12,
      kind: 'corpse',
      label: 'Player 2 Soldier B (corpse)',
      owner: 1,
    });
    expect(fallback.classList.contains('owner-p2')).toBe(true);
    expect(fallback.querySelector('.marker-letter')?.textContent).toBe('†');
  });

  it('renders ground-item markers with an equipment glyph or fallback dot', () => {
    const axe = makeWeapon('w1', 'axe');
    const group = renderInto({
      id: 'item-w1',
      tile: 12,
      kind: 'item',
      label: 'Axe on the ground',
      glyph: equipmentGlyphId(axe),
    });
    expect(group.classList.contains('tile-marker--item')).toBe(true);
    expect(group.querySelector('.marker-glyph')?.innerHTML.length).toBeGreaterThan(0);
    expect(group.querySelector('.marker-dot')).toBeNull();
    expect(group.getAttribute('transform')).toBe('translate(0 58)');

    const plain = renderInto(
      { id: 'item-w2', tile: 12, kind: 'item', label: 'Unknown on the ground' },
      1,
      2,
    );
    expect(plain.querySelector('.marker-dot')).not.toBeNull();
    expect(plain.querySelector('.marker-glyph')).toBeNull();
    expect(plain.getAttribute('transform')).toBe('translate(13 58)');
  });
});

describe('state to board tokens and markers', () => {
  function fixture() {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 4);
    const first = state.soldiers[0]!;
    const second = state.soldiers[1]!;
    first.alive = false;
    second.alive = false;
    second.held = [];
    second.stowed = [];
    state.groundItems.push(
      { tile: 12, item: makeWeapon('ground-axe', 'axe') },
      { tile: 13, item: makeTool('ground-shield', 'shield') },
    );
    return { state, first, second };
  }

  it('turns only living soldiers into tokens', () => {
    const { state, first, second } = fixture();
    const tokens = tokensFromState(state);
    expect(tokens).toHaveLength(6);
    expect(tokens.some((token) => token.id === first.id)).toBe(false);
    expect(tokens.some((token) => token.id === second.id)).toBe(false);
    const token = tokens[0]!;
    expect(token.owner).toBe(0);
    expect(token.tile).toBeGreaterThan(0);
    expect(token.held.length).toBeGreaterThan(0);
    expect(token.armor).toEqual(first.armor.map((layer) => layer.id));
    expect(token.status?.alive).toBe(true);
  });

  it('turns an in-place planned rotation on the planning token', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 4);
    const soldier = state.soldiers.find((candidate) => candidate.owner === 0)!;
    let draft = createPlanDraft(state, 0);
    let token = planningTokens(state, 0, draft).find((candidate) => candidate.id === soldier.id)!;
    expect(token.facing).toBe(soldier.facing);

    draft = rotateDraftFacing(draft, soldier, 1);
    token = planningTokens(state, 0, draft).find((candidate) => candidate.id === soldier.id)!;
    expect(token.facing).toBe((soldier.facing + 1) % 6);

    // A Move to another tile previews the destination separately, leaving the
    // original token at its current facing.
    const destination = soldier.tile + 1;
    draft = setMoveDestination(draft, soldier.id, 0, destination, [destination], 2);
    token = planningTokens(state, 0, draft).find((candidate) => candidate.id === soldier.id)!;
    expect(token.facing).toBe(soldier.facing);
  });

  it('turns corpses and loose items into markers', () => {
    const { state, first, second } = fixture();
    const markers = markersFromState(state);
    const corpse = markers.find((marker) => marker.id === `corpse-${first.id}`);
    expect(corpse).toMatchObject({
      tile: first.tile,
      kind: 'corpse',
      owner: 0,
      letter: 'A',
    });
    expect(corpse?.label).toContain('(corpse: Longsword, Shield, Dagger)');

    const bare = markers.find((marker) => marker.id === `corpse-${second.id}`);
    expect(bare?.label).toBe('Player 1 Soldier B (corpse)');

    const axe = markers.find((marker) => marker.id === 'item-ground-axe');
    expect(axe).toMatchObject({
      tile: 12,
      kind: 'item',
      label: 'Axe on the ground',
      glyph: equipmentGlyphId(state.groundItems[0]!.item),
    });
    expect(markers.find((marker) => marker.id === 'item-ground-shield')?.label).toBe(
      'Shield on the ground',
    );
  });
});
