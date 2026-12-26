import {
  createGame,
  makeTool,
  type ArmorStack,
  type GameState,
  type InjuryCard,
  type PlayerSetup,
  type SoldierState,
  type TileId,
} from '@arena/engine';
import { statusSnapshot } from '../soldiers/status';
import type { TokenSoldier } from './model';

/**
 * Review state: four soldiers per side, one per deployment tile, covering
 * every weapon and tool across the two sides and every injury, condition and
 * bookkeeping state the inspector can show. Slots render as soldiers A..D in
 * array order.
 *
 * The base of the state is a real `createGame` result, so armour weights,
 * hand limits, ammunition and item durability follow the engine. A handful of
 * fields are then adjusted directly to stage wounds and conditions for the
 * preview.
 */
const DEMO_SETUPS: readonly [PlayerSetup, PlayerSetup] = [
  {
    soldiers: [
      {
        tile: 11,
        facing: 3,
        held: [
          { kind: 'weapon', id: 'longsword' },
          { kind: 'tool', id: 'shield' },
        ],
        stowed: [{ kind: 'weapon', id: 'dagger' }],
        armor: ['gambeson'],
      },
      {
        tile: 10,
        facing: 2,
        held: [{ kind: 'weapon', id: 'warhammer' }],
        stowed: [],
        armor: ['gambeson', 'fullPlate'],
      },
      {
        tile: 16,
        facing: 4,
        held: [{ kind: 'weapon', id: 'spear' }],
        stowed: [],
        armor: ['chainmail'],
      },
      {
        tile: 5,
        facing: 3,
        held: [{ kind: 'weapon', id: 'axe' }],
        stowed: [],
        armor: [],
      },
    ],
  },
  {
    soldiers: [
      {
        tile: 9,
        facing: 0,
        held: [{ kind: 'weapon', id: 'katana' }],
        stowed: [],
        armor: ['chainmail'],
      },
      {
        tile: 14,
        facing: 5,
        held: [{ kind: 'weapon', id: 'longbow' }],
        stowed: [],
        armor: ['fullPlate'],
        ammo: { arrow: 7, bullet: 0 },
      },
      {
        tile: 15,
        facing: 0,
        held: [{ kind: 'weapon', id: 'dagger' }],
        stowed: [],
        armor: [],
      },
      {
        tile: 20,
        facing: 1,
        held: [
          { kind: 'weapon', id: 'sling' },
          { kind: 'tool', id: 'bolas' },
        ],
        stowed: [],
        armor: ['gambeson'],
        ammo: { arrow: 0, bullet: 6 },
      },
    ],
  },
];

export const DEFAULT_SELECTED_TILE: TileId = 11;

function injury(kind: InjuryCard['kind'], expiresRound?: number): InjuryCard {
  return expiresRound === undefined
    ? { uid: `demo-injury-${kind}`, kind }
    : { uid: `demo-injury-${kind}`, kind, expiresRound };
}

/** Build the review `GameState` used by the board preview and inspector. */
export function createDemoState(): GameState {
  const state = createGame(DEMO_SETUPS, 7);
  const byId = (id: string): SoldierState => {
    const soldier = state.soldiers.find((s) => s.id === id);
    if (!soldier) throw new Error(`Demo roster is missing ${id}`);
    return soldier;
  };

  // P1 A — baseline kit with one damaged item and a planned Switch order.
  const p1a = byId('p1-s1');
  p1a.held = p1a.held.map((item) =>
    item.kind === 'tool' && item.id === 'shield' ? { ...item, hp: 3 } : item,
  );
  const shieldUid = p1a.held.find((item) => item.kind === 'tool' && item.id === 'shield')?.uid;
  const daggerUid = p1a.stowed.find((item) => item.kind === 'weapon' && item.id === 'dagger')?.uid;
  p1a.orders = [
    { kind: 'switch', stow: shieldUid, draw: daggerUid },
    { kind: 'attack' },
  ];

  // P1 B — layered, damaged armour; a Flesh Wound and Concussion (near death).
  const p1b = byId('p1-s2');
  p1b.armor = [
    { id: 'gambeson', damage: 0 },
    { id: 'fullPlate', damage: 1 },
  ] satisfies ArmorStack;
  p1b.injuries = [injury('fleshWound'), injury('concussed')];
  p1b.orders = [{ kind: 'attack' }, { kind: 'attack' }];

  // P1 C — Impaled and a Broken Leg (immobile); reaction already spent.
  const p1c = byId('p1-s3');
  p1c.injuries = [injury('impaled'), injury('brokenLeg')];
  p1c.reactionAvailable = false;
  p1c.actedThisRound = true;
  p1c.orders = [{ kind: 'attack' }, { kind: 'attack' }];

  // P1 D — unarmoured axe fighter currently holding P2 A in a melee grapple.
  const p1d = byId('p1-s4');
  p1d.orders = [{ kind: 'grapple' }, { kind: 'attack' }];

  // P2 A — blinded on the left, chainmail dented, grappling escapes P2 A's
  // control: grappled by P1 D's free hand.
  const p2a = byId('p2-s1');
  p2a.armor = [{ id: 'chainmail', damage: 1 }] satisfies ArmorStack;
  p2a.injuries = [injury('blinded')];
  p2a.blindness = { left: true, right: false };
  p2a.grapple = { kind: 'melee', grapplerId: p1d.id };
  p2a.orders = [{ kind: 'breakFree' }, { kind: 'attack' }];

  // P2 B — archer with heavily damaged Full Plate and an active Dazed card.
  const p2b = byId('p2-s2');
  p2b.armor = [{ id: 'fullPlate', damage: 2 }] satisfies ArmorStack;
  p2b.injuries = [injury('dazed', 1)];
  p2b.orders = [{ kind: 'attack' }, { kind: 'attack' }];

  // P2 C — lost an arm and is snared by bolas; holding only a dagger.
  const p2c = byId('p2-s3');
  p2c.armsLost = 1;
  p2c.lostArm = 'left';
  p2c.injuries = [injury('severedArm')];
  p2c.grapple = { kind: 'bolas', bolas: makeTool('demo-snare-bolas', 'bolas') };
  p2c.orders = [{ kind: 'breakFree' }, { kind: 'attack' }];

  // P2 D — bleeding with a punctured organ; sling and bullets loaded.
  const p2d = byId('p2-s4');
  p2d.injuries = [injury('bleeding'), injury('puncturedOrgan')];
  p2d.bleedingFromRound = 1;
  p2d.orders = [{ kind: 'attack' }, { kind: 'attack' }];

  return state;
}

/** Presentation tokens for the board, derived from the demo state. */
export function createDemoRoster(state: GameState = createDemoState()): TokenSoldier[] {
  return state.soldiers.map((soldier) => ({
    id: soldier.id,
    owner: soldier.owner,
    index: soldier.index,
    name: soldier.name,
    tile: soldier.tile,
    facing: soldier.facing,
    held: soldier.held,
    armor: soldier.armor.map((layer) => layer.id),
    lostArm: soldier.lostArm,
    status: statusSnapshot(soldier),
  }));
}
