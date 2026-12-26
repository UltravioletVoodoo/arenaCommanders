import { describe, expect, it } from 'vitest';
import { createGame, type GameState, type Prompt } from '@arena/engine';
import type { OnlineMatch } from '@arena/net';
import type { FramePlayer } from '../src/animation/animator';
import { createOnlinePresenter } from '../src/online/presenter';
import { makeSetups } from '../src/match/presets';

interface FakeMatch {
  descriptor: { seed: number };
  state: GameState | null;
  phase: 'planning' | 'execution' | 'finished' | 'blocked';
  resignedBy: 0 | 1 | null;
  result: 0 | 1 | 'draw' | null;
  blocked: string | null;
  pending: Prompt | null;
  hasPlanCommitted(round?: number): boolean;
  consumeFrames(): never[];
  decide(decision: unknown): Promise<void>;
  commitPlan(plan: unknown): Promise<void>;
}

const PLAYER: FramePlayer = {
  play: () => undefined,
  cancel: () => undefined,
};

function fakeMatch(state: GameState): { fake: FakeMatch; control: { localCommitted: boolean } } {
  const control = { localCommitted: false };
  const fake: FakeMatch = {
    descriptor: { seed: state.seed },
    state,
    phase: 'planning',
    resignedBy: null,
    result: null,
    blocked: null,
    pending: null,
    hasPlanCommitted: () => control.localCommitted,
    consumeFrames: () => [],
    decide: async () => undefined,
    commitPlan: async () => undefined,
  };
  return { fake, control };
}

function presenterFor(fake: FakeMatch, seat: 0 | 1 = 0) {
  return createOnlinePresenter({
    match: fake as unknown as OnlineMatch,
    seat,
    player: PLAYER,
    reducedMotion: true,
  });
}

describe('online presenter wait reasons', () => {
  it('distinguishes planning, opponent plan, generic opponent decision and a pause', () => {
    const state = createGame(makeSetups('men-at-arms', 'archers'), 42);
    const { fake, control } = fakeMatch(state);
    const presenter = presenterFor(fake, 0);

    // Local planning has no wait reason.
    expect(presenter.view.screen).toBe('planning');
    expect(presenter.view.waitKind).toBeUndefined();

    // Local plan committed: waiting for the opponent's plan.
    control.localCommitted = true;
    presenter.refresh();
    let view = presenter.view;
    expect(view.screen).toBe('waiting');
    expect(view.waitKind).toBe('opponent-plan');
    expect(view.prompt).toBeNull();

    // Opponent's prompt pending: a generic wait; the prompt itself stays hidden.
    state.phase = 'execution';
    fake.phase = 'execution';
    const opponentSoldiers = state.soldiers.filter((soldier) => soldier.owner === 1).map((soldier) => soldier.id);
    fake.pending = { kind: 'activation', chooser: 1, options: opponentSoldiers };
    presenter.refresh();
    view = presenter.view;
    expect(view.screen).toBe('waiting');
    expect(view.waitKind).toBe('opponent-decision');
    expect(view.prompt).toBeNull();

    // A local prompt is presented normally, without a wait reason.
    const ownSoldiers = state.soldiers.filter((soldier) => soldier.owner === 0).map((soldier) => soldier.id);
    fake.pending = { kind: 'activation', chooser: 0, options: ownSoldiers };
    presenter.refresh();
    view = presenter.view;
    expect(view.screen).toBe('prompt');
    expect(view.prompt?.kind).toBe('activation');
    expect(view.waitKind).toBeUndefined();

    // A blocked match is paused; the notice carries the explanation.
    fake.phase = 'blocked';
    fake.blocked = 'A record belongs to a different match.';
    presenter.refresh();
    view = presenter.view;
    expect(view.screen).toBe('waiting');
    expect(view.waitKind).toBe('paused');
    expect(view.notice).toContain('A record belongs to a different match.');
  });
});
