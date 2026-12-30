import { describe, expect, it } from 'vitest';
import {
  ORDER_KINDS,
  createGame,
  makeTool,
  type GameState,
  type Order,
  type OrderPlan,
  type PlayerId,
  type Stance,
  type TileId,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  DEFAULT_ORDER_DRAFT,
  createPlanDraft,
  createStanceDraft,
  draftOrderCount,
  draftPairToOrders,
  draftToOrder,
  draftToPlan,
  facingForPath,
  plannedFacingFor,
  rotateDraftFacing,
  setDraftOrder,
  setDraftStance,
  setMoveDestination,
  setOrderKind,
  setSwitchField,
  validateDraft,
  validateOrderPlan,
  withStanceMode,
} from '../src/match/planning';

const IDLE: Order = { kind: 'attack' };

function setup(): GameState {
  return createGame(makeSetups('men-at-arms', 'duelists'), 3);
}

function attackDraft(state: GameState, player: PlayerId) {
  let draft = createPlanDraft(state, player);
  for (const soldier of state.soldiers) {
    if (soldier.alive && soldier.owner === player) {
      draft = setOrderKind(draft, soldier.id, 0, 'attack');
      draft = setOrderKind(draft, soldier.id, 1, 'attack');
    }
  }
  return draft;
}

function idlePlan(state: GameState, player: PlayerId): OrderPlan {
  const plan: Record<string, { readonly orders: readonly [Order, Order] }> = {};
  for (const soldier of state.soldiers) {
    if (soldier.alive && soldier.owner === player) {
      plan[soldier.id] = { orders: [IDLE, IDLE] };
    }
  }
  return plan;
}

describe('planning drafts', () => {
  it('counts chosen order slots for planning highlights', () => {
    const state = setup();
    const id = state.soldiers[0]!.id;
    const empty = createPlanDraft(state, 0);
    expect(draftOrderCount(undefined)).toBe(0);
    expect(draftOrderCount(empty[id])).toBe(0);

    const one = setOrderKind(empty, id, 0, 'attack');
    expect(draftOrderCount(one[id])).toBe(1);

    const two = setOrderKind(one, id, 1, 'loot');
    expect(draftOrderCount(two[id])).toBe(2);

    const cleared = setOrderKind(two, id, 0, 'unselected');
    expect(draftOrderCount(cleared[id])).toBe(1);
  });

  it('starts every living soldier on two unselected orders', () => {
    const state = setup();
    const deadId = state.soldiers[0]!.id;
    state.soldiers[0]!.alive = false;
    const draft = createPlanDraft(state, 0);
    expect(Object.keys(draft)).toHaveLength(3);
    expect(draft[deadId]).toBeUndefined();
    for (const pair of Object.values(draft)) {
      expect(pair).toEqual([DEFAULT_ORDER_DRAFT, DEFAULT_ORDER_DRAFT]);
    }
  });

  it('updates one order immutably', () => {
    const state = setup();
    const draft = createPlanDraft(state, 0);
    const id = state.soldiers[0]!.id;
    const next = setDraftOrder(draft, id, 1, { kind: 'loot' });
    expect(next).not.toBe(draft);
    expect(next[id]?.[1]).toEqual({ kind: 'loot' });
    expect(draft[id]?.[1]).toEqual(DEFAULT_ORDER_DRAFT);
    // Unknown soldier defaults to an unselected pair before replacement.
    const ghost = setDraftOrder(draft, 'ghost', 0, { kind: 'loot' });
    expect(ghost.ghost?.[0]).toEqual({ kind: 'loot' });
    expect(ghost.ghost?.[1]).toEqual(DEFAULT_ORDER_DRAFT);
  });

  it('keeps planned move paths in drafts and sends them to the engine', () => {
    const state = setup();
    const id = state.soldiers[0]!.id;
    let draft = setDraftOrder(createPlanDraft(state, 0), id, 0, {
      kind: 'move',
      tile: 12,
      path: [11, 12],
    });
    draft = setOrderKind(draft, id, 0, 'move');
    expect(draft[id]?.[0]).toEqual({ kind: 'move', tile: 12, path: [11, 12] });
    expect(draftToOrder(draft[id]![0])).toEqual({
      kind: 'move',
      tile: 12,
      path: [11, 12],
    });

    // Manually choosing a new destination discards the stale preview path.
    draft = setMoveDestination(draft, id, 0, 10);
    expect(draft[id]?.[0]).toEqual({ kind: 'move', tile: 10 });
  });

  it('switches order kinds while preserving compatible fields', () => {
    const state = setup();
    const id = state.soldiers[0]!.id;
    let draft = createPlanDraft(state, 0);
    draft = setMoveDestination(draft, id, 0, 12, [12], 1);
    expect(draft[id]?.[0]).toEqual({ kind: 'move', tile: 12, path: [12], facing: 1 });
    draft = setOrderKind(draft, id, 0, 'move');
    expect(draft[id]?.[0]).toEqual({ kind: 'move', tile: 12, path: [12], facing: 1 });
    draft = setMoveDestination(draft, id, 0, 12);
    expect(draft[id]?.[0]).toEqual({ kind: 'move', tile: 12 });
    draft = setOrderKind(draft, id, 0, 'switch');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch' });
    draft = setSwitchField(draft, id, 0, 'stow', 'w-a');
    draft = setSwitchField(draft, id, 0, 'draw', 'w-b');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch', stow: 'w-a', draw: 'w-b' });
    draft = setOrderKind(draft, id, 0, 'switch');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch', stow: 'w-a', draw: 'w-b' });
    draft = setOrderKind(draft, id, 0, 'attack');
    expect(draft[id]?.[0]).toEqual({ kind: 'attack' });
    for (const kind of ORDER_KINDS) {
      draft = setOrderKind(draft, id, 1, kind);
      expect(draft[id]?.[1].kind).toBe(kind);
    }
  });

  it('edits stow and draw fields with undefined clearing them', () => {
    const state = setup();
    const id = state.soldiers[0]!.id;
    let draft = createPlanDraft(state, 0);
    draft = setSwitchField(draft, id, 0, 'stow', '');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch' });
    draft = setSwitchField(draft, id, 0, 'stow', 'w-a');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch', stow: 'w-a' });
    draft = setSwitchField(draft, id, 0, 'draw', 's-b');
    expect(draft[id]?.[0]).toEqual({ kind: 'switch', stow: 'w-a', draw: 's-b' });
    draft = setSwitchField(draft, id, 0, 'stow', undefined);
    expect(draft[id]?.[0]).toEqual({ kind: 'switch', draw: 's-b' });
    draft = setSwitchField(draft, id, 0, 'draw', undefined);
    expect(draft[id]?.[0]).toEqual({ kind: 'switch' });
  });

  it('converts drafts into engine orders and plans', () => {
    expect(draftToOrder({ kind: 'move' })).toEqual({ kind: 'move', tile: 0 });
    expect(draftToOrder({ kind: 'move', tile: 9 })).toEqual({ kind: 'move', tile: 9 });
    expect(draftToOrder({ kind: 'move', tile: 9, path: [9], facing: 2 })).toEqual({
      kind: 'move',
      tile: 9,
      path: [9],
      facing: 2,
    });
    expect(draftToOrder({ kind: 'switch' })).toEqual({ kind: 'switch' });
    expect(draftToOrder({ kind: 'switch', stow: 'a' })).toEqual({ kind: 'switch', stow: 'a' });
    expect(draftToOrder({ kind: 'switch', draw: 'b' })).toEqual({ kind: 'switch', draw: 'b' });
    expect(draftToOrder({ kind: 'switch', stow: 'a', draw: 'b' })).toEqual({
      kind: 'switch',
      stow: 'a',
      draw: 'b',
    });
    expect(draftToOrder({ kind: 'loot' })).toEqual({ kind: 'loot' });
    expect(draftPairToOrders([{ kind: 'give' }, { kind: 'breakFree' }])).toEqual([
      { kind: 'give' },
      { kind: 'breakFree' },
    ]);
    for (const kind of ORDER_KINDS) {
      const order = draftToOrder(kind === 'move' ? { kind, tile: 5 } : { kind });
      expect(order.kind).toBe(kind);
    }
    expect(() => draftToOrder({ kind: 'unselected' })).toThrow(/unselected/);

    const state = setup();
    const draft = attackDraft(state, 1);
    const plan = draftToPlan(state, 1, draft);
    expect(Object.keys(plan)).toHaveLength(4);
    expect(validateOrderPlan(state, 1, plan)).toBeNull();

    // Both slots are carried in the submitted plan as written.
    const soldierId = state.soldiers.find((soldier) => soldier.owner === 1)!.id;
    const withSecond = setDraftOrder(draft, soldierId, 1, { kind: 'loot' });
    expect(draftToPlan(state, 1, withSecond)[soldierId]!.orders).toEqual([
      { kind: 'attack' },
      { kind: 'loot' },
    ]);
    // The draft's stance is carried into the plan alongside the orders.
    expect(draftToPlan(state, 1, withSecond)[soldierId]!.stance).toEqual(
      state.soldiers.find((soldier) => soldier.id === soldierId)!.stance,
    );
  });

  it('offers a Punctured Organ soldier only one order slot', () => {
    const state = setup();
    const soldier = state.soldiers.find((candidate) => candidate.owner === 0)!;
    soldier.injuries = [{ uid: 'po', kind: 'puncturedOrgan' }];

    let draft = createPlanDraft(state, 0);
    for (const other of state.soldiers) {
      if (other.alive && other.owner === 0 && other.id !== soldier.id) {
        draft = setOrderKind(draft, other.id, 0, 'attack');
        draft = setOrderKind(draft, other.id, 1, 'attack');
      }
    }
    expect(validateDraft(state, 0, draft).errors[soldier.id]).toEqual([
      'Choose an order.',
      null,
    ]);

    draft = setOrderKind(draft, soldier.id, 0, 'attack');
    const validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(true);
    expect(validation.errors[soldier.id]).toEqual([null, null]);

    // Only the single supplied order reaches the engine plan.
    const plan = draftToPlan(state, 0, draft);
    expect(plan[soldier.id]!.orders).toEqual([{ kind: 'attack' }]);
    expect(validateOrderPlan(state, 0, plan)).toBeNull();

    // A stale second slot is ignored for a Punctured Organ soldier.
    const withSecond = setOrderKind(draft, soldier.id, 1, 'loot');
    expect(validateDraft(state, 0, withSecond).valid).toBe(true);
    expect(draftToPlan(state, 0, withSecond)[soldier.id]!.orders).toEqual([
      { kind: 'attack' },
    ]);
  });

  it('reports Grapple as invalid while both hands are full unless the first order frees a hand', () => {
    const state = setup();
    const id = state.soldiers.find((soldier) => soldier.owner === 0)!.id;
    const soldier = state.soldiers.find((candidate) => candidate.id === id)!;
    expect(soldier.held).toHaveLength(2); // men-at-arms: longsword and shield

    let draft = createPlanDraft(state, 0);
    draft = setOrderKind(draft, id, 0, 'grapple');
    draft = setOrderKind(draft, id, 1, 'attack');
    expect(validateDraft(state, 0, draft).errors[id]?.[0]).toMatch(/free hand/);

    // Both hands full, first slot Move does not free one, so slot 1 is invalid.
    draft = setOrderKind(draft, id, 0, 'move');
    draft = setMoveDestination(draft, id, 0, soldier.tile + 0);
    draft = setOrderKind(draft, id, 1, 'grapple');
    expect(validateDraft(state, 0, draft).errors[id]?.[1]).toMatch(/free hand/);

    // Attack first, then Grapple, is a legal anticipation of throwing a weapon.
    draft = setOrderKind(draft, id, 0, 'attack');
    expect(validateDraft(state, 0, draft).errors[id]?.[1]).toBeNull();
    expect(validateDraft(state, 0, draft).valid).toBe(false); // others still empty

    // So is stowing a held item first.
    draft = setSwitchField(draft, id, 0, 'stow', soldier.held[0]!.uid);
    draft = setOrderKind(draft, id, 0, 'switch');
    expect(validateDraft(state, 0, draft).errors[id]?.[1]).toBeNull();

    // Holding bolas allows Grapple in either slot with both hands full.
    soldier.held = [makeTool('bo', 'bolas'), soldier.held[1]!];
    draft = setOrderKind(createPlanDraft(state, 0), id, 0, 'grapple');
    draft = setOrderKind(draft, id, 1, 'grapple');
    expect(validateDraft(state, 0, draft).errors[id]).toEqual([null, null]);
  });

  it('reports live validation errors per soldier and order', () => {
    const state = setup();
    const id = state.soldiers[0]!.id;
    const empty = createPlanDraft(state, 0);
    let validation = validateDraft(state, 0, empty);
    expect(validation.valid).toBe(false);
    expect(validation.errors[id]).toEqual(['Choose an order.', 'Choose an order.']);

    let draft = attackDraft(state, 0);
    expect(validateDraft(state, 0, draft).valid).toBe(true);

    draft = setOrderKind(draft, id, 0, 'move');
    validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[id]?.[0]).toMatch(/Move destination 0 is not a tile/);
    expect(validation.errors[id]?.[1]).toBeNull();

    draft = setMoveDestination(draft, id, 0, 12);
    expect(validateDraft(state, 0, draft).valid).toBe(true);

    draft = setOrderKind(draft, id, 1, 'unselected');
    validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[id]).toEqual([null, 'Choose an order.']);

    draft = setDraftOrder(draft, id, 1, { kind: 'switch', stow: 'missing' });
    validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[id]?.[1]).toMatch(/currently held/);

    // A missing draft entry is treated as two unselected slots (invalid).
    const sparse = { ...attackDraft(state, 0) };
    delete sparse[id];
    expect(validateDraft(state, 0, sparse).errors[id]).toEqual([
      'Choose an order.',
      'Choose an order.',
    ]);
    expect(validateOrderPlan(state, 0, { ...draftToPlan(state, 0, draft) })).toMatch(
      /currently held/,
    );

    draft = setDraftOrder(draft, id, 1, { kind: 'switch' });
    validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[id]?.[1]).toMatch(/must stow or draw/);
  });

  it('validates whole plans before submission', () => {
    const state = setup();
    const valid = idlePlan(state, 0);
    expect(validateOrderPlan(state, 0, valid as OrderPlan)).toBeNull();

    const first = state.soldiers[0]!;
    const missing = { ...valid };
    delete missing[first.id];
    expect(validateOrderPlan(state, 0, missing)).toMatch(/Missing orders/);

    expect(
      validateOrderPlan(state, 0, { ...valid, ghost: { orders: [IDLE, IDLE] } }),
    ).toMatch(/Unknown or dead soldier/);

    const invalid: OrderPlan = {
      ...valid,
      [first.id]: { orders: [{ kind: 'move', tile: 0 as TileId }, IDLE] },
    };
    expect(validateOrderPlan(state, 0, invalid)).toMatch(/Order 1: Move destination 0/);
  });

  it('rejects two soldiers planning the same final Move destination tile (D63)', () => {
    const state = setup();
    const [first, second] = state.soldiers.filter((soldier) => soldier.owner === 0);
    let draft = attackDraft(state, 0);
    // First ends on 12 via its second Move and passes through 11 on the first.
    // Second ends on 11, so sharing the intermediate leg tile is legal.
    draft = setMoveDestination(draft, first!.id, 0, 11, [11], 3);
    draft = setMoveDestination(draft, first!.id, 1, 12, [12], 3);
    draft = setMoveDestination(draft, second!.id, 0, 11, [11], 3);
    expect(validateDraft(state, 0, draft).valid).toBe(true);
    expect(validateOrderPlan(state, 0, draftToPlan(state, 0, draft))).toBeNull();

    // Both end on 12: the final Move slots conflict.
    draft = setMoveDestination(draft, second!.id, 0, 12, [12], 3);
    let validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[first!.id]?.[1]).toMatch(
      /Move destination 12 is already planned by another soldier/,
    );
    expect(validation.errors[second!.id]?.[0]).toMatch(
      /Move destination 12 is already planned by another soldier/,
    );
    expect(validateOrderPlan(state, 0, draftToPlan(state, 0, draft))).toMatch(
      /Move destination 12 is already planned by another soldier/,
    );

    // Moving the second soldier back to 11 clears the conflict.
    draft = setMoveDestination(draft, second!.id, 0, 11, [11], 3);
    expect(validateDraft(state, 0, draft).valid).toBe(true);
    expect(validateOrderPlan(state, 0, draftToPlan(state, 0, draft))).toBeNull();

    // A conflicting final second Move slot is caught too.
    draft = setMoveDestination(draft, second!.id, 1, 12, [12], 3);
    validation = validateDraft(state, 0, draft);
    expect(validation.valid).toBe(false);
    expect(validation.errors[second!.id]?.[1]).toMatch(
      /Move destination 12 is already planned by another soldier/,
    );
  });

  it('keeps and edits reaction stances in the draft and carries them into the plan', () => {
    const state = setup();
    const soldier = state.soldiers[0]!; // longsword + shield
    const id = soldier.id;
    const draft = attackDraft(state, 0);

    let stances = createStanceDraft(state, 0);
    expect(stances[id]!.mode).toBe('defensive');
    expect(stances[id]!.defenses).toEqual([
      { kind: 'parry', itemUid: soldier.held[1]!.uid },
      { kind: 'dodge' },
    ]);

    const aggressive = withStanceMode(stances[id]!, soldier, 'aggressive');
    expect(aggressive.mode).toBe('aggressive');
    // Held longsword profiles first, then the stowed dagger's profiles.
    expect(aggressive.reactions.map((pref) => pref.damageType)).toEqual([
      'slashing',
      'piercing',
      'slashing',
      'piercing',
    ]);
    expect(aggressive.reactions[2]).toMatchObject({
      weaponUid: soldier.stowed[0]!.uid,
      mode: 'melee',
    });
    // Switching mode preserves the other side's preference list.
    expect(aggressive.defenses).toEqual([
      { kind: 'parry', itemUid: soldier.held[1]!.uid },
      { kind: 'dodge' },
    ]);
    // Clearing the list and switching back reseeds the shield-first default.
    expect(
      withStanceMode({ ...aggressive, defenses: [] }, soldier, 'defensive').defenses,
    ).toEqual([
      { kind: 'parry', itemUid: soldier.held[1]!.uid },
      { kind: 'dodge' },
    ]);

    stances = setDraftStance(stances, id, aggressive);
    const plan = draftToPlan(state, 0, draft, stances);
    expect(plan[id]!.stance).toEqual(aggressive);
    expect(validateOrderPlan(state, 0, plan)).toBeNull();
    expect(validateDraft(state, 0, draft, stances).valid).toBe(true);

    // Stale preferences are dropped when the draft is seeded from state.
    soldier.stance = {
      mode: 'aggressive',
      reactions: [{ weaponUid: 'gone', mode: 'melee', damageType: 'slashing' }],
      defenses: [{ kind: 'dodge' }],
    };
    expect(createStanceDraft(state, 0)[id]).toEqual({
      mode: 'aggressive',
      reactions: [],
      defenses: [{ kind: 'dodge' }],
    });

    // A hand-built invalid stance fails both UI validation and engine pre-flight.
    const bad: Stance = {
      ...aggressive,
      reactions: [{ weaponUid: 'missing', mode: 'melee', damageType: 'slashing' }],
    };
    expect(validateDraft(state, 0, draft, { ...stances, [id]: bad }).valid).toBe(false);
    expect(
      validateOrderPlan(state, 0, { ...plan, [id]: { orders: plan[id]!.orders, stance: bad } }),
    ).toMatch(/not carried/);
  });
});

describe('planned facing and rotation (D53)', () => {
  it('derives the default facing from the last step of a planned path', () => {
    // 12 -> 11 is north; 12 -> 13 -> 14 ends moving south.
    expect(facingForPath(12, [11], 3)).toBe(0);
    expect(facingForPath(12, [13, 14], 0)).toBe(3);
    // A zero-step path keeps the fallback facing.
    expect(facingForPath(12, [], 5)).toBe(5);
  });

  it('reports the facing of the final planned Move order', () => {
    const state = setup();
    const soldier = state.soldiers[0]!; // tile 5, facing south
    const id = soldier.id;
    let draft = createPlanDraft(state, 0);
    expect(plannedFacingFor(soldier, draft)).toEqual({
      index: null,
      tile: soldier.tile,
      facing: soldier.facing,
      hasMove: false,
    });

    draft = setMoveDestination(draft, id, 0, 6, [6], 0);
    expect(plannedFacingFor(soldier, draft)).toEqual({
      index: 0,
      tile: 6,
      facing: 0,
      hasMove: true,
    });

    draft = setDraftOrder(draft, id, 1, { kind: 'move', tile: 10, path: [10], facing: 2 });
    expect(plannedFacingFor(soldier, draft)).toEqual({
      index: 1,
      tile: 10,
      facing: 2,
      hasMove: true,
    });
  });

  it('rotates in place with a zero-step Move and wraps around the hex sides', () => {
    const state = setup();
    const soldier = state.soldiers[0]!; // tile 5, facing south (3)
    const id = soldier.id;
    const draft = createPlanDraft(state, 0);

    let rotated = rotateDraftFacing(draft, soldier, 1);
    expect(rotated[id]?.[0]).toEqual({
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: 4,
    });
    expect(rotated[id]?.[1]).toEqual(DEFAULT_ORDER_DRAFT);

    rotated = rotateDraftFacing(rotated, soldier, -1);
    // Rotating all the way back to the current facing leaves the slot empty.
    expect(rotated[id]?.[0]).toEqual(DEFAULT_ORDER_DRAFT);

    const north = setMoveDestination(draft, id, 0, 6, [6], 0);
    expect(rotateDraftFacing(north, soldier, -1)[id]?.[0]).toEqual({
      kind: 'move',
      tile: 6,
      path: [6],
      facing: 5,
    });
  });

  it('uses an empty slot for a rotation and only turns the final Move otherwise', () => {
    const state = setup();
    const soldier = state.soldiers[0]!;
    const id = soldier.id;
    const base = createPlanDraft(state, 0);

    const firstTaken = setDraftOrder(base, id, 0, { kind: 'loot' });
    const intoSecond = rotateDraftFacing(firstTaken, soldier, 1);
    expect(intoSecond[id]?.[0]).toEqual({ kind: 'loot' });
    expect(intoSecond[id]?.[1]).toEqual({
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: 4,
    });

    const bothTaken = setDraftOrder(firstTaken, id, 1, { kind: 'give' });
    const overwritten = rotateDraftFacing(bothTaken, soldier, 1);
    expect(overwritten[id]?.[0]).toEqual({
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: 4,
    });
    expect(overwritten[id]?.[1]).toEqual({ kind: 'give' });

    let twoMoves = setMoveDestination(base, id, 0, 6, [6], 0);
    twoMoves = setMoveDestination(twoMoves, id, 1, 10, [10], 1);
    const lastOnly = rotateDraftFacing(twoMoves, soldier, 1);
    expect(lastOnly[id]?.[0]).toEqual({ kind: 'move', tile: 6, path: [6], facing: 0 });
    expect(lastOnly[id]?.[1]).toEqual({ kind: 'move', tile: 10, path: [10], facing: 2 });
  });

  it('puts an in-place turn before a lone Attack order so it aims the attack', () => {
    const state = setup();
    const soldier = state.soldiers[0]!; // tile 5, facing south (3)
    const id = soldier.id;
    const base = createPlanDraft(state, 0);
    const attackFirst = setDraftOrder(base, id, 0, { kind: 'attack' });

    const turned = rotateDraftFacing(attackFirst, soldier, 1);
    expect(turned[id]?.[0]).toEqual({
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: 4,
    });
    expect(turned[id]?.[1]).toEqual({ kind: 'attack' });
  });

  it('does not rotate grappled or dead soldiers', () => {
    const state = setup();
    const soldier = state.soldiers[0]!;
    const draft = createPlanDraft(state, 0);

    soldier.grapple = { kind: 'melee', grapplerId: 'p2-s1' };
    expect(rotateDraftFacing(draft, soldier, 1)).toBe(draft);

    soldier.grapple = null;
    soldier.alive = false;
    expect(rotateDraftFacing(draft, soldier, 1)).toBe(draft);
  });

  it('rotates a grappled soldier in the second slot after a first Break Free', () => {
    const state = setup();
    const soldier = state.soldiers[0]!; // tile 5, facing south (3)
    const id = soldier.id;
    soldier.grapple = { kind: 'melee', grapplerId: 'p2-s1' };
    const draft = setOrderKind(createPlanDraft(state, 0), id, 0, 'breakFree');

    const turned = rotateDraftFacing(draft, soldier, 1);
    expect(turned[id]?.[0]).toEqual({ kind: 'breakFree' });
    expect(turned[id]?.[1]).toEqual({
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: 4,
    });

    // Rotating all the way back clears only the turn, not Break Free.
    const restored = rotateDraftFacing(turned, soldier, -1);
    expect(restored[id]?.[0]).toEqual({ kind: 'breakFree' });
    expect(restored[id]?.[1]).toEqual(DEFAULT_ORDER_DRAFT);
  });
});
