import type { GameState, PlayerId } from '@arena/engine';
import type { AttackReachOverlay } from '../board/board';
import { plannedAttackGroups, plannedGrappleGroups } from './plannedAttacks';
import type { PlanDraft } from './planning';

/**
 * Board reach overlays for the viewing player's planned Attacks and Grapples.
 * With no soldier selected there is no preview at all; selecting a soldier
 * makes all of that soldier's planned ranges strong and leaves the rest as
 * faint overview zones.
 */
export function attackReachOverlaysFor(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
  selectedSoldierId: string | null,
): AttackReachOverlay[] {
  if (selectedSoldierId === null) return [];
  const groups = [
    ...plannedAttackGroups(state, player, draft),
    ...plannedGrappleGroups(state, player, draft),
  ];
  if (groups.length === 0) return [];

  return groups.flatMap((group) => {
    const strong = group.soldierId === selectedSoldierId;
    const layers = [group.melee, group.ranged].filter((layer) => layer.maxReach > 0);
    if (layers.length === 0) return [];
    return [
      {
        id: group.id,
        orderKind: group.orderKind,
        soldierId: group.soldierId,
        orders: group.orders,
        tile: group.tile,
        facing: group.facing,
        layers,
        targetTiles: strong ? group.targetTiles : [],
        emphasis: strong ? ('strong' as const) : ('faint' as const),
      },
    ];
  });
}
