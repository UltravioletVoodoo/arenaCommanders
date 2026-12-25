import { describe, expect, it } from 'vitest';
import { makeTool, makeWeapon, type ArmorId } from '@arena/engine';
import { resolveSoldierArt } from '../src/tokens/appearance';
import { SOLDIER_ART } from '../src/tokens/art';

const ids = (held: Parameters<typeof resolveSoldierArt>[0]['held'], armor: readonly ArmorId[] = []) =>
  resolveSoldierArt({ held, armor }).map((layer) => layer.id);

const axe = makeWeapon('axe', 'axe');
const sword = makeWeapon('sword', 'longsword');
const dagger = makeWeapon('dagger', 'dagger');
const sling = makeWeapon('sling', 'sling');
const shield = makeTool('shield', 'shield');
const bolas = makeTool('bolas', 'bolas');

describe('soldier art resolver', () => {
  it('starts with the base and gives an unarmed soldier two bare hands', () => {
    expect(ids([])).toEqual(['base', 'hand-left', 'hand-right']);
  });

  it('places one-handed tools on the left and weapons on the right', () => {
    expect(ids([axe])).toEqual(['base', 'hand-left', 'axe-right']);
    expect(ids([shield])).toEqual(['base', 'shield-left', 'hand-right']);
    expect(ids([bolas])).toEqual(['base', 'bolas-left', 'hand-right']);
    expect(ids([dagger])).toEqual(['base', 'hand-left', 'dagger-right']);
    expect(ids([sling])).toEqual(['base', 'hand-left', 'sling-right']);
    expect(ids([sword])).toEqual(['base', 'hand-left', 'longsword-right']);
  });

  it('keeps a left-preferring tool and right-preferring weapon in their hands regardless of order', () => {
    expect(ids([axe, shield])).toEqual(['base', 'shield-left', 'axe-right']);
    expect(ids([shield, axe])).toEqual(['base', 'shield-left', 'axe-right']);
    expect(ids([sword, bolas])).toEqual(['base', 'bolas-left', 'longsword-right']);
  });

  it('fills the opposite hand when both items prefer the same side', () => {
    // Weapons prefer right: the first keeps it, the second fills the left.
    expect(ids([axe, sword])).toEqual(['base', 'longsword-left', 'axe-right']);
    expect(ids([sword, dagger])).toEqual(['base', 'dagger-left', 'longsword-right']);
    // Tools prefer left: the first keeps it, the second fills the right.
    expect(ids([shield, bolas])).toEqual(['base', 'shield-left', 'bolas-right']);
    expect(ids([bolas, shield])).toEqual(['base', 'bolas-left', 'shield-right']);
  });

  it('paints armour lightest to heaviest regardless of acquisition order', () => {
    expect(ids([], ['fullPlate', 'gambeson'])).toEqual([
      'base',
      'gambeson',
      'plate',
      'hand-left',
      'hand-right',
    ]);
    expect(ids([], ['fullPlate', 'chainmail', 'gambeson'])).toEqual([
      'base',
      'gambeson',
      'chain',
      'plate',
      'hand-left',
      'hand-right',
    ]);
    expect(ids([], ['chainmail', 'fullPlate'])).toEqual([
      'base',
      'chain',
      'plate',
      'hand-left',
      'hand-right',
    ]);
  });

  it('drops a failed armour layer and reveals the layers underneath', () => {
    expect(ids([axe], ['gambeson', 'chainmail'])).toEqual([
      'base',
      'gambeson',
      'chain',
      'hand-left',
      'axe-right',
    ]);
    expect(ids([axe], ['gambeson'])).toEqual([
      'base',
      'gambeson',
      'hand-left',
      'axe-right',
    ]);
    expect(ids([axe], [])).toEqual(['base', 'hand-left', 'axe-right']);
  });

  it('draws two-handed weapons as one combined grip', () => {
    const hammer = makeWeapon('hammer', 'warhammer');
    const spear = makeWeapon('spear', 'spear');
    expect(ids([hammer], ['chainmail'])).toEqual(['base', 'chain', 'warhammer']);
    expect(ids([spear])).toEqual(['base', 'spear']);
  });

  it('keeps the main hand on the bow and katana and leaves the other hand bare', () => {
    const bow = makeWeapon('bow', 'longbow');
    const katana = makeWeapon('katana', 'katana');
    expect(ids([bow], ['gambeson'])).toEqual([
      'base',
      'gambeson',
      'hand-right',
      'bow',
    ]);
    expect(ids([katana], ['gambeson', 'fullPlate'])).toEqual([
      'base',
      'gambeson',
      'plate',
      'hand-left',
      'katana-right',
    ]);
  });

  it('only resolves ids present in the imported art manifest', () => {
    const all = [
      ...ids([axe, shield], ['gambeson', 'chainmail', 'fullPlate']),
      ...ids([makeWeapon('hammer', 'warhammer')]),
      ...ids([makeWeapon('spear', 'spear')]),
      ...ids([makeWeapon('bow', 'longbow')]),
      ...ids([makeWeapon('katana', 'katana')]),
    ];
    for (const id of all) {
      expect(SOLDIER_ART[id]).toBeTruthy();
    }
  });
});
