import { describe, expect, it } from 'vitest';
import { armLayout, heldArmLayout, makeTool, makeWeapon } from '../src/index';

const axe = makeWeapon('axe', 'axe');
const sword = makeWeapon('sword', 'longsword');
const dagger = makeWeapon('dagger', 'dagger');
const shield = makeTool('shield', 'shield');
const bolas = makeTool('bolas', 'bolas');
const bow = makeWeapon('bow', 'longbow');

describe('arm layout', () => {
  it('keeps the existing side preferences and fills the opposite arm second', () => {
    expect(heldArmLayout([axe, sword])).toMatchObject({ left: sword, right: axe, twoHanded: null });
    expect(heldArmLayout([shield, axe])).toMatchObject({ left: shield, right: axe });
    expect(heldArmLayout([shield, bolas])).toMatchObject({ left: shield, right: bolas });
    expect(heldArmLayout([bolas, shield])).toMatchObject({ left: bolas, right: shield });
  });

  it('occupies both arms with a two-handed weapon', () => {
    expect(heldArmLayout([bow])).toEqual({ left: null, right: null, twoHanded: bow });
  });

  it('moves every surviving one-handed item into the remaining arm', () => {
    expect(heldArmLayout([dagger], 'left')).toMatchObject({ left: null, right: dagger });
    expect(heldArmLayout([shield], 'right')).toMatchObject({ left: shield, right: null });
    // A two-handed weapon cannot remain held after an arm is lost.
    expect(heldArmLayout([bow], 'left')).toEqual({ left: null, right: null, twoHanded: null });
  });

  it('places grapple arms after held equipment in stable left-to-right order', () => {
    expect(armLayout([dagger], null, ['victim-1'])).toMatchObject({
      left: null,
      right: dagger,
      grapples: { left: 'victim-1', right: null },
    });
    expect(armLayout([], null, ['victim-1', 'victim-2']).grapples).toEqual({
      left: 'victim-1',
      right: 'victim-2',
    });
    expect(armLayout([shield], null, ['victim-1']).grapples).toEqual({
      left: null,
      right: 'victim-1',
    });
    expect(armLayout([], 'left', ['victim-1']).grapples).toEqual({
      left: null,
      right: 'victim-1',
    });
    // No free arm remains for the grapple.
    expect(armLayout([dagger], 'left', ['victim-1']).grapples).toEqual({
      left: null,
      right: null,
    });
  });
});
