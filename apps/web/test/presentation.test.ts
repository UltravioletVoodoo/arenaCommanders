import { describe, expect, it } from 'vitest';
import {
  ORDER_KINDS,
  ORDER_LABELS,
  createGame,
  makeTool,
  makeWeapon,
  type GameEvent,
  type Order,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import {
  DIRECTION_LABELS,
  describeOrder,
  directionLabel,
  eventText,
  hideTileNumbers,
  itemNameForUid,
  soldierPromptLabel,
  soldierShortLabel,
} from '../src/match/presentation';

function baseState() {
  return createGame(makeSetups('men-at-arms', 'archers'), 7);
}

describe('presentation helpers', () => {
  it('strips tile numbers from player-facing text', () => {
    expect(hideTileNumbers('Move to tile 12')).toBe('Move to a tile');
    expect(hideTileNumbers('lands on tile 4')).toBe('lands on a tile');
    expect(hideTileNumbers('path runs through tiles 3, 4 and 5')).toBe('path runs through a tile');
    expect(hideTileNumbers('tile 7-9 are watched')).toBe('a tile are watched');
    expect(hideTileNumbers('No numbers here')).toBe('No numbers here');
  });

  it('resolves item names from held or stowed gear', () => {
    const held = makeWeapon('w1', 'longsword');
    const stowed = makeTool('t1', 'shield');
    const holder = { held: [held], stowed: [stowed] };
    expect(itemNameForUid(holder, 'w1')).toBe('Longsword');
    expect(itemNameForUid(holder, 't1')).toBe('Shield');
    expect(itemNameForUid(holder, 'missing')).toBeNull();
    expect(itemNameForUid(undefined, 'w1')).toBeNull();
  });

  it('describes every order kind without exposing uids', () => {
    const holder = {
      held: [makeWeapon('w1', 'axe')],
      stowed: [makeTool('t1', 'shield')],
    };
    expect(describeOrder({ kind: 'move', tile: 12 }, holder)).toBe('Move');
    expect(describeOrder({ kind: 'switch', stow: 'w1' }, holder)).toBe(
      'Switch Equipment (stow Axe)',
    );
    expect(describeOrder({ kind: 'switch', draw: 't1' }, holder)).toBe(
      'Switch Equipment (draw Shield)',
    );
    expect(describeOrder({ kind: 'switch', stow: 'w1', draw: 't1' }, holder)).toBe(
      'Switch Equipment (stow Axe, draw Shield)',
    );
    expect(describeOrder({ kind: 'switch', stow: 'unknown' }, holder)).toBe(
      'Switch Equipment (stow item)',
    );
    expect(describeOrder({ kind: 'switch' }, holder)).toBe('Switch Equipment');
    expect(describeOrder({ kind: 'switch', stow: 'w1' })).toBe(
      'Switch Equipment (stow item)',
    );
    for (const kind of ORDER_KINDS) {
      if (kind === 'move' || kind === 'switch') continue;
      expect(describeOrder({ kind } as Order, holder)).toBe(ORDER_LABELS[kind]);
    }
  });

  it('formats events with clean text and revealed seeds', () => {
    const state = baseState();
    const soldier = state.soldiers[0]!;
    soldier.orders = [{ kind: 'switch', stow: soldier.held[0]!.uid }, { kind: 'attack' }];
    const revealed: GameEvent = {
      type: 'ordersRevealed',
      soldierId: soldier.id,
      orders: ['Switch Equipment (stow uid-secret)', 'Attack'],
      text: `${soldier.name}: Switch Equipment to tile 5`,
    };
    const text = eventText(revealed, state);
    expect(text).toBe(`Player 1 ${soldier.name}: Switch Equipment (stow Longsword), then Attack`);
    expect(text).not.toContain('tile');

    expect(
      eventText({ type: 'ordersRevealed', text: 'Move to tile 9' }, state),
    ).toBe('Move to a tile');
    const noOrders = baseState();
    noOrders.soldiers[0]!.orders = null;
    expect(eventText(revealed, noOrders)).toBe(`${soldier.name}: Switch Equipment to a tile`);

    // After round end orders are cleared: raw engine uids still resolve to names.
    const ended = baseState();
    ended.soldiers[0]!.orders = null;
    ended.groundItems.push({ tile: 12, item: makeWeapon('p1-s1-h9', 'axe') });
    expect(
      eventText(
        {
          type: 'ordersRevealed',
          soldierId: ended.soldiers[0]!.id,
          text: `${ended.soldiers[0]!.name}: Switch Equipment (stow p1-s1-h1, draw p1-s1-h9), then Switch Equipment (draw p9-s9-h9) on tile 5`,
        },
        ended,
      ),
    ).toBe(
      `${ended.soldiers[0]!.name}: Switch Equipment (stow Longsword, draw Axe), then Switch Equipment (draw item) on a tile`,
    );

    expect(eventText({ type: 'seedRevealed', value: 42, text: 'Round 1 begins' })).toBe(
      'Round 1 begins (seed 42)',
    );
    expect(eventText({ type: 'customThing' })).toBe('Custom thing');
    expect(eventText({ type: 'grappled', text: 'A grapples B' })).toBe('A grapples B');
    expect(eventText({ type: 'seedRevealed', text: 'No value' })).toBe('No value');
  });

  it('labels directions and soldiers', () => {
    expect(directionLabel(0)).toBe('North');
    expect(directionLabel(3)).toBe('South');
    expect(DIRECTION_LABELS[5]).toBe('North-west');
    const state = baseState();
    const soldier = state.soldiers[0]!;
    expect(soldierShortLabel(soldier)).toBe(`Player 1 ${soldier.name}`);
    expect(soldierShortLabel({ owner: 1, index: 2, name: '' })).toBe('Player 2 Soldier 3');
    expect(soldierPromptLabel(state, soldier.id)).toContain(soldier.name);
    expect(soldierPromptLabel(state, soldier.id)).toContain('Longsword + Shield');
    expect(soldierPromptLabel(state, 'missing-id')).toBe('missing-id');
    soldier.held = [];
    expect(soldierPromptLabel(state, soldier.id)).toContain('unarmed');
  });
});
