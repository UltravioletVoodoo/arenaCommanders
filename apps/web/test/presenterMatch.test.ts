import { describe, expect, it, vi } from 'vitest';
import type { Decision, GameState, Order, OrderPlan, Prompt } from '@arena/engine';
import type { CuePlan } from '../src/animation/cues';
import type { PresentationFrame } from '../src/match/frames';
import { createMatchPresenter } from '../src/match/presenter';
import { HUMAN_SEAT, type MatchView } from '../src/match/session';

const IDLE: Order = { kind: 'doNothing' };
const CONFIG = { p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 42 } as const;

function idlePlan(view: MatchView): OrderPlan {
  const plan: Record<string, readonly [Order, Order]> = {};
  for (const soldier of view.state.soldiers) {
    if (soldier.alive && soldier.owner === HUMAN_SEAT) plan[soldier.id] = [IDLE, IDLE];
  }
  return plan;
}

function decisionFor(prompt: Prompt): Decision {
  switch (prompt.kind) {
    case 'activation':
      return { kind: 'activation', soldierId: prompt.options[0]! };
    case 'chooseOrder':
      return { kind: 'chooseOrder', orderIndex: 0 };
    case 'beforeOrder':
      return { kind: 'beforeOrder', choice: 'continue' };
    case 'stopBleeding':
      return { kind: 'stopBleeding', use: false };
    case 'attack':
      return { kind: 'attack', optionId: prompt.options[0]!.id };
    case 'defense':
      return { kind: 'defense', reaction: 'none' };
    case 'severedArm':
      return { kind: 'severedArm', optionId: prompt.options[0]!.id };
    case 'reaction': {
      const decline = prompt.options.find((option) => option.decline) ?? prompt.options[0];
      return { kind: 'reaction', optionId: decline!.id };
    }
    case 'grapple':
      return { kind: 'grapple', optionId: prompt.options[0]!.id };
    case 'loot':
      return { kind: 'loot', optionId: prompt.options[0]!.id };
    case 'give': {
      const option = prompt.options[0]!;
      return option.ammo
        ? { kind: 'give', optionId: option.id, amount: 1 }
        : { kind: 'give', optionId: option.id };
    }
    case 'receiveGive':
      return { kind: 'receiveGive', choice: prompt.options[0]! };
  }
}

interface Scheduled {
  readonly callback: () => void;
  cancelled: boolean;
}

async function settle(
  presenter: ReturnType<typeof createMatchPresenter>,
  queue: Scheduled[],
): Promise<void> {
  for (let guard = 0; guard < 10_000; guard += 1) {
    await Promise.resolve();
    await Promise.resolve();
    if (!presenter.busy) {
      await presenter.whenIdle();
      return;
    }
    const next = queue.find((entry) => !entry.cancelled);
    if (!next) throw new Error('Presenter is busy with no scheduled animation');
    queue.splice(queue.indexOf(next), 1);
    next.callback();
  }
  throw new Error('Presenter never settled');
}

describe('presenter with a real match session', () => {
  it('plays a full round through real engine frames without surfacing prompts early', async () => {
    const queue: Scheduled[] = [];
    const played: string[] = [];
    const player = {
      play: vi.fn((_previous: GameState, frame: PresentationFrame, plan: CuePlan) => {
        played.push(...plan.cues.map((cue) => cue.kind));
        void frame;
      }),
      cancel: vi.fn(),
    };
    const presenter = createMatchPresenter(CONFIG, {
      player,
      reducedMotion: false,
      schedule: (callback) => {
        const entry: Scheduled = { callback, cancelled: false };
        queue.push(entry);
        return entry;
      },
      cancelSchedule: (handle) => {
        (handle as Scheduled).cancelled = true;
      },
    });

    const seen: MatchView[] = [];
    let promptShownWhileBusy = false;
    presenter.subscribe((view) => {
      seen.push(view);
      if (presenter.busy && view.screen !== 'presenting') promptShownWhileBusy = true;
      if (view.screen === 'presenting') expect(view.prompt).toBeNull();
    });

    presenter.lockOrders(idlePlan(presenter.view));
    await settle(presenter, queue);

    let rounds = 0;
    for (let step = 0; step < 400; step += 1) {
      const view = presenter.view;
      if (view.screen === 'planning' && view.round === 2) break;
      if (view.screen === 'notable') {
        presenter.acknowledgeNotable();
        await settle(presenter, queue);
      } else if (view.screen === 'prompt' && view.prompt) {
        expect(view.prompt.chooser).toBe(HUMAN_SEAT);
        presenter.answer(decisionFor(view.prompt));
        await settle(presenter, queue);
      } else if (view.screen === 'planning') {
        // Round 1 planning is already done; only round 2 can stop here.
        throw new Error(`Unexpected planning stop at round ${view.round}`);
      } else {
        throw new Error(`Unexpected screen ${view.screen}`);
      }
      rounds += 1;
      if (rounds > 300) break;
    }

    expect(presenter.busy).toBe(false);
    expect(presenter.view.screen).toBe('planning');
    expect(presenter.view.round).toBe(2);
    expect(promptShownWhileBusy).toBe(false);
    expect(seen.some((view) => view.screen === 'presenting')).toBe(true);
    expect(played.length).toBeGreaterThan(0);
    // Real frames include at least one move or reaction cue by the end of round 1.
    expect(played.some((kind) => kind === 'move' || kind === 'reaction' || kind === 'attack')).toBe(
      true,
    );
  });
});
