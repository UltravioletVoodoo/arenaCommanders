import { itemName, type GameState } from '@arena/engine';
import type { TileMarker } from '../board/markers';
import { statusSnapshot } from '../soldiers/status';
import { equipmentGlyphId } from '../tokens/glyphs';
import { soldierLetter, type TokenSoldier } from '../tokens/model';

/** Living soldiers only: the dead become corpse markers instead (D41). */
export function tokensFromState(state: GameState): TokenSoldier[] {
  return state.soldiers
    .filter((soldier) => soldier.alive)
    .map((soldier) => ({
      id: soldier.id,
      owner: soldier.owner,
      index: soldier.index,
      tile: soldier.tile,
      facing: soldier.facing,
      held: soldier.held,
      status: statusSnapshot(soldier),
    }));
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
