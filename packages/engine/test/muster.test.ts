import { describe, expect, it } from 'vitest';
import {
  MUSTER_BUDGET,
  START_TILES,
  musterRosterToSetup,
  validateMusterRoster,
  type MusterRosterData,
  type PlayerId,
} from '../src';

function roster(
  overrides: Partial<MusterRosterData['soldiers'][number]> = {},
  player: PlayerId = 0,
): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => ({
      name: `Soldier ${index + 1}`,
      tile: START_TILES[player]![index]!,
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
    const draft = roster({}, 1);
    expect(validateMusterRoster(draft, 1)).toEqual([]);
    const setup = musterRosterToSetup(draft, 1);
    expect(setup.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
    expect(setup.soldiers[0]!.name).toBe('Soldier 1');
    expect(setup.soldiers[0]!.held).toEqual([{ kind: 'weapon', id: 'longsword' }]);

    // Player 1's zone is valid only for Player 1; the revealed tile order is
    // whatever the player placed, not the old fixed card-to-tile order.
    expect(validateMusterRoster(draft, 0).join(' ')).toMatch(/starting tiles/);
    const swapped = roster({}, 0);
    const reordered: MusterRosterData = {
      soldiers: swapped.soldiers.map((soldier, index) => ({
        ...soldier,
        tile: START_TILES[0]![3 - index]!,
      })),
    };
    expect(validateMusterRoster(reordered, 0)).toEqual([]);
    expect(musterRosterToSetup(reordered, 0).soldiers.map((soldier) => soldier.tile)).toEqual(
      [...START_TILES[0]!].reverse(),
    );
  });

  it('requires every soldier on a distinct starting tile in the right zone', () => {
    const base = roster();
    expect(validateMusterRoster({ soldiers: [] })).toContain('A roster must contain exactly four soldiers.');

    const missingTile = {
      soldiers: base.soldiers.map((soldier, index) => {
        if (index !== 0) return soldier;
        const { tile: _tile, ...rest } = soldier;
        return rest;
      }),
    };
    expect(validateMusterRoster(missingTile).join(' ')).toMatch(/must deploy on one of Player 1's starting tiles/);

    const wrongZone = {
      soldiers: base.soldiers.map((soldier, index) => ({
        ...soldier,
        tile: index === 0 ? START_TILES[1]![0]! : soldier.tile,
      })),
    };
    expect(validateMusterRoster(wrongZone, 0).join(' ')).toMatch(/starting tiles/);

    const duplicate = {
      soldiers: base.soldiers.map((soldier, index) => ({
        ...soldier,
        tile: index === 1 ? base.soldiers[0]!.tile : soldier.tile,
      })),
    };
    expect(validateMusterRoster(duplicate, 0).join(' ')).toMatch(/shares starting tile/);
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
