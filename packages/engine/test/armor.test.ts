import { describe, expect, it } from 'vitest';
import {
  UNARMORED,
  armorWeight,
  canWear,
  damageOutermost,
  outermost,
  protection,
  vulnerability,
  wear,
  type ArmorStack,
} from '../src/combat/armor';
import { ARMOR } from '../src/data/armor';

const gambeson = { id: 'gambeson' as const, damage: 0 };
const chainmail = { id: 'chainmail' as const, damage: 0 };
const fullPlate = { id: 'fullPlate' as const, damage: 0 };

describe('armor stack', () => {
  it('reports protection per damage type from the table', () => {
    expect(protection([gambeson], 'slashing')).toBe(1);
    expect(protection([gambeson], 'bludgeoning')).toBe(2);
    expect(protection([gambeson], 'piercing')).toBe(0);
    expect(protection([chainmail], 'slashing')).toBe(2);
    expect(protection([chainmail], 'piercing')).toBe(2);
    expect(protection([fullPlate], 'slashing')).toBe(3);
    expect(protection([fullPlate], 'piercing')).toBe(2);
    expect(protection([fullPlate], 'bludgeoning')).toBe(2);
  });

  it('sums the combined protection of all worn layers', () => {
    const stack = [gambeson, chainmail, fullPlate];
    // The rulebook's worked example prints 6/4/6 here; the armour table
    // gives 6/4/4 because Chainmail has no bludgeoning protection.
    expect(protection(stack, 'slashing')).toBe(6);
    expect(protection(stack, 'piercing')).toBe(4);
    expect(protection(stack, 'bludgeoning')).toBe(4);
  });

  it('takes its vulnerability from the outermost layer', () => {
    expect(vulnerability([gambeson])).toBe('slashing');
    expect(vulnerability([gambeson, chainmail])).toBe('piercing');
    expect(vulnerability([gambeson, chainmail, fullPlate])).toBe('bludgeoning');
    expect(vulnerability(UNARMORED)).toBeNull();
  });

  it('removes one from every protection value per damage event', () => {
    const hit = damageOutermost([gambeson, chainmail, fullPlate]);
    expect(hit.failed).toBeNull();
    expect(hit.stack.at(-1)).toEqual({ id: 'fullPlate', damage: 1 });
    expect(protection(hit.stack, 'slashing')).toBe(5);
    expect(protection(hit.stack, 'piercing')).toBe(3);
    expect(protection(hit.stack, 'bludgeoning')).toBe(3);
  });

  it('fails the outermost layer after its grade in damage events', () => {
    expect(ARMOR.gambeson.grade).toBe(1);
    expect(ARMOR.chainmail.grade).toBe(2);
    expect(ARMOR.fullPlate.grade).toBe(3);

    // Three bludgeoning hits strip Full Plate, exposing Chainmail.
    let stack: ArmorStack = [gambeson, chainmail, fullPlate];
    stack = damageOutermost(stack).stack;
    stack = damageOutermost(stack).stack;
    const third = damageOutermost(stack);
    expect(third.failed).toBe('fullPlate');
    stack = third.stack;
    expect(stack.map((l) => l.id)).toEqual(['gambeson', 'chainmail']);
    expect(vulnerability(stack)).toBe('piercing');
    // Back to the table values: 3 slashing, 2 piercing, 2 bludgeoning.
    expect(protection(stack, 'slashing')).toBe(3);
    expect(protection(stack, 'piercing')).toBe(2);
    expect(protection(stack, 'bludgeoning')).toBe(2);

    // Two piercing hits strip Chainmail, exposing Gambeson.
    stack = damageOutermost(stack).stack;
    expect(protection(stack, 'slashing')).toBe(2);
    expect(protection(stack, 'piercing')).toBe(1);
    expect(protection(stack, 'bludgeoning')).toBe(2);
    const second = damageOutermost(stack);
    expect(second.failed).toBe('chainmail');
    stack = second.stack;
    expect(stack.map((l) => l.id)).toEqual(['gambeson']);
    expect(vulnerability(stack)).toBe('slashing');
    expect(protection(stack, 'slashing')).toBe(1);
    expect(protection(stack, 'bludgeoning')).toBe(2);

    // One slashing hit strips the Gambeson.
    const last = damageOutermost(stack);
    expect(last.failed).toBe('gambeson');
    expect(last.stack).toEqual([]);
  });

  it('does nothing when there is no armour left', () => {
    expect(damageOutermost(UNARMORED)).toEqual({ stack: UNARMORED, failed: null });
  });

  it('refuses duplicate armour types', () => {
    expect(canWear([gambeson], 'gambeson')).toBe(false);
    expect(canWear([gambeson], 'chainmail')).toBe(true);
    expect(() => wear([gambeson], 'gambeson')).toThrow();
  });

  it('wears armour lightest to heaviest regardless of the order put on', () => {
    let stack = wear(UNARMORED, 'fullPlate');
    stack = wear(stack, 'gambeson');
    stack = wear(stack, 'chainmail');
    expect(stack.map((l) => l.id)).toEqual(['gambeson', 'chainmail', 'fullPlate']);
    expect(outermost(stack)?.id).toBe('fullPlate');
  });

  it('only counts worn layers toward weight', () => {
    expect(armorWeight([gambeson])).toBe(20);
    expect(armorWeight([gambeson, chainmail, fullPlate])).toBe(170);
    expect(armorWeight(UNARMORED)).toBe(0);
  });
});
