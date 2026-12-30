import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  SOUTH_WEST,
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
  type GameState,
  type PlayerSetup,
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
 * been played. Two armies that can no longer hurt each other are a legitimate
 * draw-by-stalemate: the rules have no move limit, so the game simply never
 * finishes. Unarmed soldiers now have a Fist attack (D58), which resolves most
 * equipment-based stalemates.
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

  it('never asks the AI for a runtime defense or reaction prompt', () => {
    const kinds = new Set<string>();
    for (const seed of [2, 3, 5, 11, 13, 17, 19, 23, 29, 31, 37, 41]) {
      const { promptKinds } = playGame(
        [army([KNIGHT, ARCHER, SPEARMAN, DUELIST], 0), army([BERSERKER, SPEARMAN, DUELIST, ARCHER], 1)],
        seed,
        40,
      );
      for (const kind of promptKinds) kinds.add(kind);
    }
    expect(kinds.has('defense')).toBe(false);
    expect(kinds.has('reaction')).toBe(false);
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
  it('keeps a valuable one-handed weapon by sacrificing an empty arm', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p2-s1');
    soldier.held = [makeWeapon('ls', 'longsword')];
    const decision = answerPrompt(state, {
      kind: 'severedArm',
      chooser: 1,
      soldierId: soldier.id,
      options: [
        { id: 'a', label: 'Drop longsword', side: 'right', dropUid: 'ls' },
        { id: 'b', label: 'Lose an empty arm', side: 'left', dropUid: null },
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
        { id: 'a', label: 'Drop longsword', side: 'right', dropUid: 'ls' },
        { id: 'b', label: 'Drop dagger', side: 'left', dropUid: 'dg' },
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
          blockerVariants: [['p2-s1', 'p2-s2', 'p2-s3']],
        },
        {
          id: 'clean',
          label: 'clean shot',
          weaponUid: 'bow',
          profile: profilesForMode(archer.held[0]!, 'ranged')[0]!,
          targets: ['p2-s1'],
          blockerVariants: [[]],
        },
      ],
    };
    expect(answerPrompt(state, prompt)).toEqual({ kind: 'attack', optionId: 'clean' });
  });

  it('uses simple runtime prompts sensibly', () => {
    const state = standoff();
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

  it('never assigns the same Move destination tile to two soldiers (D63)', () => {
    const state = standoff();
    for (const player of [0, 1] as const) {
      const plan = planOrders(state, player);
      const destinations = Object.values(plan).flatMap((entry) =>
        entry.orders.flatMap((order) => (order.kind === 'move' ? [order.tile] : [])),
      );
      expect(new Set(destinations).size).toBe(destinations.length);
      expect(() => setOrders(state, player, plan)).not.toThrow();
    }
  });

  it('attacks twice when an enemy is already in reach', () => {
    const state = standoff();
    const plan = planOrders(state, 0);
    // p1-s1 stands on 11 with a longbow and 5 arrows; p2-s1 at 14 is 3 tiles
    // away and in its southern vision, so both orders are shots.
    expect(plan['p1-s1']!.orders).toEqual([{ kind: 'attack' }, { kind: 'attack' }]);
  });

  it('closes in, commits a facing toward the enemy, and then attacks', () => {
    const state = standoff();
    const plan = planOrders(state, 0);
    // p1-s2 on 5 with a longsword has nobody in reach; it steps onto 8, which
    // is adjacent to p2-s3 on 9, commits a south-west facing that keeps all
    // nearby enemies in view, and uses its second order to attack (D53).
    expect(plan['p1-s2']!.orders).toEqual([
      { kind: 'move', tile: 8, path: [6, 7, 8], facing: SOUTH_WEST },
      { kind: 'attack' },
    ]);
  });

  it('turns on the spot before attacking an enemy it cannot currently see', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p1-s2');
    // Stand next to the enemy on 9 but face away; a zero-step Move commits a
    // new facing and spends the order (D9, D53).
    soldier.tile = 8;
    soldier.facing = NORTH;
    const plan = planOrders(state, 0);
    expect(plan['p1-s2']!.orders).toEqual([
      { kind: 'move', tile: 8, path: [], facing: SOUTH_WEST },
      { kind: 'attack' },
    ]);
  });

  it('plans a bolas Grapple with both hands full when an enemy is in range', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p1-s1');
    soldier.held = [makeWeapon('sw', 'longsword'), makeTool('bo', 'bolas')];
    const plan = planOrders(state, 0);
    expect(plan[soldier.id]!.orders).toEqual([{ kind: 'grapple' }, { kind: 'attack' }]);
  });

  it('plans a defensive stance with ranked preferences for a soldier under threat', () => {
    const state = standoff();
    const target = soldierById(state, 'p1-s2'); // longsword + shield
    target.held = [makeWeapon('sw', 'longsword'), makeTool('sh', 'shield')];
    target.tile = 13;
    target.facing = NORTH;
    const enemy = soldierById(state, 'p2-s1'); // longsword on 14, can see 13
    enemy.facing = NORTH;
    const plan = planOrders(state, 0);
    const stance = plan['p1-s2']!.stance!;
    expect(stance.mode).toBe('defensive');
    // Shield parry always works and is durable; Dodge is the fallback, and the
    // only longsword is never risked on a parry.
    expect(stance.defenses).toEqual([
      { kind: 'parry', itemUid: 'sh' },
      { kind: 'dodge' },
    ]);
  });

  it('plans an aggressive stance for a soldier near an enemy that cannot strike back yet', () => {
    const state = standoff();
    const soldier = soldierById(state, 'p1-s2'); // longsword
    soldier.tile = 12;
    soldier.facing = SOUTH;
    const enemy = soldierById(state, 'p2-s1');
    enemy.tile = 14;
    enemy.facing = NORTH; // faces away and is two tiles off
    const plan = planOrders(state, 0);
    const stance = plan['p1-s2']!.stance!;
    expect(stance.mode).toBe('aggressive');
    expect(stance.reactions).toEqual([
      { weaponUid: 'p1-s2-h1', mode: 'melee', damageType: 'slashing' },
      { weaponUid: 'p1-s2-h1', mode: 'melee', damageType: 'piercing' },
    ]);
  });
});
