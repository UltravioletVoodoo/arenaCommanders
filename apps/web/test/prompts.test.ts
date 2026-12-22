import { describe, expect, it } from 'vitest';
import {
  createGame,
  type AttackOption,
  type Decision,
  type Prompt,
} from '@arena/engine';
import { makeSetups } from '../src/match/presets';
import { presentPrompt } from '../src/match/prompts';

function setup() {
  const state = createGame(makeSetups('men-at-arms', 'archers'), 11);
  const a = state.soldiers[0]!;
  const b = state.soldiers[1]!;
  const enemy = state.soldiers[4]!;
  return { state, a, b, enemy };
}

function attackOption(id: string, label: string): AttackOption {
  return {
    id,
    label,
    weaponUid: 'w1',
    profile: {} as unknown as AttackOption['profile'],
    targets: [],
    blockers: [],
  };
}

describe('prompt presenter', () => {
  it('presents activation and chooseOrder prompts', () => {
    const { state, a, b } = setup();
    const activation: Prompt = { kind: 'activation', chooser: 0, options: [a.id, b.id] };
    const act = presentPrompt(state, activation);
    expect(act.title).toContain('Player 1');
    expect(act.choices.map((c) => c.decision)).toEqual([
      { kind: 'activation', soldierId: a.id },
      { kind: 'activation', soldierId: b.id },
    ]);
    expect(act.choices[0]?.label).toContain('Soldier A');

    a.orders = [{ kind: 'attack' }, { kind: 'doNothing' }];
    const choose: Prompt = {
      kind: 'chooseOrder',
      chooser: 0,
      soldierId: a.id,
      options: [0, 1],
    };
    const chosen = presentPrompt(state, choose);
    expect(chosen.choices.map((c) => c.label)).toEqual(['Attack', 'Do Nothing']);
    expect(chosen.choices.map((c) => c.decision)).toEqual([
      { kind: 'chooseOrder', orderIndex: 0 },
      { kind: 'chooseOrder', orderIndex: 1 },
    ]);
    expect(chosen.detail).toContain('Punctured Organ');

    b.orders = null;
    const empty = presentPrompt(state, {
      kind: 'chooseOrder',
      chooser: 0,
      soldierId: b.id,
      options: [0, 1],
    });
    expect(empty.choices.map((c) => c.label)).toEqual(['Order 1', 'Order 2']);
  });

  it('presents beforeOrder and stopBleeding prompts', () => {
    const { state, a } = setup();
    const order = { kind: 'switch' as const, stow: a.held[0]!.uid };
    const prompt: Prompt = {
      kind: 'beforeOrder',
      chooser: 0,
      soldierId: a.id,
      orderIndex: 0,
      order,
      options: ['continue', 'halt', 'stopBleeding'],
    };
    const view = presentPrompt(state, prompt);
    expect(view.title).toContain('Order 1');
    expect(view.detail).toBe('Switch Equipment (stow Longsword)');
    expect(view.choices.map((c) => c.label)).toEqual([
      'Execute the order',
      'Halt (skip this order, spend reaction)',
      'Stop bleeding (spend reaction)',
    ]);
    expect(view.choices.map((c) => c.decision)).toEqual([
      { kind: 'beforeOrder', choice: 'continue' },
      { kind: 'beforeOrder', choice: 'halt' },
      { kind: 'beforeOrder', choice: 'stopBleeding' },
    ]);

    const bleed: Prompt = { kind: 'stopBleeding', chooser: 0, soldierId: a.id };
    const bleedView = presentPrompt(state, bleed);
    expect(bleedView.title).toContain('Stop bleeding?');
    expect(bleedView.choices.map((c) => c.decision)).toEqual([
      { kind: 'stopBleeding', use: true },
      { kind: 'stopBleeding', use: false },
    ]);
  });

  it('labels every path shape and returns copies of step lists', () => {
    const { state, a } = setup();
    const steps0 = [10];
    const prompt: Prompt = {
      kind: 'path',
      chooser: 0,
      soldierId: a.id,
      destination: 12,
      options: [
        { id: 'p1', steps: [], endTile: 12, distanceToDestination: 0 },
        { id: 'p2', steps: steps0, endTile: 12, distanceToDestination: 0 },
        { id: 'p3', steps: [10, 11], endTile: 12, distanceToDestination: 3 },
        { id: 'p4', steps: [10], endTile: 11, distanceToDestination: 1 },
        { id: 'p5', steps: [], endTile: 12, distanceToDestination: 2 },
      ],
    };
    const view = presentPrompt(state, prompt);
    expect(view.choices.map((c) => c.label)).toEqual([
      'Route 1: stay at the destination',
      'Route 2: 1 step — reaches the destination',
      'Route 3: 2 steps — 3 tiles from destination',
      'Route 4: 1 step — 1 tile from destination',
      'Route 5: stay put',
    ]);
    expect(view.choices[1]?.decision).toEqual({ kind: 'path', steps: [10] });
    const pathDecision = view.choices[1]?.decision;
    if (pathDecision?.kind === 'path') {
      expect(pathDecision.steps).not.toBe(steps0);
    }
    expect(view.title).toContain('choose a path');
  });

  it('presents facing and attack prompts', () => {
    const { state, a } = setup();
    const facing: Prompt = {
      kind: 'facing',
      chooser: 0,
      soldierId: a.id,
      tile: a.tile,
      options: [0, 3],
    };
    const facingView = presentPrompt(state, facing);
    expect(facingView.choices.map((c) => c.label)).toEqual(['North', 'South']);
    expect(facingView.choices.map((c) => c.decision)).toEqual([
      { kind: 'facing', direction: 0 },
      { kind: 'facing', direction: 3 },
    ]);
    expect(facingView.detail).toContain('Move order');

    const attack: Prompt = {
      kind: 'attack',
      chooser: 0,
      soldierId: a.id,
      options: [attackOption('a1', 'Strike Soldier B on tile 6'), attackOption('a2', 'Parry')],
    };
    const attackView = presentPrompt(state, attack);
    expect(attackView.choices.map((c) => c.label)).toEqual([
      'Strike Soldier B on a tile',
      'Parry',
    ]);
    expect(attackView.choices[0]?.decision).toEqual({ kind: 'attack', optionId: 'a1' });
    expect(attackView.detail).toContain('Attack order');
  });

  it('presents defense choices including parry item uids', () => {
    const { state, enemy, a } = setup();
    const defense: Prompt = {
      kind: 'defense',
      chooser: 0,
      defenderId: a.id,
      attackerId: enemy.id,
      options: [
        { reaction: 'none', label: 'Take the hit' },
        { reaction: 'dodge', label: 'Dodge' },
        { reaction: 'parry', label: 'Parry with Shield' },
        { reaction: 'parry', itemUid: 'shield-uid', label: 'Parry with Shield uid' },
      ],
    };
    const view = presentPrompt(state, defense);
    expect(view.title).toContain('defend against');
    expect(view.detail).toContain('Dodge, Parry');
    expect(view.choices.map((c) => c.decision)).toEqual([
      { kind: 'defense', reaction: 'none' },
      { kind: 'defense', reaction: 'dodge' },
      { kind: 'defense', reaction: 'parry' },
      { kind: 'defense', reaction: 'parry', itemUid: 'shield-uid' },
    ]);
    expect('itemUid' in (view.choices[2]!.decision as object)).toBe(false);
  });

  it('presents severedArm, reaction, grapple, loot and give prompts', () => {
    const { state, a, enemy } = setup();
    const severed: Prompt = {
      kind: 'severedArm',
      chooser: 0,
      soldierId: a.id,
      options: [
        { id: 's1', label: 'Drop Longsword on tile 5', dropUid: 'w1' },
        { id: 's2', label: 'Release grapple', dropUid: null },
      ],
    };
    const severedView = presentPrompt(state, severed);
    expect(severedView.choices.map((c) => c.label)).toEqual([
      'Drop Longsword on a tile',
      'Release grapple',
    ]);
    expect(severedView.choices[0]?.decision).toEqual({ kind: 'severedArm', optionId: 's1' });

    const reaction: Prompt = {
      kind: 'reaction',
      chooser: 1,
      moverId: a.id,
      prevTile: a.tile,
      nextTile: 12,
      options: [
        { id: 'r1', label: 'Strike on tile 7' },
        { id: 'r2', label: 'Decline', decline: true },
      ],
    };
    const reactionView = presentPrompt(state, reaction);
    expect(reactionView.title).toContain('Player 2');
    expect(reactionView.detail).toContain('Soldier A');
    expect(reactionView.choices.map((c) => c.label)).toEqual(['Strike on a tile', 'Decline']);
    expect(reactionView.choices[0]?.decision).toEqual({ kind: 'reaction', optionId: 'r1' });

    const grapple: Prompt = {
      kind: 'grapple',
      chooser: 0,
      soldierId: a.id,
      options: [
        {
          id: 'g1',
          label: `Grapple ${enemy.name} on tile 8`,
          mode: 'melee',
          targetId: enemy.id,
          blockers: [],
        },
      ],
    };
    const grappleView = presentPrompt(state, grapple);
    expect(grappleView.choices[0]?.label).toContain('on a tile');
    expect(grappleView.choices[0]?.decision).toEqual({ kind: 'grapple', optionId: 'g1' });

    const loot: Prompt = {
      kind: 'loot',
      chooser: 0,
      soldierId: a.id,
      options: [
        {
          id: 'l1',
          label: 'Loot Axe on tile 9',
          targetTile: 9,
          source: { kind: 'groundItem', itemUid: 'u1' },
          place: 'stow',
        },
      ],
    };
    const lootView = presentPrompt(state, loot);
    expect(lootView.detail).toContain('adjacent corpse or the ground');
    expect(lootView.choices[0]?.label).toBe('Loot Axe on a tile');
    expect(lootView.choices[0]?.decision).toEqual({ kind: 'loot', optionId: 'l1' });

    const give: Prompt = {
      kind: 'give',
      chooser: 0,
      soldierId: a.id,
      options: [
        {
          id: 'v1',
          label: `Give Axe to ${enemy.name} on tile 4`,
          targetId: enemy.id,
          itemUid: 'u2',
          ammo: null,
        },
      ],
    };
    const giveView = presentPrompt(state, give);
    expect(giveView.choices[0]?.label).toBe(`Give Axe to ${enemy.name} on a tile`);
    expect(giveView.choices[0]?.decision).toEqual({ kind: 'give', optionId: 'v1' });
  });

  it('presents receiveGive choices', () => {
    const { state, a, b } = setup();
    const prompt: Prompt = {
      kind: 'receiveGive',
      chooser: 1,
      receiverId: b.id,
      giverId: a.id,
      itemName: 'Longsword',
      options: ['draw', 'stow'],
    };
    const view = presentPrompt(state, prompt);
    expect(view.title).toContain('receive Longsword');
    expect(view.detail).toContain('is giving Longsword');
    expect(view.choices.map((c) => c.label)).toEqual(['Draw Longsword', 'Stow Longsword']);
    expect(view.choices.map((c) => c.decision as Decision)).toEqual([
      { kind: 'receiveGive', choice: 'draw' },
      { kind: 'receiveGive', choice: 'stow' },
    ]);
  });
});
