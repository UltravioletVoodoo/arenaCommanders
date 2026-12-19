import {
  NORTH,
  SOUTH,
  START_TILES,
  decide as answer,
  createGame,
  roll,
  run,
  submitPlan,
  type Direction,
  type GameState,
  type Order,
  type OrderPlan,
  type PlayerId,
  type PlayerSetup,
  type Prompt,
  type SetupItem,
  type SoldierState,
  type Decision,
} from '../src/index';

export const IDLE: Order = { kind: 'doNothing' };

export interface SoldierSpec {
  readonly tile?: number;
  readonly facing?: Direction;
  readonly held?: readonly SetupItem[];
  readonly stowed?: readonly SetupItem[];
  readonly armor?: readonly ('gambeson' | 'chainmail' | 'fullPlate')[];
  readonly ammo?: { arrow?: number; bullet?: number };
}

/** Four-soldier-per-side setups with optional per-soldier overrides by index. */
export function makeSetups(
  p1: readonly SoldierSpec[] = [],
  p2: readonly SoldierSpec[] = [],
): [PlayerSetup, PlayerSetup] {
  const side = (player: 0 | 1, specs: readonly SoldierSpec[]): PlayerSetup => {
    const tiles = START_TILES[player]!;
    const facing: Direction = player === 0 ? SOUTH : NORTH;
    return {
      soldiers: tiles.map((tile, i) => ({
        tile: specs[i]?.tile ?? tile,
        facing: specs[i]?.facing ?? facing,
        held: specs[i]?.held ?? [],
        stowed: specs[i]?.stowed ?? [],
        armor: specs[i]?.armor ?? [],
        ...(specs[i]?.ammo ? { ammo: specs[i]!.ammo } : {}),
      })),
    };
  };
  return [side(0, p1), side(1, p2)];
}

export function newGame(p1: readonly SoldierSpec[] = [], p2: readonly SoldierSpec[] = [], seed = 1): GameState {
  return createGame(makeSetups(p1, p2), seed);
}

/**
 * A game where every soldier starts dead and parked, so selector tests only
 * see the soldiers they explicitly place with `place`.
 */
export function blankGame(seed = 1): GameState {
  const state = newGame([], [], seed);
  const parking = [21, 22, 23, 24, 1, 2, 3, 4];
  state.soldiers.forEach((s, i) => {
    s.alive = false;
    s.tile = parking[i]!;
  });
  return state;
}

export type SoldierPatch = Partial<
  Pick<
    SoldierState,
    | 'alive'
    | 'facing'
    | 'armsLost'
    | 'held'
    | 'stowed'
    | 'ammo'
    | 'armor'
    | 'injuries'
    | 'bleedingFromRound'
    | 'grapple'
    | 'blindness'
    | 'reactionAvailable'
    | 'actedThisRound'
    | 'orders'
  >
>;

/** Bring a parked soldier to life on `tile` with the given state patches. */
export function place(
  state: GameState,
  id: string,
  tile: number,
  patch: SoldierPatch = {},
): SoldierState {
  const soldier = state.soldiers.find((s) => s.id === id);
  if (!soldier) throw new Error(`Unknown soldier ${id}`);
  soldier.alive = true;
  soldier.tile = tile;
  Object.assign(soldier, patch);
  return soldier;
}

/** Orders for every living soldier of a player; `overrides` keyed by soldier id. */
export function plan(
  state: GameState,
  player: PlayerId,
  overrides: Record<string, [Order, Order]> = {},
): OrderPlan {
  const result: Record<string, [Order, Order]> = {};
  for (const s of state.soldiers) {
    if (!s.alive || s.owner !== player) continue;
    result[s.id] = overrides[s.id] ?? [IDLE, IDLE];
  }
  return result;
}

export function lockBoth(
  state: GameState,
  p1: Record<string, [Order, Order]> = {},
  p2: Record<string, [Order, Order]> = {},
): GameState {
  submitPlan(state, 0, plan(state, 0, p1));
  submitPlan(state, 1, plan(state, 1, p2));
  return state;
}

/** Run the engine from a clean execution state with hand-built tasks. */
export function runTasks(state: GameState): GameState {
  state.phase = 'execution';
  state.pending = null;
  run(state);
  return state;
}

/** A simple deterministic policy covering every prompt kind. */
export function defaultDecision(prompt: Prompt): Decision {
  switch (prompt.kind) {
    case 'activation':
      return { kind: 'activation', soldierId: prompt.options[0]! };
    case 'chooseOrder':
      return { kind: 'chooseOrder', orderIndex: 0 };
    case 'beforeOrder':
      return { kind: 'beforeOrder', choice: 'continue' };
    case 'stopBleeding':
      return { kind: 'stopBleeding', use: false };
    case 'path':
      return { kind: 'path', steps: prompt.options[0]!.steps };
    case 'facing':
      return { kind: 'facing', direction: prompt.options[0]! };
    case 'attack':
      return { kind: 'attack', optionId: prompt.options[0]!.id };
    case 'defense':
      return { kind: 'defense', reaction: 'none' };
    case 'severedArm':
      return { kind: 'severedArm', optionId: prompt.options[0]!.id };
    case 'reaction':
      return { kind: 'reaction', optionId: 'decline' };
    case 'grapple':
      return { kind: 'grapple', optionId: prompt.options[0]!.id };
    case 'loot':
      return { kind: 'loot', optionId: prompt.options[0]!.id };
    case 'give':
      return { kind: 'give', optionId: prompt.options[0]!.id };
    case 'receiveGive':
      return { kind: 'receiveGive', choice: prompt.options[0]! };
  }
}

/** Answer prompts with the default policy until planning resumes or the game ends. */
export function autoResolve(
  state: GameState,
  policy: (prompt: Prompt) => Decision = defaultDecision,
): GameState {
  let guard = 0;
  while (state.pending) {
    guard += 1;
    if (guard > 5000) throw new Error('autoResolve did not terminate');
    const prompt = state.pending;
    const decision = policy(prompt);
    answer(state, decision);
  }
  return state;
}

/** Normalize a value for deterministic roll checks. */
export function rollSequence(seed: number, sides: readonly number[]): number[] {
  let rng = { seed, cursor: 0 };
  return sides.map((s) => {
    const rolled = roll(rng, s);
    rng = rolled.state;
    return rolled.value;
  });
}

/**
 * Find a seed whose first rolls (from cursor 0) satisfy `sides` and each
 * predicate. Used to put specific dice on the table deterministically.
 */
export function findSeed(
  sides: readonly number[],
  ...wants: Array<(value: number) => boolean>
): number {
  for (let seed = 1; seed <= 2_000_000; seed += 1) {
    const values = rollSequence(seed, sides);
    if (wants.every((want, i) => want(values[i]!))) {
      return seed;
    }
  }
  throw new Error('No seed found for the requested roll pattern');
}

export const isOneOf = (...values: number[]) => (v: number) => values.includes(v);
