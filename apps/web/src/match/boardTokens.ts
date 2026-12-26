import { itemName, type GameState, type PlayerId, type SoldierState } from '@arena/engine';
import type { TileMarker } from '../board/markers';
import { statusSnapshot } from '../soldiers/status';
import { equipmentGlyphId } from '../tokens/glyphs';
import { soldierLetter, type TokenSoldier } from '../tokens/model';
import { plannedMoves } from './movePlanning';
import { plannedFacingFor, type PlanDraft } from './planning';

/** Render data for one living soldier, optionally at a planned destination. */
export function tokenFromSoldier(
  soldier: SoldierState,
  placement: { readonly tile?: TokenSoldier['tile']; readonly facing?: TokenSoldier['facing'] } = {},
): TokenSoldier {
  return {
    id: soldier.id,
    owner: soldier.owner,
    index: soldier.index,
    name: soldier.name,
    tile: placement.tile ?? soldier.tile,
    facing: placement.facing ?? soldier.facing,
    held: soldier.held,
    armor: soldier.armor.map((layer) => layer.id),
    lostArm: soldier.lostArm,
    status: statusSnapshot(soldier),
  };
}

/** Living soldiers only: the dead become corpse markers instead (D41). */
export function tokensFromState(state: GameState): TokenSoldier[] {
  return state.soldiers.filter((soldier) => soldier.alive).map((soldier) => tokenFromSoldier(soldier));
}

/**
 * Board tokens during planning. A Move that stays on the soldier's own tile is
 * a turn in place, and its preview token is skipped, so the soldier's own
 * token faces the planned direction instead of the pre-order facing.
 */
export function planningTokens(
  state: GameState,
  player: PlayerId,
  draft: PlanDraft,
): TokenSoldier[] {
  const rotations = new Map<string, TokenSoldier['facing']>();
  for (const move of plannedMoves(state, player, draft)) {
    const soldier = state.soldiers.find((candidate) => candidate.id === move.soldierId);
    if (!soldier || move.destination !== soldier.tile) continue;
    rotations.set(move.soldierId, plannedFacingFor(soldier, draft).facing);
  }
  return tokensFromState(state).map((token) => {
    const facing = rotations.get(token.id);
    return facing === undefined ? token : { ...token, facing };
  });
}

/** Corpses and loose ground items as tile markers, stacked above any living token. */
export function markersFromState(state: GameState): TileMarker[] {
  const markers: TileMarker[] = [];
  for (const soldier of state.soldiers) {
    if (soldier.alive) continue;
    const carried = [...soldier.held, ...soldier.stowed].map(itemName);
    markers.push({
      id: `corpse-${soldier.id}`,
      tile: soldier.tile,
      kind: 'corpse',
      owner: soldier.owner,
      letter: soldierLetter(soldier.index),
      label: `Player ${soldier.owner + 1} Soldier ${soldierLetter(soldier.index)} (corpse${
        carried.length > 0 ? `: ${carried.join(', ')}` : ''
      })`,
    });
  }
  for (const ground of state.groundItems) {
    markers.push({
      id: `item-${ground.item.uid}`,
      tile: ground.tile,
      kind: 'item',
      glyph: equipmentGlyphId(ground.item),
      label: `${itemName(ground.item)} on the ground`,
    });
  }
  return markers;
}
