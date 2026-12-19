import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  START_TILES,
  createGame,
  decide,
  lockPlan,
  makeTool,
  makeWeapon,
  profilesForMode,
  setOrders,
  soldierById,
  submitPlan,
  type AttackPrompt,
  type AttackRollTask,
  type GameState,
  type PlayerSetup,
  type Prompt,
  type SetupItem,
  type SoldierSetup,
  type WeaponId,
} from '@arena/engine';
import { answerPrompt, planOrders } from '../src/index';

/* ------------------------------------------------------------------ */
/* Setup helpers                                                       */
/* ------------------------------------------------------------------ */

const weapon = (id: WeaponId): SetupItem => ({ kind: 'weapon', id });
const tool = (id: 'shield' | 'bolas'): SetupItem => ({ kind: 'tool', id });

type Kit = Partial<Omit<SoldierSetup, 'tile' | 'facing'>>;

function army(kits: readonly Kit[], player: 0 | 1): PlayerSetup {
  const tiles = START_TILES[player]!;
  const facing = player === 0 ? SOUTH : NORTH;
  return {
    soldiers: tiles.map((tile, i) => ({
      tile,
      facing,
      held: [],
      stowed: [],
      armor: [],
      ...kits[i % kits.length]!,
    })),
  };
}

const KNIGHT: Kit = {
  held: [weapon('longsword'), tool('shield')],
  armor: ['gambeson'],
};
const ARCHER: Kit = {
  held: [weapon('longbow')],
  ammo: { arrow: 10, bullet: 0 },
};
const SPEARMAN: Kit = {
  held: [weapon('spear')],
  armor: ['chainmail'],
};
const DUELIST: Kit = {
  held: [weapon('dagger'), tool('shield')],
};
const BERSERKER: Kit = {
  held: [weapon('axe'), weapon('dagger')],
  armor: ['chainmail'],
};
const HEAVY: Kit = {
  held: [weapon('warhammer')],
  armor: ['fullPlate'],
};
const KATANIST: Kit = {
  held: [weapon('katana')],
};

/* ------------------------------------------------------------------ */
/* Full AI vs AI games                                                 */
/* ------------------------------------------------------------------ */

interface SelfPlayResult {
  state: GameState;
  promptKinds: Set<string>;
  finished: boolean;
}

/**
 * Play both seats with the AI until the game ends or `maxRounds` rounds have
 * been played. Two armies that can no longer hurt each other (for example
 * shield-only survivors) are a legitimate draw-by-stalemate: the rules have no
 * unarmed attack and no move limit, so the game simply never finishes.
 */
function playGame(
  setups: readonly [PlayerSetup, PlayerSetup],
  seed: number,
  maxRounds = 60,
): SelfPlayResult {
  const state = createGame(setups, seed);
  const promptKinds = new Set<string>();
  let guard = 0;
  while (state.phase !== 'finished' && state.round <= maxRounds) {
    guard += 1;
    if (guard > 100000) {
      throw new Error(`AI game did not settle (round ${state.round})`);
    }
    if (state.phase === 'planning') {
      if (!state.locked[0]) submitPlan(state, 0, planOrders(state, 0));
      if (!state.locked[1]) submitPlan(state, 1, planOrders(state, 1));
      continue;
    }
    if (state.pending) {
      promptKinds.add(state.pending.kind);
      decide(state, answerPrompt(state, state.pending));
      continue;
    }
    throw new Error(`Stuck in phase ${state.phase} without a prompt`);
  }
  return { state, promptKinds, finished: state.phase === 'finished' };
}

describe('AI self-play', () => {
  const armies: Array<[string, Kit[], Kit[]]> = [
    ['knights', [KNIGHT], [KNIGHT]],
    ['archers', [ARCHER], [ARCHER]],
    [
      'combined arms',
      [KNIGHT, ARCHER, SPEARMAN, DUELIST],
      [KNIGHT, ARCHER, SPEARMAN, DUELIST],
    ],
    ['duelists', [DUELIST], [DUELIST]],
    ['berserkers vs heavies', [BERSERKER], [HEAVY]],
    ['katana vs longsword', [KATANIST], [KNIGHT]],
  ];

  for (const [name, p1Kits, p2Kits] of armies) {
    for (const seed of [1, 7, 42]) {
      it(`plays ${name} (seed ${seed}) to a clean finish or a bounded stalemate`, () => {
        const { state, finished } = playGame([army(p1Kits, 0), army(p2Kits, 1)], seed);
        if (finished) {
          expect(state.winner).not.toBeNull();
          expect(state.events.some((e) => e.type === 'gameOver')).toBe(true);
        } else {
          // Stalemate: back to planning with nobody able to force an ending.
          expect(state.phase).toBe('planning');
          expect(state.winner).toBeNull();
          expect(state.round).toBeGreaterThan(60);
        }
        expect(state.round).toBeGreaterThanOrEqual(1);
      });
    }
  }

  it('armed matchups reach a decisive result within the round cap', () => {
    const matchups: Array<[Kit[], Kit[]]> = [
      [[KNIGHT], [KNIGHT]],
      [[BERSERKER], [HEAVY]],
      [[KATANIST], [KNIGHT]],
    ];
    for (const [p1Kits, p2Kits] of matchups) {
      for (const seed of [1, 7, 42]) {
        const { state, finished } = playGame([army(p1Kits, 0), army(p2Kits, 1)], seed, 60);
        expect(finished).toBe(true);
        expect(state.winner).not.toBeNull();
      }
    }
  });

  it('is deterministic: the same seed and armies replay identically', () => {
    const setups: [PlayerSetup, PlayerSetup] = [
      army([KNIGHT, ARCHER, SPEARMAN, DUELIST], 0),
      army([BERSERKER, HEAVY, KATANIST, DUELIST], 1),
    ];
    const first = playGame(setups, 99).state;
    const second = playGame(setups, 99).state;
    expect(second.winner).toBe(first.winner);
    expect(second.round).toBe(first.round);
    expect(second.events).toEqual(first.events);
  });

  it('exercises attack, movement, and reaction prompts across many seeds', () => {
    const kinds = new Set<string>();
    for (const seed of [2, 3, 5, 11, 13, 17, 19, 23, 29, 31, 37, 41]) {
      const { promptKinds } = playGame(
        [army([KNIGHT, ARCHER, SPEARMAN, DUELIST], 0), army([BERSERKER, SPEARMAN, DUELIST, ARCHER], 1)],
        seed,
        40,
      );
      for (const kind of promptKinds) kinds.add(kind);
    }
    expect(kinds.has('activation')).toBe(true);
    expect(kinds.has('attack')).toBe(true);
    expect(kinds.has('path')).toBe(true);
    expect(kinds.has('facing')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Focused prompt answers                                              */
/* ------------------------------------------------------------------ */

/** A legal game with p1-s1 on tile 11 (P1 start) and p2-s1 on tile 14 (P2 start). */
function standoff(): GameState {
  return createGame(
    [
      {
        soldiers: [
          { tile: 11, facing: SOUTH, held: [weapon('longbow')], stowed: [], armor: [], ammo: { arrow: 5, bullet: 0 } },
          { tile: 5, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
          { tile: 10, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
          { tile: 16, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
        ],
      },
      {
        soldiers: [
          { tile: 14, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
          { tile: 20, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
          { tile: 9, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
          { tile: 15, facing: NORTH, held: [weapon('longsword')], stowed: [], armor: [] },
        ],
      },
    ],
    1,
  );
}

describe('AI prompt answers', () => {
  it('chooses the facing that brings enemies into view', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p1-s1');
    const decision = answerPrompt(state, {
      kind: 'facing',
      chooser: 0,
      soldierId: 'p1-s1',
      tile: soldier.tile,
      options: [0, 1, 2, 3, 4, 5],
    });
    expect(decision).toEqual({ kind: 'facing', direction: SOUTH });
  });

  it('uses Dodge at encumbrance 0 against a serious incoming blow', () => {
    const state = standoff();
    const attacker = soldierById(state, 'p1-s1');
    const defender = soldierById(state, 'p2-s1');
    defender.held = [makeWeapon('dg', 'dagger')];
    const profile = profilesForMode(makeWeapon('x', 'longsword'), 'melee')[0]!;
    const task: AttackRollTask = {
      kind: 'attackRoll',
      attackerId: attacker.id,
      intendedTargetId: defender.id,
      profile,
      blockers: [],
      isFlurryAttack: false,
      stage: 'defense',
      actualTargetId: defender.id,
      defense: 'none',
      thrownItem: null,
      landingTile: null,
    };
    state.stack.push(task);
    const decision = answerPrompt(state, {
      kind: 'defense',
      chooser: 1,
      defenderId: defender.id,
      attackerId: attacker.id,
      options: [
        { reaction: 'none', label: 'Take the hit' },
        { reaction: 'dodge', label: 'Dodge' },
        { reaction: 'parry', itemUid: 'dg', label: 'Parry with dagger' },
      ],
    });
    // Dodge is free and certain at encumbrance 0; a 1 HP dagger is too fragile
    // to risk parrying with.
    expect(decision).toEqual({ kind: 'defense', reaction: 'dodge' });
  });

  it('keeps a valuable one-handed weapon by sacrificing an empty arm', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p2-s1');
    soldier.held = [makeWeapon('ls', 'longsword')];
    const decision = answerPrompt(state, {
      kind: 'severedArm',
      chooser: 1,
      soldierId: soldier.id,
      options: [
        { id: 'a', label: 'Drop longsword', dropUid: 'ls' },
        { id: 'b', label: 'Lose an empty arm', dropUid: null },
      ],
    });
    expect(decision).toEqual({ kind: 'severedArm', optionId: 'b' });
  });

  it('drops the least valuable item when no empty arm exists', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p2-s1');
    soldier.held = [makeWeapon('ls', 'longsword'), makeWeapon('dg', 'dagger')];
    const decision = answerPrompt(state, {
      kind: 'severedArm',
      chooser: 1,
      soldierId: soldier.id,
      options: [
        { id: 'a', label: 'Drop longsword', dropUid: 'ls' },
        { id: 'b', label: 'Drop dagger', dropUid: 'dg' },
      ],
    });
    expect(decision).toEqual({ kind: 'severedArm', optionId: 'b' });
  });

  it('prefers an open shot at the nearer, frailer target over a blocked one', () => {
    const state = standoff();
    const archer = soldierById(state, 'p1-s1');
    archer.held = [makeWeapon('bow', 'longbow')];
    const prompt: AttackPrompt = {
      kind: 'attack',
      chooser: 0,
      soldierId: archer.id,
      options: [
        {
          id: 'blocked',
          label: 'blocked shot',
          weaponUid: 'bow',
          profile: profilesForMode(archer.held[0]!, 'ranged')[0]!,
          targets: ['p2-s4'],
          blockers: ['p2-s1', 'p2-s2', 'p2-s3'],
        },
        {
          id: 'clean',
          label: 'clean shot',
          weaponUid: 'bow',
          profile: profilesForMode(archer.held[0]!, 'ranged')[0]!,
          targets: ['p2-s1'],
          blockers: [],
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'attack', optionId: 'clean' });
  });

  it('accepts a good Opportunity Attack and declines an improvised bash that would break the bow', () => {
    const state = standoff();
    const reactor = soldierById(state, 'p2-s1');
    reactor.held = [makeWeapon('sw', 'longsword')];
    const slashing = profilesForMode(reactor.held[0]!, 'melee')[0]!;
    const accept = answerPrompt(state, {
      kind: 'reaction',
      chooser: 1,
      moverId: 'p1-s1',
      prevTile: 11,
      nextTile: 12,
      options: [
        {
          id: 'r0',
          label: 'Longsword',
          reactorId: reactor.id,
          option: {
            id: 'o0',
            label: 'Longsword',
            weaponUid: 'sw',
            profile: slashing,
            targets: ['p1-s1'],
            blockers: [],
          },
        },
        { id: 'decline', label: 'Decline', decline: true },
      ],
    });
    expect(accept).toEqual({ kind: 'reaction', optionId: 'r0' });

    const archer = soldierById(state, 'p1-s1');
    archer.held = [{ ...makeWeapon('bow', 'longbow'), hp: 1 }];
    // The engine builds the longbow's melee bash with mode 'improvised'.
    const bash = profilesForMode(archer.held[0]!, 'improvised')[0]!;
    const decline = answerPrompt(state, {
      kind: 'reaction',
      chooser: 0,
      moverId: 'p2-s1',
      prevTile: 14,
      nextTile: 13,
      options: [
        {
          id: 'r0',
          label: 'Improvised bash',
          reactorId: archer.id,
          option: {
            id: 'o0',
            label: 'Improvised bash',
            weaponUid: 'bow',
            profile: bash,
            targets: ['p2-s1'],
            blockers: [],
          },
        },
        { id: 'decline', label: 'Decline', decline: true },
      ],
    });
    expect(decline).toEqual({ kind: 'reaction', optionId: 'decline' });
  });

  it('uses simple runtime prompts sensibly', () => {
    const state = standoff();
    expect(
      answerPrompt(state, { kind: 'beforeOrder', chooser: 0, soldierId: 'p1-s1', orderIndex: 0, order: { kind: 'attack' }, options: ['continue', 'halt'] }),
    ).toEqual({ kind: 'beforeOrder', choice: 'continue' });
    expect(answerPrompt(state, { kind: 'stopBleeding', chooser: 0, soldierId: 'p1-s1' })).toEqual({
      kind: 'stopBleeding',
      use: true,
    });
    expect(
      answerPrompt(state, {
        kind: 'receiveGive',
        chooser: 0,
        receiverId: 'p1-s2',
        giverId: 'p1-s1',
        itemName: 'Dagger',
        options: ['stow', 'draw'],
      }),
    ).toEqual({ kind: 'receiveGive', choice: 'draw' });
  });
});

/* ------------------------------------------------------------------ */
/* Planning                                                            */
/* ------------------------------------------------------------------ */

describe('AI planning', () => {
  it('plans orders for every living soldier and the engine accepts them', () => {
    const state = standoff();
    const plan = planOrders(state, 0);
    expect(Object.keys(plan).sort()).toEqual(['p1-s1', 'p1-s2', 'p1-s3', 'p1-s4']);
    expect(() => setOrders(state, 0, plan)).not.toThrow();
    expect(() => lockPlan(state, 0)).not.toThrow();
  });

  it('attacks twice when an enemy is already in reach', () => {
    const state = standoff();
    const plan = planOrders(state, 0);
    // p1-s1 stands on 11 with a longbow and 5 arrows; p2-s1 at 14 is 3 tiles
    // away and in its southern vision, so both orders are shots.
    expect(plan['p1-s1']).toEqual([{ kind: 'attack' }, { kind: 'attack' }]);
  });

  it('closes in and then attacks when out of reach', () => {
    const state = standoff();
    const plan = planOrders(state, 0);
    // p1-s2 on 5 with a longsword has nobody in reach; it steps onto 8, which
    // is adjacent to p2-s3 on 9, and uses its second order to attack.
    expect(plan['p1-s2']).toEqual([
      { kind: 'move', tile: 8 },
      { kind: 'attack' },
    ]);
  });

  it('turns on the spot before attacking an enemy it cannot currently see', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p1-s2');
    // Stand next to the enemy on 9 but face away; a zero-step Move rotates (D9).
    soldier.tile = 8;
    soldier.facing = NORTH;
    const plan = planOrders(state, 0);
    expect(plan['p1-s2']).toEqual([
      { kind: 'move', tile: 8 },
      { kind: 'attack' },
    ]);
  });
});
