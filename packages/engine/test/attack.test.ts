import { describe, expect, it } from 'vitest';
import { UNARMORED, protection, wear, type ArmorStack } from '../src/combat/armor';
import { resolveAttack, type AttackInput } from '../src/combat/attack';
import { Severity, downgradeSeverity, upgradeSeverity } from '../src/combat/severity';

const gambeson = wear(UNARMORED, 'gambeson');
const chainmail = wear(UNARMORED, 'chainmail');
const fullPlate = wear(UNARMORED, 'fullPlate');
const gambesonChainmail = wear(chainmail, 'gambeson');
const fullSuit = wear(wear(UNARMORED, 'gambeson'), 'chainmail');
const mailed: ArmorStack = wear(fullSuit, 'fullPlate');

function attack(overrides: Partial<AttackInput> = {}) {
  return resolveAttack({
    roll: 3,
    damageType: 'slashing',
    armor: UNARMORED,
    ...overrides,
  });
}

describe('severity ladder', () => {
  it('maps the d20 exactly as the rulebook table does', () => {
    expect(downgradeSeverity(Severity.Critical)).toBe(Severity.Major);
    expect(upgradeSeverity(Severity.Critical)).toBe(Severity.Death);
    expect(upgradeSeverity(Severity.Death)).toBe(Severity.Death);

    const expected: [number, Severity][] = [
      [2, Severity.Minor],
      [7, Severity.Minor],
      [8, Severity.Major],
      [13, Severity.Major],
      [14, Severity.Critical],
      [19, Severity.Critical],
      [20, Severity.Death],
    ];
    for (const [roll, severity] of expected) {
      expect(attack({ roll }).severity).toBe(severity);
    }
  });
});

describe('unarmoured attacks', () => {
  it('turns a natural 1 into a miss', () => {
    const result = attack({ roll: 1 });
    expect(result.miss).toBe(true);
    expect(result.severity).toBe(Severity.None);
    expect(result.injuryType).toBeNull();
  });

  it('carries the damage type through to the injury', () => {
    expect(attack({ roll: 8, damageType: 'piercing' }).injuryType).toBe('piercing');
    expect(attack({ roll: 8, damageType: 'bludgeoning' }).injuryType).toBe('bludgeoning');
    expect(attack({ roll: 8, damageType: 'slashing' }).injuryType).toBe('slashing');
  });

  it('kills on a natural 20', () => {
    const result = attack({ roll: 20 });
    expect(result.instantDeath).toBe(true);
    expect(result.severity).toBe(Severity.Death);
  });
});

describe('armour reduction', () => {
  it('reduces severity by the protection of the matching type', () => {
    // Critical slashing (3) against Gambeson (1) becomes Major.
    expect(attack({ roll: 14, armor: gambeson }).severity).toBe(Severity.Major);
    // Critical piercing against Gambeson (0 protection) stays Critical.
    expect(attack({ roll: 14, armor: gambeson, damageType: 'piercing' }).severity).toBe(Severity.Critical);
    // Major piercing against Chainmail (2) becomes None.
    expect(attack({ roll: 8, armor: chainmail, damageType: 'piercing' }).severity).toBe(Severity.None);
    // Critical slashing against Full Plate (3) becomes None.
    expect(attack({ roll: 14, armor: fullPlate }).severity).toBe(Severity.None);
  });

  it('floors at no injury rather than going negative', () => {
    const result = attack({ roll: 2, armor: fullSuit });
    expect(result.severity).toBe(Severity.None);
    expect(result.injuryType).toBeNull();
  });

  it('still damages vulnerable armour when the injury is reduced to nothing', () => {
    const result = attack({ roll: 2, armor: gambeson });
    expect(result.severity).toBe(Severity.None);
    expect(result.armorDamaged).toBe(true);
    expect(result.armorFailed).toBe('gambeson');
    expect(result.armor).toEqual([]);
  });

  it('does not damage armour that is not vulnerable to the hit', () => {
    const result = attack({ roll: 14, armor: chainmail }); // slashing vs chainmail
    expect(result.armorDamaged).toBe(false);
    expect(result.armor).toBe(chainmail);
  });

  it('lets secondary damage be used for the armour check', () => {
    // Slashing against Chainmail does not mark it...
    const withoutSecondary = attack({ roll: 8, armor: gambesonChainmail });
    expect(withoutSecondary.armorDamaged).toBe(false);

    // ...but piercing (secondary) does, even though the injury is slashing.
    const withSecondary = attack({
      roll: 8,
      armor: gambesonChainmail,
      armorDamageType: 'piercing',
    });
    expect(withSecondary.severity).toBe(Severity.None);
    expect(withSecondary.armorDamaged).toBe(true);
    expect(withSecondary.armor.at(-1)).toEqual({ id: 'chainmail', damage: 1 });
    expect(protection(withSecondary.armor, 'piercing')).toBe(1);
  });

  it('degrades the whole stack one hit at a time', () => {
    let armor: ArmorStack = mailed;
    for (let i = 0; i < 3; i += 1) {
      const result = attack({ roll: 8, armor, damageType: 'bludgeoning' });
      armor = result.armor;
      if (i < 2) expect(result.armorFailed).toBeNull();
      else expect(result.armorFailed).toBe('fullPlate');
    }
    expect(armor.map((l) => l.id)).toEqual(['gambeson', 'chainmail']);
  });

  it('takes no armour damage on a natural 1', () => {
    const result = attack({ roll: 1, armor: gambeson });
    expect(result.miss).toBe(true);
    expect(result.armorDamaged).toBe(false);
    expect(result.armor).toBe(gambeson);
  });

  it('takes no armour damage when the blow is dodged or parried', () => {
    for (const defense of ['dodge', 'parry'] as const) {
      const result = attack({ roll: 14, armor: gambeson, defense });
      expect(result.severity).toBe(Severity.None);
      expect(result.armorDamaged).toBe(false);
      expect(result.armor).toBe(gambeson);
    }
  });

  it('does not let armour soften a natural 20', () => {
    const result = attack({ roll: 20, armor: mailed });
    expect(result.instantDeath).toBe(true);
    expect(result.severity).toBe(Severity.Death);
    expect(result.armorDamaged).toBe(false);
  });
});

describe('weapon properties', () => {
  it('Deadly upgrades injuries against an unarmoured target', () => {
    expect(attack({ roll: 2, deadly: true }).severity).toBe(Severity.Major);
    expect(attack({ roll: 8, deadly: true }).severity).toBe(Severity.Critical);
    const lethal = attack({ roll: 14, deadly: true });
    expect(lethal.severity).toBe(Severity.Death);
    expect(lethal.instantDeath).toBe(true);
  });

  it('Deadly does nothing against any armour', () => {
    expect(attack({ roll: 8, deadly: true, armor: gambeson }).severity).toBe(Severity.Minor);
    expect(attack({ roll: 8, deadly: true, armor: fullPlate }).severity).toBe(Severity.None);
  });

  it('Brutal leaves a minor injury when armour would have prevented everything', () => {
    const plain = attack({ roll: 14, armor: fullPlate });
    expect(plain.severity).toBe(Severity.None);

    const brutal = attack({ roll: 14, armor: fullPlate, brutal: true });
    expect(brutal.severity).toBe(Severity.Minor);
    expect(brutal.injuryType).toBe('slashing');
  });

  it('Brutal still lets a parry prevent the hit but leaves a minor injury', () => {
    const result = attack({ roll: 14, defense: 'parry', brutal: true });
    expect(result.severity).toBe(Severity.Minor);
  });

  it('Brutal does not apply to a Dodge', () => {
    const result = attack({ roll: 14, defense: 'dodge', brutal: true });
    expect(result.severity).toBe(Severity.None);
  });

  it('Backstab ignores armour and leaves it undamaged', () => {
    const normal = attack({ roll: 8, damageType: 'piercing', armor: fullPlate });
    expect(normal.severity).toBe(Severity.None);

    const backstab = attack({
      roll: 8,
      damageType: 'piercing',
      armor: fullPlate,
      backstab: true,
    });
    expect(backstab.severity).toBe(Severity.Major);
    expect(backstab.armorDamaged).toBe(false);
    expect(backstab.armor).toBe(fullPlate);
  });
});
