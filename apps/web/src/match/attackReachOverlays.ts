import type { GameState, PlayerId } from '@arena/engine';
import type { AttackReachOverlay } from '../board/board';
import { plannedAttackGroups } from './plannedAttacks';
import type { PlanDraft } from './planning';

/**
 * Board attack-reach overlays for the viewing player's draft. With no soldier
 * selected there is no preview at all; selecting a soldier makes that soldier's
 * planned Attack strong and leaves the rest as faint overview zones.
 */
export function attackReachOverlaysFor(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
  selectedSoldierId: string | null,
): AttackReachOverlay[] {
  if (selectedSoldierId === null) return [];
  const groups = plannedAttackGroups(state, player, draft);
  if (groups.length === 0) return [];

  const strongId =
    groups.find((group) => group.soldierId === selectedSoldierId)?.id ?? null;

  return groups.map((group) => {
    const strong = group.id === strongId;
    const layers = [group.melee, group.ranged].filter((layer) => layer.maxReach > 0);
    return {
      id: group.id,
      soldierId: group.soldierId,
      orders: group.orders,
      tile: group.tile,
      facing: group.facing,
      layers,
      targetTiles: strong ? group.targetTiles : [],
      emphasis: strong ? 'strong' : 'faint',
    };
  });
}
