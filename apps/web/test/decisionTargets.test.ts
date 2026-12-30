import { describe, expect, it } from 'vitest';
import { createGame, type GivePrompt, type GrapplePrompt, type LootPrompt } from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import { giveTargetsFor } from '../src/match/giveTargets';
import { grappleTargetsFor } from '../src/match/grappleTargets';
import { lootTargetsFor } from '../src/match/lootTargets';

function state() {
  return createGame(makeSetups('men-at-arms', 'archers'), 11);
}

describe('decision target grouping', () => {
  it('groups grapple options by target soldier and tile', () => {
    const game = state();
    const [attacker, enemyA, enemyB] = game.soldiers;
    const prompt: GrapplePrompt = {
      kind: 'grapple',
      chooser: 0,
      soldierId: attacker!.id,
      options: [
        {
          id: 'g1',
          label: 'Melee grapple',
          mode: 'melee',
          targetId: enemyA!.id,
          blockerVariants: [],
        },
        {
          id: 'g2',
          label: 'Throw bolas',
          mode: 'bolas',
          targetId: enemyA!.id,
          blockerVariants: [],
          itemUid: 'b',
        },
        {
          id: 'g3',
          label: 'Melee grapple B',
          mode: 'melee',
          targetId: enemyB!.id,
          blockerVariants: [],
        },
      ],
    };
    const targets = grappleTargetsFor(game, prompt);
    expect(targets.map((target) => target.soldierId)).toEqual([enemyA!.id, enemyB!.id]);
    expect(targets[0]?.tile).toBe(enemyA!.tile);
    expect(targets[0]?.options).toHaveLength(2);
    expect(targets[1]?.options).toHaveLength(1);
  });

  it('groups loot options by target tile', () => {
    const prompt: LootPrompt = {
      kind: 'loot',
      chooser: 0,
      soldierId: 'soldier',
      options: [
        {
          id: 'l1',
          label: 'Loot Axe (stow)',
          targetTile: 13,
          source: { kind: 'groundItem', itemUid: 'u1' },
          place: 'stow',
        },
        {
          id: 'l2',
          label: 'Loot Axe (draw)',
          targetTile: 13,
          source: { kind: 'groundItem', itemUid: 'u1' },
          place: 'draw',
        },
        {
          id: 'l3',
          label: 'Loot Arrows',
          targetTile: 14,
          source: { kind: 'corpseAmmo', corpseId: 'c1', ammo: 'arrow' },
          place: 'ammo',
        },
      ],
    };
    const targets = lootTargetsFor(prompt);
    expect(targets.map((target) => target.tile)).toEqual([13, 14]);
    expect(targets[0]?.options).toHaveLength(2);
  });

  it('groups give options by allied receiver', () => {
    const game = state();
    const giver = game.soldiers[0]!;
    const allyA = game.soldiers[1]!;
    const allyB = game.soldiers[2]!;
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'v1',
          label: 'Give Axe to A',
          targetId: allyA.id,
          itemUid: 'a',
          ammo: null,
        },
        {
          id: 'v2',
          label: 'Give Arrows to A',
          targetId: allyA.id,
          itemUid: null,
          ammo: { type: 'arrow', max: 3 },
        },
        {
          id: 'v3',
          label: 'Give Axe to B',
          targetId: allyB.id,
          itemUid: 'a',
          ammo: null,
        },
      ],
    };
    const targets = giveTargetsFor(game, prompt);
    expect(targets.map((target) => target.soldierId)).toEqual([allyA.id, allyB.id]);
    expect(targets[0]?.options).toHaveLength(2);
    expect(targets[0]?.tile).toBe(allyA.tile);
  });
});
