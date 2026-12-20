import {
  makeTool,
  makeWeapon,
  type Direction,
  type Item,
  type PlayerId,
  type TileId,
  type ToolId,
  type WeaponId,
} from '@arena/engine';
import type { TokenSoldier } from './model';

type SetupItem = { readonly weapon: WeaponId } | { readonly tool: ToolId };

interface DemoSlot {
  readonly tile: TileId;
  readonly facing: Direction;
  readonly held: readonly SetupItem[];
}

/**
 * Review roster: one soldier per deployment tile, covering every weapon and
 * tool across the two sides so all equipment glyphs can be inspected.
 * Slots render as soldiers A..D in array order.
 */
const DEMO_ROSTER: Readonly<Record<PlayerId, readonly DemoSlot[]>> = {
  0: [
    { tile: 11, facing: 3, held: [{ weapon: 'longsword' }, { tool: 'shield' }] },
    { tile: 10, facing: 2, held: [{ weapon: 'warhammer' }] },
    { tile: 16, facing: 4, held: [{ weapon: 'spear' }] },
    { tile: 5, facing: 3, held: [{ weapon: 'axe' }, { tool: 'bolas' }] },
  ],
  1: [
    { tile: 9, facing: 0, held: [{ weapon: 'katana' }] },
    { tile: 14, facing: 5, held: [{ weapon: 'longbow' }] },
    { tile: 15, facing: 0, held: [{ weapon: 'dagger' }, { tool: 'shield' }] },
    { tile: 20, facing: 1, held: [{ weapon: 'sling' }, { weapon: 'dagger' }] },
  ],
};

export const DEFAULT_SELECTED_TILE: TileId = 11;

function buildHeld(owner: PlayerId, index: number, held: readonly SetupItem[]): Item[] {
  return held.map((item, i) => {
    const uid = `demo-${owner + 1}-${index + 1}-${i + 1}`;
    return 'weapon' in item ? makeWeapon(uid, item.weapon) : makeTool(uid, item.tool);
  });
}

export function createDemoRoster(): TokenSoldier[] {
  const roster: TokenSoldier[] = [];
  for (const owner of [0, 1] as const) {
    DEMO_ROSTER[owner].forEach((slot, index) => {
      roster.push({
        id: `demo-soldier-${owner + 1}-${index + 1}`,
        owner,
        index,
        tile: slot.tile,
        facing: slot.facing,
        held: buildHeld(owner, index, slot.held),
      });
    });
  }
  return roster;
}
