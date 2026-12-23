import type { GameEvent, GameState } from '@arena/engine';

/** One engine event together with the presentation state right after it. */
export interface PresentationFrame {
  readonly event: GameEvent;
  readonly eventIndex: number;
  readonly state: GameState;
}

/**
 * Copy the presentation-relevant parts of a live engine state. The engine
 * keeps mutating its own state, so frames must own a snapshot. The task stack
 * and event log are omitted: frames already carry the event, and the log is
 * sliced by event index in the view.
 */
export function snapshotState(state: GameState): GameState {
  const { events: _events, stack: _stack, ...visible } = state;
  const cloned = structuredClone(visible) as Omit<GameState, 'events' | 'stack'>;
  return { ...cloned, events: [], stack: [], pending: null };
}
