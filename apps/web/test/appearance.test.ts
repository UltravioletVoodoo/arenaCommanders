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

  it('layers held tools and weapons under the base, with empty hands on top', () => {
    expect(ids([axe])).toEqual(['axe-right', 'base', 'hand-left']);
    expect(ids([shield])).toEqual(['shield-left', 'base', 'hand-right']);
    expect(ids([bolas])).toEqual(['bolas-left', 'base', 'hand-right']);
    expect(ids([dagger])).toEqual(['dagger-right', 'base', 'hand-left']);
    expect(ids([sling])).toEqual(['sling-right', 'base', 'hand-left']);
    expect(ids([sword])).toEqual(['longsword-right', 'base', 'hand-left']);
  });

  it('keeps a left-preferring tool and right-preferring weapon in their hands regardless of order', () => {
    expect(ids([axe, shield])).toEqual(['shield-left', 'axe-right', 'base']);
    expect(ids([shield, axe])).toEqual(['shield-left', 'axe-right', 'base']);
    expect(ids([sword, bolas])).toEqual(['bolas-left', 'longsword-right', 'base']);
  });

  it('fills the opposite hand when both items prefer the same side', () => {
    // Weapons prefer right: the first keeps it, the second fills the left.
    expect(ids([axe, sword])).toEqual(['longsword-left', 'axe-right', 'base']);
    expect(ids([sword, dagger])).toEqual(['dagger-left', 'longsword-right', 'base']);
    // Tools prefer left: the first keeps it, the second fills the right.
    expect(ids([shield, bolas])).toEqual(['shield-left', 'bolas-right', 'base']);
    expect(ids([bolas, shield])).toEqual(['bolas-left', 'shield-right', 'base']);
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

  it('layers base and armour over held equipment', () => {
    expect(ids([axe], ['gambeson', 'chainmail'])).toEqual([
      'axe-right',
      'base',
      'gambeson',
      'chain',
      'hand-left',
    ]);
    expect(ids([shield], ['gambeson', 'chainmail', 'fullPlate'])).toEqual([
      'shield-left',
      'base',
      'gambeson',
      'chain',
      'plate',
      'hand-right',
    ]);
  });

  it('drops a failed armour layer and reveals the layers underneath', () => {
    expect(ids([axe], ['gambeson', 'chainmail'])).toEqual([
      'axe-right',
      'base',
      'gambeson',
      'chain',
      'hand-left',
    ]);
    expect(ids([axe], ['gambeson'])).toEqual([
      'axe-right',
      'base',
      'gambeson',
      'hand-left',
    ]);
    expect(ids([axe], [])).toEqual(['axe-right', 'base', 'hand-left']);
  });

  it('draws two-handed weapons as one combined grip', () => {
    const hammer = makeWeapon('hammer', 'warhammer');
    const spear = makeWeapon('spear', 'spear');
    expect(ids([hammer], ['chainmail'])).toEqual(['warhammer', 'base', 'chain']);
    expect(ids([spear])).toEqual(['spear', 'base']);
  });

  it('keeps the main hand on the bow and katana and leaves the other hand bare', () => {
    const bow = makeWeapon('bow', 'longbow');
    const katana = makeWeapon('katana', 'katana');
    expect(ids([bow], ['gambeson'])).toEqual([
      'bow',
      'base',
      'gambeson',
      'hand-right',
    ]);
    expect(ids([katana], ['gambeson', 'fullPlate'])).toEqual([
      'katana-right',
      'base',
      'gambeson',
      'plate',
      'hand-left',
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
