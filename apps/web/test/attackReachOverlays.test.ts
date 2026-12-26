import { describe, expect, it } from 'vitest';
import { createGame } from '@arena/engine';
import { attackReachOverlaysFor } from '../src/match/attackReachOverlays';
import { makeSetups } from '../src/match/presets';
import { createPlanDraft, setOrderKind } from '../src/match/planning';

function fixture() {
  const state = createGame(makeSetups('archers', 'levy'), 7);
  const owners = state.soldiers.filter((soldier) => soldier.owner === 0 && soldier.alive);
  const attacker = owners[0]!;
  const other = owners[1]!;
  let draft = createPlanDraft(state, 0);
  draft = setOrderKind(draft, attacker.id, 0, 'attack');
  return { state, draft, attacker, other };
}

describe('planned attack reach overlays', () => {
  it('shows nothing when no soldier is selected', () => {
    const { state, draft } = fixture();
    // The draft still holds an Attack order, but no preview belongs on the
    // board while nothing is selected.
    expect(attackReachOverlaysFor(state, 0, draft, null)).toEqual([]);
  });

  it('emphasizes the selected soldier and keeps others as faint overview zones', () => {
    const { state, draft, attacker, other } = fixture();

    const selected = attackReachOverlaysFor(state, 0, draft, attacker.id);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({
      soldierId: attacker.id,
      emphasis: 'strong',
    });
    expect(selected[0]!.targetTiles.length).toBeGreaterThanOrEqual(0);

    const otherSelected = attackReachOverlaysFor(state, 0, draft, other.id);
    expect(otherSelected).toHaveLength(1);
    expect(otherSelected[0]).toMatchObject({
      soldierId: attacker.id,
      emphasis: 'faint',
      targetTiles: [],
    });
  });
});
