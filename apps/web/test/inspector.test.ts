import { describe, expect, it } from 'vitest';
import {
  DEATH_THRESHOLDS,
  INJURY_DEFS,
  type GameState,
  type InjuryKind,
  type PlayerId,
  type SoldierState,
} from '@arena/engine';
import {
  activeConditions,
  statusMarks,
  statusSnapshot,
  woundState,
  type SoldierStatusSnapshot,
} from '../src/soldiers/status';
import { createDemoRoster, createDemoState } from '../src/tokens/demoRoster';
import { statusBadgePositions } from '../src/tokens/statusBadges';
import {
  buildHoverSummary,
  buildInspectorView,
  type DerivedStatView,
  type InspectorView,
} from '../src/inspector/viewModel';

const state = createDemoState();

function soldier(id: string): SoldierState {
  const found = state.soldiers.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing demo soldier ${id}`);
  return found;
}

function viewOf(id: string, viewer: PlayerId | null = 0): InspectorView {
  return buildInspectorView(state, soldier(id), viewer);
}

function stat(view: InspectorView, key: string): DerivedStatView {
  const found = view.derived.find((entry) => entry.key === key);
  if (!found) throw new Error(`Missing derived stat ${key}`);
  return found;
}

function snapshot(overrides: Partial<SoldierStatusSnapshot> = {}): SoldierStatusSnapshot {
  return {
    alive: true,
    bleeding: false,
    grapple: null,
    dazed: false,
    blindLeft: false,
    blindRight: false,
    reactionAvailable: true,
    woundState: 'healthy',
    ...overrides,
  };
}

function withInjuries(base: SoldierState, kinds: readonly InjuryKind[]): SoldierState {
  return {
    ...base,
    injuries: kinds.map((kind, index) => ({ uid: `test-${kind}-${index}`, kind })),
  };
}

describe('soldier status derivation', () => {
  it('classifies healthy, wounded, grave and dead soldiers at the death thresholds', () => {
    const base = soldier('p1-s1');
    expect(woundState(base)).toBe('healthy');
    expect(woundState(withInjuries(base, ['impaled', 'impaled']))).toBe('wounded');
    expect(woundState(withInjuries(base, ['impaled', 'impaled', 'impaled']))).toBe('grave');
    expect(woundState(withInjuries(base, ['fleshWound']))).toBe('wounded');
    expect(woundState(withInjuries(base, ['fleshWound', 'fleshWound']))).toBe('grave');
    expect(woundState(withInjuries(base, ['concussed']))).toBe('grave');
    expect(woundState({ ...base, alive: false })).toBe('dead');
  });

  it('derives snapshots for the staged demo soldiers', () => {
    expect(statusSnapshot(soldier('p1-s1'))).toEqual(snapshot());
    expect(statusSnapshot(soldier('p1-s4'))).toEqual(snapshot());

    expect(statusSnapshot(soldier('p1-s2'))).toEqual(snapshot({ woundState: 'grave' }));
    expect(statusSnapshot(soldier('p1-s3'))).toEqual(
      snapshot({ reactionAvailable: false, woundState: 'wounded' }),
    );
    expect(statusSnapshot(soldier('p2-s1'))).toEqual(
      snapshot({ grapple: 'melee', blindLeft: true, woundState: 'wounded' }),
    );
    expect(statusSnapshot(soldier('p2-s2'))).toEqual(
      snapshot({ dazed: true, woundState: 'wounded' }),
    );
    expect(statusSnapshot(soldier('p2-s3'))).toEqual(
      snapshot({ grapple: 'bolas', woundState: 'grave' }),
    );
    expect(statusSnapshot(soldier('p2-s4'))).toEqual(
      snapshot({ bleeding: true, woundState: 'grave' }),
    );
  });

  it('carries the same snapshot onto the board tokens', () => {
    const roster = createDemoRoster(state);
    for (const token of roster) {
      expect(token.status).toEqual(statusSnapshot(soldier(token.id)));
    }
  });

  it('orders token marks and stays silent for healthy or fallen soldiers', () => {
    expect(statusMarks(snapshot())).toEqual([]);
    expect(statusMarks(snapshot({ alive: false, bleeding: true }))).toEqual([]);
    expect(statusMarks(undefined)).toEqual([]);

    expect(
      statusMarks(
        snapshot({
          bleeding: true,
          grapple: 'melee',
          dazed: true,
          blindLeft: true,
          woundState: 'grave',
          reactionAvailable: false,
        }),
      ).map((mark) => mark.kind),
    ).toEqual(['bleeding', 'grapple', 'dazed', 'blinded', 'grave', 'noReaction']);

    expect(statusMarks(snapshot({ grapple: 'bolas', woundState: 'wounded' })).map((m) => m.kind)).toEqual([
      'bolas',
      'wounded',
    ]);
    expect(statusMarks(snapshot({ blindLeft: true, blindRight: true }))[0]?.label).toBe(
      'Blinded (both sides)',
    );
    expect(statusMarks(snapshot({ blindRight: true }))[0]?.label).toBe('Blinded (right)');

    expect(statusMarks(statusSnapshot(soldier('p2-s4'))).map((mark) => mark.label)).toEqual([
      'Bleeding',
      'Near death',
    ]);
    expect(statusMarks(statusSnapshot(soldier('p1-s3'))).map((mark) => mark.label)).toEqual([
      'Wounded',
      'Reaction spent',
    ]);
  });

  it('reports every dynamic condition with its details', () => {
    const kinds = (id: string): string[] =>
      activeConditions(state, soldier(id)).map((condition) => condition.kind);
    expect(kinds('p1-s1')).toEqual([]);
    expect(kinds('p1-s2')).toEqual(['concussed']);
    expect(kinds('p1-s3')).toEqual(['reactionSpent']);
    expect(kinds('p1-s4')).toEqual(['grappling']);
    expect(kinds('p2-s1')).toEqual(['grapple', 'blinded']);
    expect(kinds('p2-s2')).toEqual(['dazed']);
    expect(kinds('p2-s3')).toEqual(['bolas']);
    expect(kinds('p2-s4')).toEqual(['bleeding', 'puncturedOrgan']);

    const detail = (id: string, kind: string): string | undefined =>
      activeConditions(state, soldier(id)).find((condition) => condition.kind === kind)?.detail;

    expect(detail('p2-s1', 'grapple')).toBe('Held by P1 Soldier 4');
    expect(detail('p2-s1', 'blinded')).toBe('Left outer vision sector lost');
    expect(detail('p1-s4', 'grappling')).toBe('P2 Soldier 1');
    expect(detail('p2-s2', 'dazed')).toBe('Orders swap until end of round 1');
    expect(detail('p2-s3', 'bolas')).toBe('Bolas — must Break Free');
    expect(detail('p2-s4', 'bleeding')).toMatch(/Bleeding card/);
    expect(detail('p2-s4', 'puncturedOrgan')).toMatch(/one order/i);

    const fallen = activeConditions(state, { ...soldier('p1-s1'), alive: false });
    expect(fallen).toEqual([
      { kind: 'dead', label: 'Fallen', detail: 'Out of the battle', tone: 'danger' },
    ]);
  });

  it('places token badges around the upper-right rim', () => {
    expect(statusBadgePositions(0)).toEqual([]);
    for (let count = 1; count <= 8; count += 1) {
      const positions = statusBadgePositions(count);
      expect(positions).toHaveLength(count);
      expect(new Set(positions.map((p) => `${p.x},${p.y}`)).size).toBe(count);
      for (const point of positions) {
        expect(Math.hypot(point.x, point.y)).toBeCloseTo(72, 1);
        expect(point.x).toBeGreaterThan(0);
        expect(point.y).toBeLessThanOrEqual(0.5);
      }
    }
  });
});

describe('demo state coverage', () => {
  it('stages all nine injury kinds across the two sides', () => {
    const present = new Set(
      state.soldiers.flatMap((entry) => entry.injuries.map((card) => card.kind)),
    );
    expect([...present].sort()).toEqual((Object.keys(INJURY_DEFS) as InjuryKind[]).sort());
  });

  it('stages every dynamic condition across the roster', () => {
    const labels = new Set(
      state.soldiers.flatMap((entry) =>
        activeConditions(state, entry).map((condition) => condition.label),
      ),
    );
    expect([...labels].sort()).toEqual(
      [
        'Bleeding',
        'Blinded',
        'Concussed',
        'Dazed',
        'Grappled',
        'Grappling',
        'Punctured Organ',
        'Reaction spent',
        'Snared',
      ].sort(),
    );
  });
});

describe('inspector view model', () => {
  it('builds identity, wound tracks and grouped effects for P1 B', () => {
    const view = viewOf('p1-s2');
    expect(view.identity).toEqual({
      id: 'p1-s2',
      name: 'P1 Soldier 2',
      letter: 'B',
      owner: 0,
      ownerLabel: 'Player 1',
      subtitle: 'Player 1 · Soldier B',
      alive: true,
      woundState: 'grave',
    });
    expect(view.conditions.map((condition) => condition.label)).toEqual(['Concussed']);

    expect(view.wounds.tracks).toEqual([
      { severity: 'minor', label: 'Minor', count: 0, limit: DEATH_THRESHOLDS.minor },
      { severity: 'major', label: 'Major', count: 1, limit: DEATH_THRESHOLDS.major },
      { severity: 'critical', label: 'Critical', count: 1, limit: DEATH_THRESHOLDS.critical },
    ]);
    expect(view.wounds.groups.map((group) => [group.kind, group.count])).toEqual([
      ['fleshWound', 1],
      ['concussed', 1],
    ]);
    const fleshWound = view.wounds.groups[0]!;
    expect(fleshWound.name).toBe('Flesh Wound');
    expect(fleshWound.severity).toBe('major');
    expect(fleshWound.effect).toMatch(/miss threshold/i);
    expect(view.wounds.groups[1]!.effect).toMatch(/reaction/i);
  });

  it('shows layered armour outer-first with damage-reduced protection', () => {
    const p1b = viewOf('p1-s2').equipment.armor;
    expect(p1b.layers.map((layer) => [layer.id, layer.outer, layer.damage, layer.grade])).toEqual([
      ['fullPlate', true, 1, 3],
      ['gambeson', false, 0, 1],
    ]);
    expect(p1b.layers[0]!.protection).toEqual({ slashing: 2, piercing: 1, bludgeoning: 1 });
    expect(p1b.layers[1]!.protection).toEqual({ slashing: 1, piercing: 0, bludgeoning: 2 });
    expect(p1b.totalProtection).toEqual({ slashing: 3, piercing: 1, bludgeoning: 3 });
    expect(p1b.vulnerableTo).toBe('bludgeoning');

    const p2b = viewOf('p2-s2').equipment.armor;
    expect(p2b.layers).toHaveLength(1);
    expect(p2b.layers[0]!.damage).toBe(2);
    expect(p2b.layers[0]!.protection).toEqual({ slashing: 1, piercing: 0, bludgeoning: 0 });
    expect(p2b.totalProtection).toEqual({ slashing: 1, piercing: 0, bludgeoning: 0 });
    expect(p2b.vulnerableTo).toBe('bludgeoning');

    const unarmoured = viewOf('p2-s3').equipment.armor;
    expect(unarmoured.layers).toEqual([]);
    expect(unarmoured.totalProtection).toEqual({ slashing: 0, piercing: 0, bludgeoning: 0 });
    expect(unarmoured.vulnerableTo).toBeNull();
  });

  it('describes held and stowed equipment with durability and properties', () => {
    const p1a = viewOf('p1-s1').equipment;
    expect(p1a.held.map((item) => item.name)).toEqual(['Longsword', 'Shield']);
    expect(p1a.stowed.map((item) => item.name)).toEqual(['Dagger']);

    const longsword = p1a.held[0]!;
    expect(longsword.weaponId).toBe('longsword');
    expect(longsword.durabilityLabel).toBe('4 / 4');
    expect(longsword.properties).toEqual(['Versatile']);
    for (const fragment of [
      '1 hand',
      'Slashing',
      'Piercing',
      'Bludgeoning',
      'Reach 1',
      'Length 1',
      'Weight 20',
    ]) {
      expect(longsword.meta).toContain(fragment);
    }

    const shield = p1a.held[1]!;
    expect(shield).toMatchObject({
      weaponId: null,
      hp: 3,
      maxHp: 5,
      durabilityLabel: '3 / 5',
    });
    expect(shield.meta).toContain('Can parry');

    expect(p1a.stowed[0]).toMatchObject({ hp: 1, maxHp: 1, durabilityLabel: '1 / 1' });

    const p2b = viewOf('p2-s2').equipment.held[0]!;
    expect(p2b.name).toBe('Longbow');
    expect(p2b.meta).toContain('Range 5');
    expect(p2b.properties).toEqual(['Uses ammunition', 'Improvised melee']);

    const p2d = viewOf('p2-s4').equipment.held;
    expect(p2d[0]).toMatchObject({ name: 'Sling', hp: null, maxHp: null });
    expect(p2d[0]!.durabilityLabel).toBe('Indestructible');
    expect(p2d[1]!.name).toBe('Bolas');
    expect(p2d[1]!.meta).toContain('Ranged grapple 3');
    expect(p2d[1]!.durabilityLabel).toBe('Indestructible');
  });

  it('reports ammunition counts', () => {
    expect(viewOf('p2-s2').equipment.ammo).toEqual([
      { id: 'arrow', name: 'Arrows', count: 7 },
      { id: 'bullet', name: 'Bullets', count: 0 },
    ]);
    expect(viewOf('p2-s4').equipment.ammo).toEqual([
      { id: 'arrow', name: 'Arrows', count: 0 },
      { id: 'bullet', name: 'Bullets', count: 6 },
    ]);
  });

  it('derives movement, dodge, miss, encumbrance and hands from the engine', () => {
    const p1a = viewOf('p1-s1');
    expect(stat(p1a, 'encumbrance')).toMatchObject({
      value: 'Level 2',
      detail: 'Carried weight 65',
    });
    expect(stat(p1a, 'move').value).toBe('2 tiles');
    expect(stat(p1a, 'dodge').value).toBe('d4 > 2');
    expect(stat(p1a, 'miss').value).toBe('1 on d20');
    expect(stat(p1a, 'hands').value).toBe('0 free of 2');

    const p1b = viewOf('p1-s2');
    expect(stat(p1b, 'encumbrance')).toMatchObject({
      value: 'Level 3',
      detail: 'Carried weight 150',
    });
    expect(stat(p1b, 'move').value).toBe('1 tile');
    expect(stat(p1b, 'dodge').value).toBe('d4 > 3');
    expect(stat(p1b, 'miss').value).toBe('1–8 on d20');

    const p1c = viewOf('p1-s3');
    expect(stat(p1c, 'encumbrance').value).toBe('Level 3');
    expect(stat(p1c, 'move').value).toBe('0 tiles');
    expect(p1c.conditions.map((condition) => condition.label)).toEqual(['Reaction spent']);

    const p1d = viewOf('p1-s4');
    expect(stat(p1d, 'move').value).toBe('4 tiles');
    expect(stat(p1d, 'dodge').value).toBe('d4 > 0');
    expect(stat(p1d, 'hands')).toMatchObject({ value: '0 free of 1' });
    expect(stat(p1d, 'hands').detail).toContain('holding a grapple');

    const p2a = viewOf('p2-s1');
    expect(stat(p2a, 'dodge')).toMatchObject({ value: 'Unavailable', detail: 'Grappled' });
    expect(stat(p2a, 'hands')).toMatchObject({ value: '0 free of 2' });

    const p2c = viewOf('p2-s3');
    expect(stat(p2c, 'encumbrance')).toMatchObject({
      value: 'Level 0',
      detail: 'Carried weight 5',
    });
    expect(stat(p2c, 'hands')).toMatchObject({ value: '0 free of 1' });
    expect(stat(p2c, 'hands').detail).toContain('1 arm lost');

    const p2d = viewOf('p2-s4');
    expect(stat(p2d, 'encumbrance')).toMatchObject({
      value: 'Level 2',
      detail: 'Carried weight 65',
    });
    expect(stat(p2d, 'move').value).toBe('2 tiles');
  });

  it('surfaces grappling, blinding, dazing, snaring and bleeding conditions per soldier', () => {
    const p1d = viewOf('p1-s4');
    const grappling = p1d.conditions.find((condition) => condition.kind === 'grappling');
    expect(grappling).toMatchObject({ label: 'Grappling', detail: 'P2 Soldier 1' });

    const p2a = viewOf('p2-s1');
    expect(p2a.conditions.find((c) => c.kind === 'grapple')).toMatchObject({
      label: 'Grappled',
      detail: 'Held by P1 Soldier 4',
    });
    expect(p2a.conditions.find((c) => c.kind === 'blinded')).toMatchObject({
      label: 'Blinded',
      detail: 'Left outer vision sector lost',
    });

    const p2b = viewOf('p2-s2');
    expect(p2b.conditions.find((c) => c.kind === 'dazed')).toMatchObject({
      label: 'Dazed',
      detail: 'Orders swap until end of round 1',
    });
    expect(p2b.wounds.groups.find((group) => group.kind === 'dazed')?.note).toBe(
      'swaps orders until end of round 1',
    );

    const p2c = viewOf('p2-s3');
    expect(p2c.conditions.find((c) => c.kind === 'bolas')).toMatchObject({
      label: 'Snared',
      detail: 'Bolas — must Break Free',
    });
    expect(p2c.wounds.groups.map((group) => group.kind)).toEqual(['severedArm']);

    const p2d = viewOf('p2-s4');
    expect(p2d.conditions.map((condition) => condition.kind)).toEqual(['bleeding', 'puncturedOrgan']);
    expect(p2d.wounds.groups.map((group) => group.kind)).toEqual(['bleeding', 'puncturedOrgan']);
  });

  it('reveals only the viewer’s own orders and never leaks tile numbers', () => {
    expect(viewOf('p1-s1', 0).orders).toEqual([
      { index: 0, label: 'Switch Equipment — stow Shield, draw Dagger' },
      { index: 1, label: 'Attack' },
    ]);
    expect(viewOf('p1-s1', 1).orders).toBeNull();

    expect(viewOf('p2-s1', 1).orders).toEqual([
      { index: 0, label: 'Break Free' },
      { index: 1, label: 'Attack' },
    ]);
    expect(viewOf('p2-s1', 0).orders).toBeNull();

    for (const entry of state.soldiers) {
      expect(buildInspectorView(state, entry, null).orders).toBeNull();
    }

    const moving: SoldierState = {
      ...soldier('p1-s1'),
      orders: [{ kind: 'move', tile: 12 }, { kind: 'attack' }],
    };
    const moveOrders = buildInspectorView(state, moving, 0).orders;
    expect(moveOrders?.map((order) => order.label)).toEqual(['Move', 'Attack']);
    expect(moveOrders?.map((order) => order.label).join(' ')).not.toContain('12');

    const hidden: SoldierState = { ...soldier('p1-s1'), orders: null };
    expect(buildInspectorView(state, hidden, 0).orders).toBeNull();
  });

  it('builds a compact hover summary with conditions and held items only', () => {
    expect(buildHoverSummary(state, soldier('p2-s1'))).toEqual({
      name: 'P2 Soldier 1',
      letter: 'A',
      owner: 1,
      ownerLabel: 'Player 2',
      alive: true,
      conditions: ['Grappled', 'Blinded'],
      held: 'Katana',
    });
    expect(buildHoverSummary(state, soldier('p1-s1'))).toMatchObject({
      conditions: [],
      held: 'Longsword + Shield',
    });
    expect(buildHoverSummary(state, { ...soldier('p1-s1'), alive: false })).toMatchObject({
      alive: false,
      conditions: ['Fallen'],
    });
    expect(buildHoverSummary(state, { ...soldier('p1-s1'), held: [] }).held).toBe('Unarmed');
  });
});
