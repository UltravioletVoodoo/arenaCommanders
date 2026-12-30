import { describe, expect, it } from 'vitest';
import {
  NORTH,
  SOUTH,
  applyGiveDecision,
  applyGrappleDecision,
  applyLootDecision,
  applyReceiveGiveDecision,
  canSee,
  makeTool,
  makeWeapon,
  neighbours,
  soldierById,
  stepExecuteOrder,
  stepGiveOrder,
  stepGrappleOrder,
  stepLootOrder,
  type GameState,
  type GiveOption,
  type GrappleOption,
  type LootOption,
  type Order,
} from '../src/index';
import { blankGame, newGame, place } from './helpers';

function execute(state: GameState, soldierId: string, order: Order): void {
  stepExecuteOrder(state, { kind: 'executeOrder', soldierId, order, stage: 'init' });
}

function giveTask(soldierId: string, stage: 'choose' | 'receive' = 'choose', extra = {}) {
  return { kind: 'giveOrder' as const, soldierId, stage, ...extra };
}

describe('order dispatch and simple orders', () => {
  it('ignores orders for dead soldiers and pushes tasks for each live order', () => {
    const state = blankGame();
    const dead = place(state, 'p1-s1', 11);
    dead.alive = false;
    execute(state, dead.id, { kind: 'attack' });
    expect(state.stack).toHaveLength(0);

    const live = place(state, 'p1-s2', 5);
    execute(state, live.id, { kind: 'attack' });
    expect(state.stack[0]?.kind).toBe('attackOrder');
    state.stack = [];
    execute(state, live.id, { kind: 'grapple' });
    expect(state.stack[0]?.kind).toBe('grappleOrder');
    state.stack = [];
    execute(state, live.id, { kind: 'loot' });
    expect(state.stack[0]?.kind).toBe('lootOrder');
    state.stack = [];
    execute(state, live.id, { kind: 'give' });
    expect(state.stack[0]?.kind).toBe('giveOrder');
  });

  it('builds Move tasks with defaults and with committed path/facing', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 5, { facing: SOUTH });
    execute(state, soldier.id, { kind: 'move', tile: 10 });
    const task = state.stack[0]!;
    expect(task).toMatchObject({
      kind: 'move',
      soldierId: soldier.id,
      destination: 10,
      facing: SOUTH,
      steps: [],
      index: 0,
      nextTile: null,
    });

    state.stack = [];
    execute(state, soldier.id, { kind: 'move', tile: 10, path: [10], facing: NORTH });
    expect(state.stack[0]).toMatchObject({ facing: NORTH, steps: [10] });
  });

  it('breaks melee grapples as well as bolas grapples', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, {
      grapple: { kind: 'melee', grapplerId: 'p2-s1' },
    });
    execute(state, soldier.id, { kind: 'breakFree' });
    expect(soldier.grapple).toBeNull();
    expect(state.events.at(-1)).toMatchObject({ type: 'brokeFree', soldierId: soldier.id, notable: true });

    // A bolas release drops the bolas on the tile.
    const bolas = makeTool('b', 'bolas');
    soldier.grapple = { kind: 'bolas', bolas };
    execute(state, soldier.id, { kind: 'breakFree' });
    expect(state.groundItems).toContainEqual({ tile: 11, item: bolas });
  });

  it('reports every Switch Equipment failure path', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, {
      held: [makeWeapon('a', 'axe'), makeTool('s', 'shield')],
      stowed: [makeWeapon('d', 'dagger')],
    });
    // No stow/draw targets is a wasted order.
    execute(state, soldier.id, { kind: 'switch' });
    expect(state.events.at(-1)).toMatchObject({ type: 'orderWasted', soldierId: soldier.id });
    expect(state.events.at(-1)?.text).toContain('switches nothing');

    // Missing held item fails once without also logging a wasted order.
    const beforeStowFailure = state.events.length;
    execute(state, soldier.id, { kind: 'switch', stow: 'ghost' });
    expect(state.events.length).toBe(beforeStowFailure + 1);
    expect(state.events.at(-1)).toMatchObject({ type: 'switchFailed' });
    expect(state.events.at(-1)?.text).toContain('cannot stow an item they no longer hold');

    // Missing stowed item cannot be drawn.
    execute(state, soldier.id, { kind: 'switch', draw: 'ghost' });
    expect(state.events.at(-1)).toMatchObject({ type: 'switchFailed' });
    expect(state.events.at(-1)?.text).toContain('cannot draw an item that is not stowed');

    // Drawing into full hands fails.
    execute(state, soldier.id, { kind: 'switch', draw: 'd' });
    expect(state.events.at(-1)).toMatchObject({ type: 'switchFailed' });
    expect(state.events.at(-1)?.text).toContain('does not have the hands free to draw');

    // Stowing succeeds even when the draw half of the same order fails; one event reports both.
    const beforePartialSwitch = state.events.length;
    execute(state, soldier.id, { kind: 'switch', stow: 'a', draw: 'ghost' });
    expect(state.events.length).toBe(beforePartialSwitch + 1);
    expect(state.events.at(-1)).toMatchObject({ type: 'switchEquipment' });
    expect(state.events.at(-1)?.text).toContain('draw failed');
    expect(state.events.at(-1)?.text).toContain('(stows)');
    expect(soldier.stowed.some((item) => item.uid === 'a')).toBe(true);

    // Now with one hand free, draw succeeds.
    execute(state, soldier.id, { kind: 'switch', draw: 'a' });
    expect(state.events.at(-1)).toMatchObject({ type: 'switchEquipment' });
    expect(state.events.at(-1)?.text).toContain('(draws)');
    expect(soldier.held.some((item) => item.uid === 'a')).toBe(true);
  });
});

describe('grapple order execution', () => {
  it('wastes a grapple with no options and prompts when several are legal', () => {
    const state = newGame();
    for (const soldier of state.soldiers) soldier.alive = false;
    const soldier = wonder(state, 'p1-s1', 11, NORTH);
    soldier.held = [];
    stepGrappleOrder(state, { kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' });
    expect(state.events.at(-1)).toMatchObject({ type: 'orderWasted' });
    expect(state.events.at(-1)?.text).toContain('has no legal grapple');

    const visible = neighbours(11).filter((tile) => canSee(11, NORTH, tile));
    expect(visible.length).toBeGreaterThanOrEqual(2);
    const enemy1 = place(state, 'p2-s1', visible[0]!);
    const enemy2 = place(state, 'p2-s2', visible[1]!);
    enemy1.alive = true;
    enemy2.alive = true;
    state.events = [];
    state.stack = [{ kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' }];
    stepGrappleOrder(state, { kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' });
    expect(state.pending?.kind).toBe('grapple');
    expect(state.pending && state.pending.kind === 'grapple' ? state.pending.options : []).toHaveLength(2);
  });

  it('validates grapple decisions and applies melee and bolas choices', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, { held: [makeTool('b', 'bolas')] });
    const enemy = place(state, 'p2-s1', 12);

    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    expect(() =>
      applyGrappleDecision(
        state,
        { kind: 'grapple', chooser: 0, soldierId: soldier.id, options: [] },
        { kind: 'grapple', optionId: 'x' },
      ),
    ).toThrow(/without a pending Grapple order/);

    state.stack = [{ kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' }];
    expect(() =>
      applyGrappleDecision(
        state,
        { kind: 'grapple', chooser: 0, soldierId: soldier.id, options: [] },
        { kind: 'grapple', optionId: 'missing' },
      ),
    ).toThrow(/Unknown grapple option/);

    // A bolas option whose held item has vanished throws.
    const ghost: GrappleOption = {
      id: 'ghost',
      label: 'Ghost bolas',
      mode: 'bolas',
      targetId: enemy.id,
      blockerVariants: [],
      itemUid: 'absent',
    };
    expect(() =>
      applyGrappleDecision(
        state,
        { kind: 'grapple', chooser: 0, soldierId: soldier.id, options: [ghost] },
        { kind: 'grapple', optionId: 'ghost' },
      ),
    ).toThrow(/Bolas option has no held bolas/);

    // Melee choice applies a melee grapple.
    state.stack = [{ kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' }];
    const melee: GrappleOption = {
      id: 'melee',
      label: 'Melee',
      mode: 'melee',
      targetId: enemy.id,
      blockerVariants: [],
    };
    applyGrappleDecision(
      state,
      { kind: 'grapple', chooser: 0, soldierId: soldier.id, options: [melee] },
      { kind: 'grapple', optionId: 'melee' },
    );
    expect(enemy.grapple).toEqual({ kind: 'melee', grapplerId: soldier.id });

    // Bolas choice consumes the held bolas and pushes a throw task.
    state.stack = [{ kind: 'grappleOrder', soldierId: soldier.id, stage: 'choose' }];
    const bolas: GrappleOption = {
      id: 'bolas',
      label: 'Bolas',
      mode: 'bolas',
      targetId: enemy.id,
      blockerVariants: [],
      itemUid: 'b',
    };
    applyGrappleDecision(
      state,
      { kind: 'grapple', chooser: 0, soldierId: soldier.id, options: [bolas] },
      { kind: 'grapple', optionId: 'bolas' },
    );
    expect(state.stack[0]?.kind).toBe('bolasThrow');
    expect(soldier.held).toHaveLength(0);
  });
});

describe('loot order execution', () => {
  it('wastes a loot with nothing adjacent, then prompts with several options', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, { facing: NORTH });
    stepLootOrder(state, { kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' });
    expect(state.events.at(-1)).toMatchObject({ type: 'orderWasted' });
    expect(state.events.at(-1)?.text).toContain('nothing to loot');

    const tile = neighbours(11).find((t) => canSee(11, NORTH, t))!;
    state.groundItems.push(
      { tile, item: makeWeapon('g1', 'dagger') },
      { tile, item: makeWeapon('g2', 'axe') },
    );
    stepLootOrder(state, { kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' });
    expect(state.pending?.kind).toBe('loot');
  });

  it('handles empty ammo, missing loot and decision validation', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11);
    const corpse = place(state, 'p2-s1', 12);
    corpse.alive = false;
    corpse.ammo = { arrow: 0, bullet: 0 };
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];

    const ammoOption = (id: string): LootOption => ({
      id,
      label: 'Ammo',
      targetTile: 12,
      source: { kind: 'corpseAmmo', corpseId: corpse.id, ammo: 'arrow' },
      place: 'ammo',
    });
    applyLootDecision(
      state,
      { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [ammoOption('empty')] },
      { kind: 'loot', optionId: 'empty' },
    );
    expect(state.events.at(-1)?.text).toContain('No ammunition left to loot');

    // Missing corpse item.
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    const missingCorpseItem: LootOption = {
      id: 'missing-corpse',
      label: 'Missing',
      targetTile: 12,
      source: { kind: 'corpseItem', corpseId: corpse.id, itemUid: 'nope' },
      place: 'draw',
    };
    applyLootDecision(
      state,
      { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [missingCorpseItem] },
      { kind: 'loot', optionId: 'missing-corpse' },
    );
    expect(state.events.at(-1)?.text).toContain('Nothing left to loot');

    // Missing ground item.
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    const missingGround: LootOption = {
      id: 'missing-ground',
      label: 'Missing ground',
      targetTile: 12,
      source: { kind: 'groundItem', itemUid: 'nope' },
      place: 'stow',
    };
    applyLootDecision(
      state,
      { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [missingGround] },
      { kind: 'loot', optionId: 'missing-ground' },
    );
    expect(state.events.at(-1)?.text).toContain('Nothing left to loot');

    // Wrong task and unknown option throw.
    state.stack = [{ kind: 'giveOrder', soldierId: soldier.id, stage: 'choose' }];
    expect(() =>
      applyLootDecision(
        state,
        { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [] },
        { kind: 'loot', optionId: 'x' },
      ),
    ).toThrow(/without a pending Loot order/);
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    expect(() =>
      applyLootDecision(
        state,
        { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [] },
        { kind: 'loot', optionId: 'x' },
      ),
    ).toThrow(/Unknown loot option/);

    // Successful corpse ammo loot transfers everything.
    corpse.ammo.arrow = 4;
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    applyLootDecision(
      state,
      { kind: 'loot', chooser: 0, soldierId: soldier.id, options: [ammoOption('ammo')] },
      { kind: 'loot', optionId: 'ammo' },
    );
    expect(soldier.ammo.arrow).toBe(4);
    expect(corpse.ammo.arrow).toBe(0);
    expect(state.events.at(-1)).toMatchObject({ type: 'looted', ammo: 'arrow', amount: 4 });

    // Successful ground item loot with stow and draw.
    state.groundItems.push({ tile: 11, item: makeWeapon('g', 'dagger') });
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    applyLootDecision(
      state,
      {
        kind: 'loot',
        chooser: 0,
        soldierId: soldier.id,
        options: [
          {
            id: 'ground',
            label: 'Ground',
            targetTile: 11,
            source: { kind: 'groundItem', itemUid: 'g' },
            place: 'stow',
          },
        ],
      },
      { kind: 'loot', optionId: 'ground' },
    );
    expect(soldier.stowed.some((item) => item.uid === 'g')).toBe(true);
    expect(state.events.at(-1)).toMatchObject({ type: 'looted', placed: 'stow' });

    state.groundItems.push({ tile: 11, item: makeWeapon('g2', 'axe') });
    state.stack = [{ kind: 'lootOrder', soldierId: soldier.id, stage: 'choose' }];
    applyLootDecision(
      state,
      {
        kind: 'loot',
        chooser: 0,
        soldierId: soldier.id,
        options: [
          {
            id: 'ground2',
            label: 'Ground',
            targetTile: 11,
            source: { kind: 'groundItem', itemUid: 'g2' },
            place: 'draw',
          },
        ],
      },
      { kind: 'loot', optionId: 'ground2' },
    );
    expect(soldier.held.some((item) => item.uid === 'g2')).toBe(true);
    expect(state.events.at(-1)).toMatchObject({ type: 'looted', placed: 'draw' });
  });
});

describe('give order execution', () => {
  it('wastes a give with no options and prompts for a multi-round ammo gift', () => {
    const state = blankGame();
    const soldier = place(state, 'p1-s1', 11, { facing: NORTH });
    stepGiveOrder(state, giveTask(soldier.id));
    expect(state.events.at(-1)).toMatchObject({ type: 'orderWasted' });
    expect(state.events.at(-1)?.text).toContain('has nothing to give');

    const tile = neighbours(11).find((t) => canSee(11, NORTH, t))!;
    const ally = place(state, 'p1-s2', tile);
    ally.alive = true;
    soldier.ammo = { arrow: 5, bullet: 0 };
    state.events = [];
    stepGiveOrder(state, giveTask(soldier.id));
    expect(state.pending?.kind).toBe('give');
    expect(state.pending && state.pending.kind === 'give' ? state.pending.options : []).toHaveLength(1);

    // Stage receive is a no-op.
    state.pending = null;
    const before = state.events.length;
    stepGiveOrder(state, giveTask(soldier.id, 'receive'));
    expect(state.events.length).toBe(before);
  });

  it('validates give decisions and handles dead, empty, missing and non-item options', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 11, { ammo: { arrow: 0, bullet: 0 } });
    const receiver = place(state, 'p1-s2', 5);
    receiver.alive = false;

    const ammoOption: GiveOption = {
      id: 'ammo',
      label: 'Give arrows',
      targetId: receiver.id,
      itemUid: null,
      ammo: { type: 'arrow', max: 5 },
    };

    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'receive' }];
    expect(() =>
      applyGiveDecision(
        state,
        { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
        { kind: 'give', optionId: 'ammo' },
      ),
    ).toThrow(/without a pending Give order/);

    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    expect(() =>
      applyGiveDecision(
        state,
        { kind: 'give', chooser: 0, soldierId: giver.id, options: [] },
        { kind: 'give', optionId: 'missing' },
      ),
    ).toThrow(/Unknown give option/);

    for (const amount of [0, 6, 1.5]) {
      expect(() =>
        applyGiveDecision(
          state,
          { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
          { kind: 'give', optionId: 'ammo', amount },
        ),
      ).toThrow(/Illegal give amount/);
    }

    // A dead receiver wastes the transfer.
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
      { kind: 'give', optionId: 'ammo', amount: 2 },
    );
    expect(state.events.at(-1)).toMatchObject({ type: 'orderWasted' });
    expect(state.events.at(-1)?.text).toContain('no longer there to receive');

    // Living receiver with no ammo to move silently does nothing.
    receiver.alive = true;
    const eventsBefore = state.events.length;
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
      { kind: 'give', optionId: 'ammo', amount: 2 },
    );
    expect(state.events.length).toBe(eventsBefore);

    // A malformed option with no item and no ammo is ignored.
    const emptyOption: GiveOption = {
      id: 'empty',
      label: 'Nothing',
      targetId: receiver.id,
      itemUid: null,
      ammo: null,
    };
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [emptyOption] },
      { kind: 'give', optionId: 'empty' },
    );
    expect(state.events.length).toBe(eventsBefore);

    // A stale item option reports the item is gone.
    const staleOption: GiveOption = {
      id: 'stale',
      label: 'Ghost',
      targetId: receiver.id,
      itemUid: 'ghost',
      ammo: null,
    };
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [staleOption] },
      { kind: 'give', optionId: 'stale' },
    );
    expect(state.events.at(-1)?.text).toContain('no longer has that item');

    // Ammo with default amount moves min(max, available).
    giver.ammo.arrow = 5;
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
      { kind: 'give', optionId: 'ammo' },
    );
    expect(receiver.ammo.arrow).toBe(5);
    expect(giver.ammo.arrow).toBe(0);
    expect(state.events.at(-1)).toMatchObject({ type: 'gave', ammo: 'arrow', amount: 5 });

    // Partial amount uses the requested quantity.
    giver.ammo.arrow = 5;
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [ammoOption] },
      { kind: 'give', optionId: 'ammo', amount: 2 },
    );
    expect(receiver.ammo.arrow).toBe(7);
    expect(giver.ammo.arrow).toBe(3);
  });

  it('transfers items into a stow or a receive prompt and validates receive decisions', () => {
    const state = blankGame();
    const giver = place(state, 'p1-s1', 11, {
      held: [makeWeapon('ls', 'longsword'), makeWeapon('dg', 'dagger')],
    });
    const receiver = place(state, 'p1-s2', 5, { held: [makeWeapon('ax', 'axe'), makeWeapon('sp', 'spear')] });
    const daggerOption: GiveOption = {
      id: 'dagger',
      label: 'Give dagger',
      targetId: receiver.id,
      itemUid: 'dg',
      ammo: null,
    };

    // Full hands: the item is stowed automatically.
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [daggerOption] },
      { kind: 'give', optionId: 'dagger' },
    );
    expect(receiver.stowed.some((item) => item.uid === 'dg')).toBe(true);
    expect(state.events.at(-1)).toMatchObject({ type: 'gave', placed: 'stow' });

    // Free hands: prompts the receiver to choose stow or draw.
    receiver.held = [];
    giver.stowed.push(makeWeapon('sw', 'longsword'));
    const swordOption: GiveOption = {
      id: 'sword',
      label: 'Give sword',
      targetId: receiver.id,
      itemUid: 'sw',
      ammo: null,
    };
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    applyGiveDecision(
      state,
      { kind: 'give', chooser: 0, soldierId: giver.id, options: [swordOption] },
      { kind: 'give', optionId: 'sword' },
    );
    expect(state.pending).toMatchObject({ kind: 'receiveGive', options: ['stow', 'draw'] });
    expect(state.stack[0]).toMatchObject({ kind: 'giveOrder', stage: 'receive' });

    const pendingReceive = state.pending as Extract<GameState['pending'], { kind: 'receiveGive' }>;
    // Wrong task stage throws.
    const savedTask = state.stack[0]!;
    state.stack = [{ kind: 'giveOrder', soldierId: giver.id, stage: 'choose' }];
    expect(() =>
      applyReceiveGiveDecision(state, pendingReceive, { kind: 'receiveGive', choice: 'stow' }),
    ).toThrow(/without a pending transfer/);

    state.stack = [savedTask];
    expect(() =>
      applyReceiveGiveDecision(
        state,
        { ...pendingReceive, options: ['draw'] },
        { kind: 'receiveGive', choice: 'stow' },
      ),
    ).toThrow(/Illegal Give choice/);

    // Receiver killed before choosing: the item drops on the ground.
    receiver.alive = false;
    applyReceiveGiveDecision(state, pendingReceive, { kind: 'receiveGive', choice: 'stow' });
    expect(state.groundItems.some((g) => g.item.uid === 'sw' && g.tile === receiver.tile)).toBe(true);
    expect(state.events.at(-1)).toMatchObject({ type: 'gave', placed: 'ground' });

    // A live receiver draws the item.
    const state2 = blankGame();
    const giver2 = place(state2, 'p1-s1', 11, { held: [makeWeapon('sw2', 'longsword')] });
    const receiver2 = place(state2, 'p1-s2', 5, { held: [] });
    state2.stack = [{ kind: 'giveOrder', soldierId: giver2.id, stage: 'choose' }];
    applyGiveDecision(
      state2,
      {
        kind: 'give',
        chooser: 0,
        soldierId: giver2.id,
        options: [
          { id: 'sw', label: 'Sword', targetId: receiver2.id, itemUid: 'sw2', ammo: null },
        ],
      },
      { kind: 'give', optionId: 'sw' },
    );
    const pending2 = state2.pending as Extract<GameState['pending'], { kind: 'receiveGive' }>;
    applyReceiveGiveDecision(state2, pending2, { kind: 'receiveGive', choice: 'draw' });
    expect(receiver2.held.some((item) => item.uid === 'sw2')).toBe(true);
    expect(state2.events.at(-1)).toMatchObject({ type: 'gave', placed: 'draw' });
  });
});

function wonder(state: GameState, id: string, tile: number, facing: typeof NORTH): ReturnType<typeof soldierById> {
  const soldier = place(state, id, tile, { facing });
  soldier.alive = true;
  return soldier;
}
