import { describe, expect, it } from 'vitest';
import {
  MUSTER_BUDGET,
  START_TILES,
  musterRosterToSetup,
  validateMusterRoster,
  type MusterRosterData,
} from '../src';

function roster(overrides: Partial<MusterRosterData['soldiers'][number]> = {}): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => ({
      name: `Soldier ${index + 1}`,
      held: [{ kind: 'weapon', id: 'longsword' }],
      stowed: [],
      armor: [],
      arrows: 0,
      bullets: 0,
      ...(index === 0 ? overrides : {}),
    })),
  };
}

describe('shared muster setup rules', () => {
  it('accepts a legal roster and converts it into the seat deployment', () => {
    const draft = roster();
    expect(validateMusterRoster(draft)).toEqual([]);
    const setup = musterRosterToSetup(draft, 1);
    expect(setup.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
    expect(setup.soldiers[0]!.name).toBe('Soldier 1');
    expect(setup.soldiers[0]!.held).toEqual([{ kind: 'weapon', id: 'longsword' }]);
  });

  it('rejects malformed shapes without throwing', () => {
    expect(validateMusterRoster(null)).toEqual(['Roster must contain a soldiers list.']);
    expect(validateMusterRoster({ soldiers: [] })).toContain('A roster must contain exactly four soldiers.');
    expect(validateMusterRoster({ soldiers: [null, null, null, null] })[0]).toMatch(/not a valid soldier/);
    expect(validateMusterRoster(roster({ held: [{ kind: 'weapon', id: 'nope' as 'longsword' }] }))[0]).toMatch(
      /invalid held equipment/,
    );
  });

  it('enforces budget, stock, hands, carried count and whole ammunition bundles', () => {
    const expensive = roster({
      held: [{ kind: 'weapon', id: 'longbow' }],
      armor: ['fullPlate', 'chainmail'],
    });
    expect(validateMusterRoster(expensive).join(' ')).toMatch(new RegExp(`budget is ${MUSTER_BUDGET}`));

    const overloaded = roster({
      held: [
        { kind: 'weapon', id: 'longsword' },
        { kind: 'weapon', id: 'spear' },
      ],
      stowed: [
        { kind: 'weapon', id: 'dagger' },
        { kind: 'weapon', id: 'dagger' },
      ],
    });
    const errors = validateMusterRoster(overloaded).join(' ');
    expect(errors).toMatch(/cannot hold that many hands/);
    expect(errors).toMatch(/carries more than 3/);

    const tooManyDaggers: MusterRosterData = {
      soldiers: roster().soldiers.map((soldier) => ({
        ...soldier,
        held: [
          { kind: 'weapon', id: 'dagger' },
          { kind: 'weapon', id: 'dagger' },
        ],
        stowed: [{ kind: 'weapon', id: 'dagger' }],
      })),
    };
    expect(validateMusterRoster(tooManyDaggers).join(' ')).toMatch(/Too many Dagger/);

    const ammo = roster({ arrows: 5, bullets: 3 });
    expect(validateMusterRoster(ammo).join(' ')).toMatch(/partial arrow bundle/);
    expect(validateMusterRoster(ammo).join(' ')).toMatch(/partial bullet bundle/);
  });

  it('applies name fallbacks in deployment', () => {
    const draft = roster();
    const blankName: MusterRosterData = {
      soldiers: draft.soldiers.map((soldier, index) =>
        index === 0 ? { ...soldier, name: '   ' } : soldier,
      ),
    };
    expect(validateMusterRoster(blankName)).toEqual([]);
    expect(musterRosterToSetup(blankName, 0).soldiers[0]!.name).toBe('Beowulf');
    expect(musterRosterToSetup(blankName, 1).soldiers[0]!.name).toBe('Gilgamesh');
  });
});
