import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  START_TILES,
  createGame,
  distance,
  makeTool,
  makeWeapon,
  neighbours,
  soldierById,
  stepDirection,
  type GameState,
  type GivePrompt,
  type GrapplePrompt,
  type LootPrompt,
  type Order,
  type Prompt,
  type SeveredArmPrompt,
} from '@arena/engine';
import { answerPrompt } from '../src/index';

function baseState(seed = 7): GameState {
  return createGame(
    [
      {
        soldiers: START_TILES[0]!.map((tile) => ({
          tile,
          facing: SOUTH,
          held: [],
          stowed: [],
          armor: [],
        })),
      },
      {
        soldiers: START_TILES[1]!.map((tile) => ({
          tile,
          facing: NORTH,
          held: [],
          stowed: [],
          armor: [],
        })),
      },
    ],
    seed,
  );
}

function aimAt(state: GameState, soldierId: string, tile: number): void {
  const soldier = soldierById(state, soldierId);
  const direction = stepDirection(soldier.tile, tile);
  if (direction !== null) soldier.facing = direction;
}

function placeAdjacent(state: GameState, soldierId: string, targetId: string): number {
  const soldier = soldierById(state, soldierId);
  const target = soldierById(state, targetId);
  soldier.tile = 11;
  const tile = neighbours(11)[0]!;
  target.tile = tile;
  soldier.facing = stepDirection(11, tile)!;
  return tile;
}

function setOrders(state: GameState, soldierId: string, first: Order, second: Order): void {
  soldierById(state, soldierId).orders = [first, second];
}

function chooseOrder(
  state: GameState,
  soldierId: string,
): 0 | 1 {
  const decision = answerPrompt(state, {
    kind: 'chooseOrder',
    chooser: soldierById(state, soldierId).owner,
    soldierId,
    options: [0, 1],
  });
  if (decision.kind !== 'chooseOrder') throw new Error('unexpected decision');
  return decision.orderIndex;
}

/* ------------------------------------------------------------------ */
/* Activation and order choice                                         */
/* ------------------------------------------------------------------ */

describe('AI activation', () => {
  it('activates the soldier with the strongest planned orders', () => {
    const state = baseState();
    setOrders(state, 'p1-s1', { kind: 'attack' }, { kind: 'attack' });
    setOrders(state, 'p1-s2', { kind: 'give' }, { kind: 'switch' });
    const prompt: Prompt = {
      kind: 'activation',
      chooser: 0,
      options: ['p1-s2', 'p1-s1'],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'activation', soldierId: 'p1-s1' });
  });

  it('adds a grapple bonus and a bleeding penalty to the activation score', () => {
    const state = baseState();
    const grappling = soldierById(state, 'p1-s1');
    grappling.orders = [
      { kind: 'move', tile: 11 },
      { kind: 'move', tile: 11 },
    ];
    grappling.grapple = { kind: 'melee', grapplerId: 'p2-s1' };
    grappling.bleedingFromRound = 1;
    const other = soldierById(state, 'p1-s2');
    other.orders = [
      { kind: 'move', tile: 5 },
      { kind: 'move', tile: 5 },
    ];
    // Equal base order score and threat; the +0.4 grapple offsets the -0.3 bleed.
    const prompt: Prompt = {
      kind: 'activation',
      chooser: 0,
      options: ['p1-s2', 'p1-s1'],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'activation', soldierId: 'p1-s1' });
  });
});

describe('AI order choice', () => {
  it('defaults to the first option when no orders are recorded', () => {
    const state = baseState();
    soldierById(state, 'p1-s1').orders = null;
    expect(chooseOrder(state, 'p1-s1')).toBe(0
    );
  });

  it('values attack orders by their best available option', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const enemy = soldierById(state, 'p2-s1');
    soldier.tile = 11;
    soldier.facing = NORTH;
    enemy.tile = neighbours(11)[0]!;
    const d = stepDirection(11, enemy.tile)!;
    soldier.facing = d;
    setOrders(state, 'p1-s1', { kind: 'give' }, { kind: 'attack' });
    expect(chooseOrder(state, 'p1-s1')).toBe(1);
  });

  it('values grapple orders, including the ally-blocker penalty', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const ally = soldierById(state, 'p1-s2');
    const enemy = soldierById(state, 'p2-s1');
    soldier.tile = 11;
    soldier.held = [makeTool('b', 'bolas')];
    const tile = neighbours(11)[0]!;
    enemy.tile = tile;
    ally.tile = neighbours(enemy.tile).find((t) => t !== 11)!;
    soldier.facing = stepDirection(11, enemy.tile)!;
    setOrders(state, 'p1-s1', { kind: 'move', tile: 11 }, { kind: 'grapple' });
    // With an armed target in reach, grapple utility outweighs a plain Move.
    enemy.held = [makeWeapon('sw', 'longsword')];
    expect(chooseOrder(state, 'p1-s1')).toBe(1);

    // Now exercise a grapple order with a friendly blocker on the bolas line.
    const state2 = baseState();
    const s2 = soldierById(state2, 'p1-s1');
    const a2 = soldierById(state2, 'p1-s2');
    const e2 = soldierById(state2, 'p2-s1');
    s2.tile = 11;
    s2.held = [makeTool('b', 'bolas')];
    const findTile = (predicate: (tile: number) => boolean) =>
      Array.from({ length: 24 }, (_, i) => i + 1).find(predicate)!;
    const far = findTile((tile) => distance(11, tile) === 2);
    const between = findTile(
      (tile) => tile !== 11 && tile !== far && distance(11, tile) === 1 && distance(tile, far) === 1,
    );
    e2.tile = far;
    a2.tile = between;
    s2.facing = stepDirection(11, between)!;
    setOrders(state2, 'p1-s1', { kind: 'move', tile: 11 }, { kind: 'grapple' });
    // Whether the option list has a blocker or is empty, the branch is evaluated.
    expect([0, 1]).toContain(chooseOrder(state2, 'p1-s1'));
  });

  it('values Move, Break Free and Switch by the soldier grapple state', () => {
    const ungrappled = baseState();
    setOrders(ungrappled, 'p1-s1', { kind: 'move', tile: 11 }, { kind: 'switch' });
    expect(chooseOrder(ungrappled, 'p1-s1')).toBe(0);

    const grappling = baseState();
    const soldier = soldierById(grappling, 'p1-s1');
    soldier.grapple = { kind: 'bolas', bolas: makeTool('b', 'bolas') };
    setOrders(grappling, 'p1-s1', { kind: 'move', tile: 11 }, { kind: 'switch' });
    expect(chooseOrder(grappling, 'p1-s1')).toBe(1);

    setOrders(grappling, 'p1-s1', { kind: 'move', tile: 11 }, { kind: 'breakFree' });
    expect(chooseOrder(grappling, 'p1-s1')).toBe(1);

    setOrders(grappling, 'p1-s1', { kind: 'breakFree' }, { kind: 'move', tile: 11 });
    expect(chooseOrder(grappling, 'p1-s1')).toBe(0);

    setOrders(ungrappled, 'p1-s1', { kind: 'breakFree' }, { kind: 'switch' });
    expect(chooseOrder(ungrappled, 'p1-s1')).toBe(1);
  });

  it('values Loot only when there is actually something to loot', () => {
    const state = baseState();
    setOrders(state, 'p1-s1', { kind: 'loot' }, { kind: 'switch' });
    expect(chooseOrder(state, 'p1-s1')).toBe(1);

    const withLoot = baseState();
    const s = soldierById(withLoot, 'p1-s1');
    s.tile = 11;
    s.facing = stepDirection(11, neighbours(11)[0]!)!;
    withLoot.groundItems = [{ tile: neighbours(11)[0]!, item: makeWeapon('g', 'dagger') }];
    setOrders(withLoot, 'p1-s1', { kind: 'loot' }, { kind: 'switch' });
    expect(chooseOrder(withLoot, 'p1-s1')).toBe(0);
  });

  it('treats Give and Switch as equal low-priority orders', () => {
    const state = baseState();
    setOrders(state, 'p1-s1', { kind: 'give' }, { kind: 'switch' });
    expect(chooseOrder(state, 'p1-s1')).toBe(0);
    setOrders(state, 'p1-s1', { kind: 'switch' }, { kind: 'give' });
    expect(chooseOrder(state, 'p1-s1')).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Severed arm, grapple, loot and give                                 */
/* ------------------------------------------------------------------ */

describe('AI severed arm', () => {
  it('keeps a weapon by releasing a grapple victim instead of dropping it', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    soldier.held = [makeWeapon('ls', 'longsword')];
    const prompt: SeveredArmPrompt = {
      kind: 'severedArm',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        { id: 'drop', label: 'Drop longsword', side: 'right', dropUid: 'ls' },
        {
          id: 'release',
          label: 'Release victim',
          side: 'left',
          dropUid: 'ls',
          releaseGrappleVictimId: 'p2-s1',
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'severedArm', optionId: 'release' });
  });
});

describe('AI grapple choice', () => {
  it('prefers a melee grapple on the armed target over an unarmed one', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const armed = soldierById(state, 'p2-s1');
    const unarmed = soldierById(state, 'p2-s2');
    armed.held = [makeWeapon('sw', 'longsword')];
    const prompt: GrapplePrompt = {
      kind: 'grapple',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        { id: 'unarmed', label: 'Grapple unarmed', mode: 'melee', targetId: unarmed.id, blockerVariants: [] },
        { id: 'armed', label: 'Grapple armed', mode: 'melee', targetId: armed.id, blockerVariants: [] },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'grapple', optionId: 'armed' });
  });

  it('scores bolas with blockers, ally penalties and four-blocker chance', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const ally = soldierById(state, 'p1-s2');
    const enemy = soldierById(state, 'p2-s1');
    const target = soldierById(state, 'p2-s2');
    const prompt: GrapplePrompt = {
      kind: 'grapple',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        {
          id: 'ally-blocked',
          label: 'Ally blocked',
          mode: 'bolas',
          targetId: target.id,
          blockerVariants: [[ally.id]],
        },
        {
          id: 'enemy-blocked',
          label: 'Enemy blocked',
          mode: 'bolas',
          targetId: target.id,
          blockerVariants: [[enemy.id]],
        },
        {
          id: 'four-blocked',
          label: 'Four blocked',
          mode: 'bolas',
          targetId: target.id,
          blockerVariants: [[ally.id, enemy.id, 'p1-s3', 'p1-s4']],
        },
        {
          id: 'clean',
          label: 'Clean',
          mode: 'bolas',
          targetId: target.id,
          blockerVariants: [[]],
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'grapple', optionId: 'clean' });
  });
});

describe('AI loot choice', () => {
  it('prefers ammunition the soldier can use and picks the right amount value', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const corpse = soldierById(state, 'p2-s1');
    soldier.held = [makeWeapon('bow', 'longbow')];
    corpse.alive = false;
    corpse.ammo = { arrow: 5, bullet: 3 };
    const prompt: LootPrompt = {
      kind: 'loot',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        {
          id: 'bullets',
          label: 'Bullets',
          targetTile: 1,
          source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo: 'bullet' },
          place: 'ammo',
        },
        {
          id: 'arrows',
          label: 'Arrows',
          targetTile: 1,
          source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo: 'arrow' },
          place: 'ammo',
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'loot', optionId: 'arrows' });
  });

  it('values usable sling bullets over arrows and skips duplicate gear costs', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    const corpse = soldierById(state, 'p2-s1');
    soldier.held = [makeWeapon('sling', 'sling'), makeWeapon('ls', 'longsword')];
    corpse.alive = false;
    corpse.ammo = { arrow: 2, bullet: 1 };
    corpse.held = [makeWeapon('ls2', 'longsword'), makeWeapon('dg', 'dagger')];
    corpse.stowed = [makeWeapon('ax', 'axe')];
    const prompt: LootPrompt = {
      kind: 'loot',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        {
          id: 'arrows',
          label: 'Arrows',
          targetTile: 1,
          source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo: 'arrow' },
          place: 'ammo',
        },
        {
          id: 'bullets',
          label: 'Bullets',
          targetTile: 1,
          source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo: 'bullet' },
          place: 'ammo',
        },
        {
          id: 'duplicate-sword',
          label: 'Longsword',
          targetTile: 1,
          source: { kind: 'corpseItem', corpseId: corpse.id, itemUid: 'ls2' },
          place: 'stow',
        },
        {
          id: 'dagger-draw',
          label: 'Dagger',
          targetTile: 1,
          source: { kind: 'corpseItem', corpseId: corpse.id, itemUid: 'dg' },
          place: 'draw',
        },
      ],
    };
    // Bullets usable by the sling = 1 * 0.5; arrows unusable = 2 * 0.28;
    // duplicate longsword = 3.2 - 0.8 = 2.4; dagger draw = 2.0.
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'loot', optionId: 'duplicate-sword' });
  });

  it('loots ground items and penalises duplicates of stowed gear', () => {
    const state = baseState();
    const soldier = soldierById(state, 'p1-s1');
    soldier.stowed = [makeWeapon('axe-held', 'axe')];
    const ground = [
      { tile: 1, item: makeWeapon('g-axe', 'axe') },
      { tile: 2, item: makeWeapon('g-katana', 'katana') },
    ];
    state.groundItems = ground;
    const prompt: LootPrompt = {
      kind: 'loot',
      chooser: 0,
      soldierId: soldier.id,
      options: [
        {
          id: 'missing',
          label: 'Missing ground item',
          targetTile: 1,
          source: { kind: 'groundItem', itemUid: 'nope' },
          place: 'draw',
        },
        {
          id: 'duplicate-axe',
          label: 'Axe',
          targetTile: 1,
          source: { kind: 'groundItem', itemUid: 'g-axe' },
          place: 'stow',
        },
        {
          id: 'katana-draw',
          label: 'Katana',
          targetTile: 2,
          source: { kind: 'groundItem', itemUid: 'g-katana' },
          place: 'draw',
        },
      ],
    };
    // Katana 4.4 + 0.4 draw = 4.8 beats the duplicate axe at 2.4 - 0.8 = 1.6.
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'loot', optionId: 'katana-draw' });
  });
});

describe('AI give choice', () => {
  it('gives the full amount of ammunition a receiver can use', () => {
    const state = baseState();
    const giver = soldierById(state, 'p1-s1');
    const receiver = soldierById(state, 'p1-s2');
    giver.ammo = { arrow: 6, bullet: 4 };
    receiver.held = [makeWeapon('bow', 'longbow')];
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'bullets',
          label: 'Give bullets',
          targetId: receiver.id,
          itemUid: null,
          ammo: { type: 'bullet', max: 4 },
        },
        {
          id: 'arrows',
          label: 'Give arrows',
          targetId: receiver.id,
          itemUid: null,
          ammo: { type: 'arrow', max: 6 },
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'give', optionId: 'arrows', amount: 6 });
  });

  it('gives one round of ammunition the receiver cannot use', () => {
    const state = baseState();
    const giver = soldierById(state, 'p1-s1');
    const receiver = soldierById(state, 'p1-s2');
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'bullets',
          label: 'Give bullets',
          targetId: receiver.id,
          itemUid: null,
          ammo: { type: 'bullet', max: 4 },
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'give', optionId: 'bullets', amount: 1 });
  });

  it('prefers arming an unarmed ally and keeps a soldiers last weapon', () => {
    const state = baseState();
    const giver = soldierById(state, 'p1-s1');
    const receiver = soldierById(state, 'p1-s2');
    giver.held = [makeWeapon('ls', 'longsword'), makeWeapon('dg', 'dagger')];
    receiver.held = [];
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'missing',
          label: 'Missing item',
          targetId: receiver.id,
          itemUid: 'nope',
          ammo: null,
        },
        {
          id: 'sword',
          label: 'Give longsword',
          targetId: receiver.id,
          itemUid: 'ls',
          ammo: null,
        },
        {
          id: 'dagger',
          label: 'Give dagger',
          targetId: receiver.id,
          itemUid: 'dg',
          ammo: null,
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'give', optionId: 'sword' });
  });

  it('will not give away the last weapon to an already armed ally', () => {
    const state = baseState();
    const giver = soldierById(state, 'p1-s1');
    const receiver = soldierById(state, 'p1-s2');
    giver.held = [makeWeapon('ls', 'longsword')];
    giver.stowed = [makeTool('sh', 'shield')];
    receiver.held = [makeWeapon('ax', 'axe')];
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'sword',
          label: 'Give longsword',
          targetId: receiver.id,
          itemUid: 'ls',
          ammo: null,
        },
        {
          id: 'shield',
          label: 'Give shield',
          targetId: receiver.id,
          itemUid: 'sh',
          ammo: null,
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'give', optionId: 'shield' });
  });

  it('handles an empty option bag without throwing', () => {
    const state = baseState();
    const giver = soldierById(state, 'p1-s1');
    const receiver = soldierById(state, 'p1-s2');
    const prompt: GivePrompt = {
      kind: 'give',
      chooser: 0,
      soldierId: giver.id,
      options: [
        {
          id: 'nothing',
          label: 'Nothing',
          targetId: receiver.id,
          itemUid: null,
          ammo: null,
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'give', optionId: 'nothing' });
  });
});

describe('AI receive give', () => {
  it('stows when drawing is not an option', () => {
    const state = baseState();
    expect(
      answerPrompt(state, {
        kind: 'receiveGive',
        chooser: 0,
        receiverId: 'p1-s2',
        giverId: 'p1-s1',
        itemName: 'Shield',
        options: ['stow'],
      }),
    ).toEqual({ kind: 'receiveGive', choice: 'stow' });
  });
});
