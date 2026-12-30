import { describe, expect, it } from 'vitest';
import {
  SHOP_STOCK,
  MUSTER_BUDGET,
  START_TILES,
  defaultSoldierName,
  musterRosterToSetup,
  musterSoldierName,
  validateMusterRoster,
  type MusterRosterData,
  type MusterSoldierData,
} from '../src/index';

function soldier(overrides: Partial<MusterSoldierData> = {}, index = 0): MusterSoldierData {
  return {
    name: 'Soldier',
    tile: START_TILES[0]![index]!,
    held: [],
    stowed: [],
    armor: [],
    arrows: 0,
    bullets: 0,
    ...overrides,
  };
}

function rosterWith(
  overrides: Partial<MusterSoldierData> = {},
  others: Partial<MusterSoldierData>[] = [],
): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) =>
      soldier(
        {
          ...overrides,
          ...(others[index] ?? {}),
          ...(others[index]?.tile !== undefined || overrides.tile !== undefined
            ? {}
            : { tile: START_TILES[0]![index]! }),
        },
        index,
      ),
    ),
  };
}

describe('muster validation coverage', () => {
  it('rejects non-roster and non-soldier shapes', () => {
    for (const bad of [null, undefined, 5, 'x', [], { soldiers: 'no' }, {}]) {
      expect(validateMusterRoster(bad)).toContain('Roster must contain a soldiers list.');
    }
    expect(validateMusterRoster({ soldiers: [null, 5, 'x', []] })[0]).toMatch(
      /not a valid soldier/,
    );
    expect(validateMusterRoster(rosterWith({ name: 5 as unknown as string }))[0]).toMatch(
      /has no name/,
    );
  });

  it('rejects invalid equipment, armour and ammunition shapes', () => {
    for (const held of [
      'nope',
      [{ kind: 'weapon', id: 'missing' }],
      [{ kind: 'tool', id: 'missing' }],
      [{ kind: 'other', id: 'longsword' }],
      [{ id: 'longsword' }],
      [{ kind: 'weapon', id: 5 }],
    ]) {
      expect(
        validateMusterRoster(rosterWith({ held } as unknown as Partial<MusterSoldierData>))[0],
      ).toMatch(/invalid held equipment/);
    }
    for (const stowed of [
      'nope',
      [{ kind: 'weapon', id: 'missing' }],
      [{ kind: 'tool', id: 'missing' }],
      [{ kind: 'other', id: 'x' }],
    ]) {
      expect(
        validateMusterRoster(rosterWith({ stowed } as unknown as Partial<MusterSoldierData>))[0],
      ).toMatch(/invalid stowed equipment/);
    }
    for (const armor of ['nope', ['missing'], [5]]) {
      expect(
        validateMusterRoster(rosterWith({ armor } as unknown as Partial<MusterSoldierData>))[0],
      ).toMatch(/invalid armour/);
    }
    for (const arrows of ['5', -1, 1.5]) {
      expect(
        validateMusterRoster(rosterWith({ arrows } as unknown as Partial<MusterSoldierData>))[0],
      ).toMatch(/invalid arrow count/);
    }
    for (const bullets of ['5', -1, 1.5]) {
      expect(
        validateMusterRoster(rosterWith({ bullets } as unknown as Partial<MusterSoldierData>))[0],
      ).toMatch(/invalid bullet count/);
    }
  });

  it('validates tool hands, duplicate armour, bundles and shop limits', () => {
    // Tools cost coins, use hand slots, and are counted separately from weapons.
    const legalToolRoster: MusterRosterData = {
      soldiers: [
        soldier(
          {
            held: [{ kind: 'tool', id: 'shield' }],
            stowed: [{ kind: 'weapon', id: 'longsword' }],
            arrows: 10,
            bullets: 10,
          },
          0,
        ),
        soldier({}, 1),
        soldier({}, 2),
        soldier({}, 3),
      ],
    };
    expect(validateMusterRoster(legalToolRoster)).toEqual([]);

    // Two-handed weapon plus a held item exceeds two hands.
    const tooManyHands = rosterWith({
      held: [
        { kind: 'weapon', id: 'warhammer' },
        { kind: 'weapon', id: 'dagger' },
      ],
    });
    expect(validateMusterRoster(tooManyHands).join(' ')).toMatch(/cannot hold that many hands/);

    // Duplicate armour on one soldier and stock limits across the roster.
    const duplicateArmor = rosterWith({
      held: [{ kind: 'tool', id: 'shield' }],
      stowed: [{ kind: 'tool', id: 'shield' }],
      armor: ['gambeson', 'gambeson'],
    });
    const duplicateErrors = validateMusterRoster(duplicateArmor).join(' ');
    expect(duplicateErrors).toMatch(/wears two layers of the same armour type/);
    expect(duplicateErrors).toMatch(/Too many Shield/);

    const tooManyBolas = rosterWith({
      stowed: [
        { kind: 'tool', id: 'bolas' },
        { kind: 'tool', id: 'bolas' },
      ],
    });
    expect(validateMusterRoster(tooManyBolas).join(' ')).toMatch(/Too many Bolas/);

    const tooMuchArmor = rosterWith({ armor: ['gambeson'] }, [
      { armor: ['gambeson'] },
      { armor: ['gambeson'] },
      {},
    ]);
    expect(validateMusterRoster(tooMuchArmor).join(' ')).toMatch(/Too many Gambeson/);

    const tooManyArrows = rosterWith({ arrows: 10 }, [
      { arrows: 10 },
      { arrows: 10 },
      {},
    ]);
    expect(validateMusterRoster(tooManyArrows).join(' ')).toMatch(/Too many arrows/);

    const tooManyBullets = rosterWith({ bullets: 10 }, [
      { bullets: 10 },
      {},
      {},
    ]);
    expect(validateMusterRoster(tooManyBullets).join(' ')).toMatch(/Too many bullets/);

    const tooHeavy = rosterWith({
      held: [{ kind: 'weapon', id: 'longsword' }],
      armor: ['fullPlate', 'chainmail'],
    });
    expect(validateMusterRoster(tooHeavy).join(' ')).toMatch(
      new RegExp(`budget is ${MUSTER_BUDGET}`),
    );

    const tooManyCarried = rosterWith({
      stowed: [
        { kind: 'weapon', id: 'dagger' },
        { kind: 'weapon', id: 'dagger' },
        { kind: 'weapon', id: 'dagger' },
        { kind: 'weapon', id: 'dagger' },
      ],
    });
    expect(validateMusterRoster(tooManyCarried).join(' ')).toMatch(/carries more than 3/);

    // Partial bundles are rejected even when under stock limits.
    expect(validateMusterRoster(rosterWith({ arrows: 5, bullets: 5 })).join(' ')).toMatch(
      /partial arrow bundle/,
    );
    expect(validateMusterRoster(rosterWith({ arrows: 5, bullets: 5 })).join(' ')).toMatch(
      /partial bullet bundle/,
    );
    expect(SHOP_STOCK.eachWeapon).toBeGreaterThan(0);
  });

  it('falls back for out-of-range default names and maps ammunition into setups', () => {
    expect(defaultSoldierName(0, 99)).toBe('Soldier 100');
    expect(defaultSoldierName(1, 0)).toBe('Gilgamesh');
    expect(musterSoldierName('  ', 99, 1)).toBe('Soldier 100');
    expect(musterSoldierName('  Abcdefghijklmnopqrstuvwxyz  ', 0)).toHaveLength(18);

    const setup = musterRosterToSetup(
      {
        soldiers: [
          soldier(
            {
              name: 'Archer',
              held: [{ kind: 'weapon', id: 'longbow' }],
              stowed: [{ kind: 'weapon', id: 'dagger' }],
              armor: ['gambeson'],
              arrows: 10,
              bullets: 0,
            },
            0,
          ),
          soldier({}, 1),
          soldier({}, 2),
          soldier({}, 3),
        ],
      },
      0,
    );
    expect(setup.soldiers[0]?.ammo).toEqual({ arrow: 10, bullet: 0 });
    expect(setup.soldiers[1]?.ammo).toBeUndefined();
  });

  it('validates muster stances and carries them into the setup', () => {
    const stance = {
      mode: 'defensive' as const,
      reactions: [
        {
          weapon: { kind: 'weapon' as const, id: 'longsword' as const },
          mode: 'melee' as const,
          damageType: 'slashing' as const,
        },
      ],
      defenses: [
        { kind: 'parry' as const, item: { kind: 'weapon' as const, id: 'longsword' as const } },
        { kind: 'dodge' as const },
      ],
    };
    const roster: MusterRosterData = {
      soldiers: [
        soldier({ held: [{ kind: 'weapon', id: 'longsword' }], stance }, 0),
        soldier({}, 1),
        soldier({}, 2),
        soldier({}, 3),
      ],
    };
    expect(validateMusterRoster(roster)).toEqual([]);
    const setup = musterRosterToSetup(roster, 0);
    expect(setup.soldiers[0]?.stance).toEqual(stance);
    expect(setup.soldiers[1]?.stance).toBeUndefined();

    const invalidMode = rosterWith({
      stance: { mode: 'nope', reactions: [], defenses: [] },
    } as unknown as Partial<MusterSoldierData>);
    expect(validateMusterRoster(invalidMode).join(' ')).toMatch(/invalid stance/);

    const missingWeapon = rosterWith({
      stance: {
        mode: 'defensive',
        reactions: [],
        defenses: [
          { kind: 'parry', item: { kind: 'weapon', id: 'longsword' } },
        ],
      },
    } as unknown as Partial<MusterSoldierData>);
    expect(validateMusterRoster(missingWeapon).join(' ')).toMatch(
      /invalid stance: defense item is not carried/,
    );

    const illegalReaction = rosterWith({
      held: [{ kind: 'tool', id: 'shield' }],
      stance: {
        mode: 'aggressive',
        reactions: [
          {
            weapon: { kind: 'tool', id: 'shield' },
            mode: 'melee',
            damageType: 'slashing',
          },
        ],
        defenses: [],
      },
    } as unknown as Partial<MusterSoldierData>);
    expect(validateMusterRoster(illegalReaction).join(' ')).toMatch(
      /invalid stance: reaction weapon must be a weapon/,
    );
  });
});
