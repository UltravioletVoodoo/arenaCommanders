import {
  ORDER_KINDS,
  ORDER_LABELS,
  cloneStance,
  defaultDefenses,
  isTile,
  livingSoldiers,
  orderCapacity,
  reactionPreferenceOptionsFor,
  sanitizeStance,
  stepDirection,
  validateDistinctMoveDestinations,
  validateOrder,
  validateOrders,
  validateStance,
  type DefensePreference,
  type Direction,
  type GameState,
  type Order,
  type OrderKind,
  type OrderPlan,
  type PlayerId,
  type ReactionAttackPreference,
  type SoldierState,
  type Stance,
  type TileId,
} from '@arena/engine';

/** A draft slot may be deliberately left empty until the player fills it. */
export type DraftOrderKind = OrderKind | 'unselected';

export interface DraftOrder {
  readonly kind: DraftOrderKind;
  readonly tile?: TileId;
  /** Committed steps for a Move (excluding its origin); written into the order. */
  readonly path?: readonly TileId[];
  /** Final facing committed with a Move order. */
  readonly facing?: Direction;
  readonly stow?: string;
  readonly draw?: string;
}

export type DraftPair = readonly [DraftOrder, DraftOrder];
export type PlanDraft = Readonly<Record<string, DraftPair>>;

/** Per-soldier reaction stance being edited during planning (D56). */
export type StanceDraft = Readonly<Record<string, Stance>>;

/** Order choices in the panel and board ring, including the empty slot. */
export const DRAFT_ORDER_KINDS: readonly DraftOrderKind[] = ['unselected', ...ORDER_KINDS];

export const DRAFT_ORDER_LABELS: Readonly<Record<DraftOrderKind, string>> = {
  unselected: 'Choose an order…',
  ...ORDER_LABELS,
};

/** Compact two-letter mark for the order pips on a selected token. */
export const ORDER_PIP_LABELS: Readonly<Record<DraftOrderKind, string>> = {
  unselected: '+',
  move: 'MV',
  attack: 'AT',
  grapple: 'GR',
  breakFree: 'BR',
  switch: 'SW',
  loot: 'LT',
  give: 'GV',
};

/** Fresh slots start unselected, so Lock requires two deliberate choices. */
export const DEFAULT_ORDER_DRAFT: DraftOrder = { kind: 'unselected' };

function pairFor(draft: PlanDraft, soldierId: string): DraftPair {
  return draft[soldierId] ?? [DEFAULT_ORDER_DRAFT, DEFAULT_ORDER_DRAFT];
}

/** How many order slots in a soldier's draft pair have a chosen order. */
export function draftOrderCount(pair: DraftPair | undefined): 0 | 1 | 2 {
  if (!pair) return 0;
  const count = (pair[0].kind === 'unselected' ? 0 : 1) + (pair[1].kind === 'unselected' ? 0 : 1);
  return count === 2 ? 2 : count === 1 ? 1 : 0;
}

/** Fresh planning draft: every living soldier starts with two empty slots. */
export function createPlanDraft(state: GameState, player: PlayerId): PlanDraft {
  const draft: Record<string, DraftPair> = {};
  for (const soldier of livingSoldiers(state, player)) {
    draft[soldier.id] = [DEFAULT_ORDER_DRAFT, DEFAULT_ORDER_DRAFT];
  }
  return draft;
}

/** How many order slots are active for this soldier in the planning panel. */
export function draftOrderCapacity(soldier: SoldierState): 1 | 2 {
  return orderCapacity(soldier);
}

/**
 * How many orders this soldier can still spend on Move under the draft
 * (D30). An ungrappled soldier keeps their full order capacity. A grappled
 * soldier has no movement unless the first order is Break Free, which spends
 * that slot and leaves at most one Move order.
 */
export function plannedMoveOrders(
  soldier: SoldierState,
  firstOrder: Pick<DraftOrder, 'kind'> | undefined,
): 0 | 1 | 2 {
  if (!soldier.alive) return 0;
  const capacity = orderCapacity(soldier);
  if (soldier.grapple === null) return capacity;
  if (capacity < 2) return 0;
  return firstOrder?.kind === 'breakFree' ? 1 : 0;
}

/** The Move order slot and tile that decide where a drafted soldier ends up. */
export function plannedDestinationOf(
  pair: DraftPair | undefined,
): { readonly index: 0 | 1; readonly tile: TileId } | null {
  if (!pair) return null;
  if (pair[1].kind === 'move' && pair[1].tile !== undefined) {
    return { index: 1, tile: pair[1].tile };
  }
  if (pair[0].kind === 'move' && pair[0].tile !== undefined) {
    return { index: 0, tile: pair[0].tile };
  }
  return null;
}

/**
 * Final Move destination tiles claimed by other soldiers in a draft (D63).
 * Intermediate legs of a two-Move route are waypoints, not destinations.
 */
export function plannedMoveDestinations(
  draft: PlanDraft,
  excludeSoldierId?: string,
): Set<TileId> {
  const destinations = new Set<TileId>();
  for (const [soldierId, pair] of Object.entries(draft)) {
    if (soldierId === excludeSoldierId) continue;
    const destination = plannedDestinationOf(pair);
    if (destination !== null) destinations.add(destination.tile);
  }
  return destinations;
}

/** Stance draft seeded from each soldier's sticky stance (default defensive, shield Parry or Dodge first). */
export function createStanceDraft(state: GameState, player: PlayerId): StanceDraft {
  const draft: Record<string, Stance> = {};
  for (const soldier of livingSoldiers(state, player)) {
    draft[soldier.id] = sanitizeStance(cloneStance(soldier.stance), soldier);
  }
  return draft;
}

export function setDraftStance(
  stances: StanceDraft,
  soldierId: string,
  stance: Stance,
): StanceDraft {
  return { ...stances, [soldierId]: cloneStance(stance) };
}

/**
 * Switch a soldier between aggressive and defensive, preserving each side's
 * preference list. An aggressive soldier with no reaction preferences yet is
 * seeded with every carried melee profile; defensive with no preferences
 * falls back to the default defence priority (held shield Parry, then Dodge).
 */
export function withStanceMode(
  current: Stance,
  soldier: SoldierState,
  mode: Stance['mode'],
): Stance {
  let reactions: readonly ReactionAttackPreference[] = current.reactions;
  if (mode === 'aggressive' && reactions.length === 0) {
    reactions = reactionPreferenceOptionsFor(soldier).map((option) => option.preference);
  }
  let defenses: readonly DefensePreference[] = current.defenses;
  if (mode === 'defensive' && defenses.length === 0) {
    defenses = defaultDefenses(soldier);
  }
  return { mode, reactions, defenses };
}

export function setDraftOrder(
  draft: PlanDraft,
  soldierId: string,
  index: 0 | 1,
  order: DraftOrder,
): PlanDraft {
  const pair = pairFor(draft, soldierId);
  const next: [DraftOrder, DraftOrder] = [pair[0], pair[1]];
  next[index] = order;
  return { ...draft, [soldierId]: next };
}

export function setOrderKind(
  draft: PlanDraft,
  soldierId: string,
  index: 0 | 1,
  kind: DraftOrderKind,
): PlanDraft {
  const current = pairFor(draft, soldierId)[index];
  let next: DraftOrder;
  if (kind === 'unselected') {
    next = DEFAULT_ORDER_DRAFT;
  } else if (kind === 'move') {
    next = {
      kind,
      ...(current.kind === 'move' && current.tile !== undefined ? { tile: current.tile } : {}),
      ...(current.kind === 'move' && current.path !== undefined ? { path: current.path } : {}),
      ...(current.kind === 'move' && current.facing !== undefined
        ? { facing: current.facing }
        : {}),
    };
  } else if (kind === 'switch') {
    next = {
      kind,
      ...(current.kind === 'switch' && current.stow !== undefined ? { stow: current.stow } : {}),
      ...(current.kind === 'switch' && current.draw !== undefined ? { draw: current.draw } : {}),
    };
  } else {
    next = { kind };
  }
  return setDraftOrder(draft, soldierId, index, next);
}

export function setMoveDestination(
  draft: PlanDraft,
  soldierId: string,
  index: 0 | 1,
  tile: TileId,
  path?: readonly TileId[],
  facing?: Direction,
): PlanDraft {
  return setDraftOrder(draft, soldierId, index, {
    kind: 'move',
    tile,
    ...(path !== undefined ? { path: [...path] } : {}),
    ...(facing !== undefined ? { facing } : {}),
  });
}

/** Default facing for a planned path: the direction of its final step. */
export function facingForPath(
  origin: TileId,
  path: readonly TileId[],
  fallback: Direction,
): Direction {
  if (path.length === 0) return fallback;
  const last = path[path.length - 1]!;
  const previous = path.length >= 2 ? path[path.length - 2]! : origin;
  return stepDirection(previous, last) ?? fallback;
}

function turnFacing(facing: Direction, delta: -1 | 1): Direction {
  return ((((facing + delta) % 6) + 6) % 6) as Direction;
}

function finalMoveIndex(pair: DraftPair): 0 | 1 | null {
  if (pair[1].kind === 'move') return 1;
  if (pair[0].kind === 'move') return 0;
  return null;
}

export interface PlannedFacing {
  /** Slot holding the final Move order, or null when there is no Move yet. */
  readonly index: 0 | 1 | null;
  /** Tile where the planned facing applies: Move destination, else own tile. */
  readonly tile: TileId;
  readonly facing: Direction;
  readonly hasMove: boolean;
}

/** The facing that will apply at the end of this soldier's last planned Move. */
export function plannedFacingFor(soldier: SoldierState, draft: PlanDraft): PlannedFacing {
  const pair = pairFor(draft, soldier.id);
  const index = finalMoveIndex(pair);
  if (index === null) {
    return { index: null, tile: soldier.tile, facing: soldier.facing, hasMove: false };
  }
  const order = pair[index]!;
  return {
    index,
    tile: order.tile ?? soldier.tile,
    facing: order.facing ?? soldier.facing,
    hasMove: true,
  };
}

/**
 * Rotate the final planned facing by one hex-side. An existing Move order is
 * updated in place; with no Move, a zero-step Move on the soldier's own tile
 * is written into an empty order slot (or the first slot when both are used).
 * When the first slot holds an Attack and the second is empty, the turn takes
 * the first slot and the Attack moves to the second so the turn aims it.
 */
export function rotateDraftFacing(
  draft: PlanDraft,
  soldier: SoldierState,
  delta: -1 | 1,
): PlanDraft {
  if (!soldier.alive) return draft;
  const capacity = orderCapacity(soldier);
  const pair = pairFor(draft, soldier.id);
  if (plannedMoveOrders(soldier, pair[0]) === 0) return draft;
  const index = finalMoveIndex(pair);
  if (index === null) {
    const turn: DraftOrder = {
      kind: 'move',
      tile: soldier.tile,
      path: [],
      facing: turnFacing(soldier.facing, delta),
    };
    if (capacity === 1) {
      // Only one order slot exists, so turning replaces whatever was planned.
      return setDraftOrder(draft, soldier.id, 0, turn);
    }
    const slot: 0 | 1 =
      pair[0].kind === 'breakFree'
        ? 1
        : pair[0].kind === 'unselected'
          ? 0
          : pair[1].kind === 'unselected'
            ? 1
            : 0;
    if (slot === 1 && pair[0].kind === 'attack') {
      return setDraftOrder(
        setDraftOrder(draft, soldier.id, 1, pair[0]),
        soldier.id,
        0,
        turn,
      );
    }
    return setDraftOrder(draft, soldier.id, slot, turn);
  }
  const current = pair[index]!;
  const tile = current.tile ?? soldier.tile;
  const facing = turnFacing(current.facing ?? soldier.facing, delta);
  // Turning a zero-step Move all the way back leaves the slot empty again.
  const zeroStep =
    tile === soldier.tile &&
    (current.path === undefined || current.path.length === 0);
  if (zeroStep && facing === soldier.facing) {
    return setDraftOrder(draft, soldier.id, index, DEFAULT_ORDER_DRAFT);
  }
  const next: DraftOrder = {
    ...current,
    kind: 'move',
    tile,
    ...(current.tile === undefined ? { path: [] } : {}),
    facing,
  };
  return setDraftOrder(draft, soldier.id, index, next);
}

export interface MoveLegPlan {
  readonly destination: TileId;
  readonly path?: readonly TileId[];
  readonly facing?: Direction;
}

function moveOrderFor(leg: MoveLegPlan): DraftOrder {
  return {
    kind: 'move',
    tile: leg.destination,
    ...(leg.path !== undefined ? { path: [...leg.path] } : {}),
    ...(leg.facing !== undefined ? { facing: leg.facing } : {}),
  };
}

/**
 * Write an auto-generated move plan from the board. One leg consumes one Move
 * order while preserving the other order when it is not a Move; two legs fill
 * both order slots (the first leg ends at the intermediate destination).
 */
export function applyMovePlan(
  draft: PlanDraft,
  soldierId: string,
  legs: readonly MoveLegPlan[],
  capacity: 1 | 2 = 2,
): PlanDraft {
  const pair = pairFor(draft, soldierId);
  if (capacity === 1) {
    const leg = legs[0];
    if (!leg) return draft;
    // A Punctured Organ soldier has one order slot: a Move replaces it.
    return { ...draft, [soldierId]: [moveOrderFor(leg), DEFAULT_ORDER_DRAFT] };
  }
  if (legs.length >= 2) {
    return {
      ...draft,
      [soldierId]: [moveOrderFor(legs[0]!), moveOrderFor(legs[1]!)],
    };
  }
  const leg = legs[0];
  if (!leg) return draft;
  const move = moveOrderFor(leg);
  // Break Free occupies the first slot; the Move after it belongs in the second.
  if (pair[0].kind === 'breakFree') {
    return { ...draft, [soldierId]: [pair[0], move] };
  }
  if (pair[1].kind === 'move' && pair[0].kind !== 'move') {
    return { ...draft, [soldierId]: [pair[0], move] };
  }
  if (pair[0].kind === 'move') {
    const second = pair[1].kind === 'move' ? DEFAULT_ORDER_DRAFT : pair[1];
    return { ...draft, [soldierId]: [move, second] };
  }
  if (pair[0].kind === 'unselected') {
    return { ...draft, [soldierId]: [move, pair[1]] };
  }
  if (pair[1].kind === 'unselected') {
    return { ...draft, [soldierId]: [pair[0], move] };
  }
  return { ...draft, [soldierId]: [move, pair[1]] };
}

export function setSwitchField(
  draft: PlanDraft,
  soldierId: string,
  index: 0 | 1,
  field: 'stow' | 'draw',
  uid: string | undefined,
): PlanDraft {
  const current = pairFor(draft, soldierId)[index];
  const base = current.kind === 'switch' ? current : { kind: 'switch' as const };
  const stow = field === 'stow' ? uid : base.stow;
  const draw = field === 'draw' ? uid : base.draw;
  const next: { kind: 'switch'; stow?: string; draw?: string } = { kind: 'switch' };
  if (stow !== undefined && stow !== '') next.stow = stow;
  if (draw !== undefined && draw !== '') next.draw = draw;
  return setDraftOrder(draft, soldierId, index, next);
}

export function draftToOrder(draft: DraftOrder): Order {
  switch (draft.kind) {
    case 'unselected':
      throw new Error('Cannot convert an unselected order into a plan order');
    case 'move':
      return {
        kind: 'move',
        tile: draft.tile ?? 0,
        ...(draft.path !== undefined ? { path: [...draft.path] } : {}),
        ...(draft.facing !== undefined ? { facing: draft.facing } : {}),
      };
    case 'attack':
      return { kind: 'attack' };
    case 'grapple':
      return { kind: 'grapple' };
    case 'breakFree':
      return { kind: 'breakFree' };
    case 'switch': {
      const order: { kind: 'switch'; stow?: string; draw?: string } = { kind: 'switch' };
      if (draft.stow !== undefined) order.stow = draft.stow;
      if (draft.draw !== undefined) order.draw = draft.draw;
      return order;
    }
    case 'loot':
      return { kind: 'loot' };
    case 'give':
      return { kind: 'give' };
  }
}

export function draftPairToOrders(pair: DraftPair): [Order, Order] {
  return [draftToOrder(pair[0]), draftToOrder(pair[1])];
}

export function draftToPlan(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
  stances: StanceDraft = createStanceDraft(state, player),
): OrderPlan {
  const plan: Record<string, { orders: readonly Order[]; stance: Stance }> = {};
  for (const soldier of livingSoldiers(state, player)) {
    const pair = pairFor(draft, soldier.id);
    plan[soldier.id] = {
      orders:
        orderCapacity(soldier) === 1
          ? [draftToOrder(pair[0])]
          : draftPairToOrders(pair),
      stance: cloneStance(stances[soldier.id] ?? soldier.stance),
    };
  }
  return plan;
}

export type DraftErrorPair = readonly [string | null, string | null];

export interface PlanValidation {
  readonly valid: boolean;
  readonly errors: Readonly<Record<string, DraftErrorPair>>;
}

/** Live validation for the planning panel: one error slot per written order. */
export function validateDraft(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
  stances: StanceDraft = createStanceDraft(state, player),
): PlanValidation {
  const errors: Record<string, DraftErrorPair> = {};
  let valid = true;
  const plannedMoves: { readonly soldierId: string; readonly slot: 0 | 1; readonly tile: TileId }[] =
    [];

  for (const soldier of livingSoldiers(state, player)) {
    const pair = pairFor(draft, soldier.id);
    const capacity = orderCapacity(soldier);
    const firstOrder = pair[0].kind === 'unselected' ? null : draftToOrder(pair[0]);
    const secondOrder =
      capacity === 2 && pair[1].kind !== 'unselected' ? draftToOrder(pair[1]) : null;
    let first =
      firstOrder === null
        ? 'Choose an order.'
        : validateOrder(firstOrder, soldier, { slot: 0 });
    let second: string | null =
      capacity === 2
        ? secondOrder === null
          ? 'Choose an order.'
          : validateOrder(secondOrder, soldier, {
              slot: 1,
              ...(firstOrder !== null ? { firstOrder } : {}),
            })
        : null;
    if (capacity === 2 && first === null && second === null && firstOrder && secondOrder) {
      const combined = validateOrders([firstOrder, secondOrder], soldier);
      if (combined !== null) first = combined;
    }
    if (first === null && (capacity === 1 || second === null)) {
      const stanceError = validateStance(stances[soldier.id] ?? soldier.stance, soldier);
      if (stanceError !== null) first = stanceError;
    }
    if (first !== null || second !== null) valid = false;
    errors[soldier.id] = [first, second];
    const destination =
      capacity === 1
        ? pair[0].kind === 'move' && pair[0].tile !== undefined
          ? { index: 0 as const, tile: pair[0].tile }
          : null
        : plannedDestinationOf(pair);
    if (destination !== null && isTile(destination.tile)) {
      plannedMoves.push({
        soldierId: soldier.id,
        slot: destination.index,
        tile: destination.tile,
      });
    }
  }

  // D63: a destination tile can belong to only one soldier's planned Move.
  const movesByTile = new Map<TileId, (typeof plannedMoves)[number][]>();
  for (const entry of plannedMoves) {
    const group = movesByTile.get(entry.tile);
    if (group) group.push(entry);
    else movesByTile.set(entry.tile, [entry]);
  }
  for (const [tile, group] of movesByTile) {
    const soldierIds = new Set(group.map((entry) => entry.soldierId));
    if (soldierIds.size < 2) continue;
    for (const entry of group) {
      const current = errors[entry.soldierId]!;
      if (current[entry.slot] !== null) continue;
      const next: [string | null, string | null] = [current[0], current[1]];
      next[entry.slot] = `Move destination ${tile} is already planned by another soldier`;
      errors[entry.soldierId] = next;
      valid = false;
    }
  }

  return { valid, errors };
}

/** Pre-flight validation matching `setOrders` before submitting a plan. */
export function validateOrderPlan(
  state: GameState,
  player: PlayerId,
  plan: OrderPlan,
): string | null {
  const mine = livingSoldiers(state, player);
  const ids = new Set(mine.map((soldier) => soldier.id));
  for (const key of Object.keys(plan)) {
    if (!ids.has(key)) {
      return `Unknown or dead soldier ${key} for Player ${player + 1}`;
    }
  }
  const entries: { readonly soldierId: string; readonly orders: readonly Order[] }[] = [];
  for (const soldier of mine) {
    const entry = plan[soldier.id];
    if (!entry) {
      return `Missing orders for ${soldier.id}`;
    }
    const error = validateOrders(entry.orders, soldier);
    if (error) {
      return `${soldier.id}: ${error}`;
    }
    const stanceError = validateStance(entry.stance ?? soldier.stance, soldier);
    if (stanceError) {
      return `${soldier.id}: ${stanceError}`;
    }
    entries.push({ soldierId: soldier.id, orders: entry.orders });
  }
  return validateDistinctMoveDestinations(entries);
}
