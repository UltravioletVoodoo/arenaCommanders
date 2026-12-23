import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '@arena/engine';
import { createBoardAnimator } from '../src/animation/animator';
import { CUE_TIMING, type AnimationCue, type CuePlan } from '../src/animation/cues';
import { createBoardView } from '../src/board/board';
import { createDemoRoster, createDemoState } from '../src/tokens/demoRoster';
import type { PresentationFrame } from '../src/match/frames';

let now = 0;
let frameCallbacks = new Map<number, FrameRequestCallback>();
let nextFrame = 1;

function step(ms: number): void {
  now += ms;
  const pending = [...frameCallbacks.values()];
  frameCallbacks.clear();
  for (const callback of pending) callback(now);
}

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/.exec(transform ?? '');
  return { x: Number(match?.[1] ?? NaN), y: Number(match?.[2] ?? NaN) };
}

function plan(...cues: AnimationCue[]): CuePlan {
  return { cues, duration: Math.max(...cues.map((cue) => cue.at + cue.duration), 0) };
}

function setup() {
  const state = createDemoState();
  const mount = document.createElement('div');
  document.body.append(mount);
  const board = createBoardView(mount, { tokens: createDemoRoster(state) });
  const animator = createBoardAnimator(board);
  const frame = (eventType = 'test'): PresentationFrame => ({
    event: { type: eventType },
    eventIndex: 0,
    state,
  });
  return { state, board, animator, frame };
}

describe('board animator', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    now = 0;
    frameCallbacks = new Map();
    nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = nextFrame++;
      frameCallbacks.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frameCallbacks.delete(id);
    });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('moves a token anchor from tile centre to tile centre over the cue duration', () => {
    const { board, animator, state, frame } = setup();
    const anchor = board.getTokenNode('p1-s1')!;
    const from = board.getTileCenter(11)!;
    const to = board.getTileCenter(12)!;
    expect(parseTranslate(anchor.getAttribute('transform'))).toEqual({ x: from.x, y: from.y });

    animator.play(
      state,
      frame('moveStep'),
      plan({ kind: 'move', soldierId: 'p1-s1', from: 11, to: 12, at: 0, duration: 150 }),
    );
    expect(frameCallbacks.size).toBe(1);
    step(75);
    const midpoint = parseTranslate(anchor.getAttribute('transform'));
    expect(midpoint.x).toBeCloseTo((from.x + to.x) / 2, 1);
    // The token lifts slightly mid-step.
    expect(midpoint.y).toBeCloseTo((from.y + to.y) / 2 - 5, 1);
    step(75);
    const end = parseTranslate(anchor.getAttribute('transform'));
    expect(end.x).toBeCloseTo(to.x, 1);
    expect(end.y).toBeCloseTo(to.y, 1);
    expect(frameCallbacks.size).toBe(0);
  });

  it('turn cues rotate the token-facing groups', () => {
    const { board, animator, state, frame } = setup();
    const anchor = board.getTokenNode('p1-s1')!;
    const facing = anchor.querySelector<SVGGElement>('.token-facing')!;
    const before = facing.getAttribute('transform');
    const fromFacing = state.soldiers.find((soldier) => soldier.id === 'p1-s1')!.facing;
    animator.play(
      state,
      frame('facingSet'),
      plan({
        kind: 'turn',
        soldierId: 'p1-s1',
        fromFacing,
        toFacing: ((fromFacing + 1) % 6) as typeof fromFacing,
        at: 0,
        duration: 140,
      }),
    );
    step(70);
    expect(facing.getAttribute('transform')).not.toBe(before);
    step(70);
    const final = facing.getAttribute('transform') ?? '';
    expect(final).toMatch(/^rotate\(/);
  });

  it('plays attacker wind-up and melee/ranged strikes, including projectiles', () => {
    const { board, animator, state, frame } = setup();
    const attacker = board.getTokenNode('p1-s1')!;
    const start = parseTranslate(attacker.getAttribute('transform'));

    animator.play(
      state,
      frame('attackDeclared'),
      plan({
        kind: 'attack',
        phase: 'windup',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'melee',
        at: 0,
        duration: CUE_TIMING.windup,
      }),
    );
    step(CUE_TIMING.windup / 2);
    const windup = parseTranslate(attacker.getAttribute('transform'));
    expect(Math.hypot(windup.x - start.x, windup.y - start.y)).toBeGreaterThan(1);
    step(CUE_TIMING.windup / 2);
    const windupEnd = parseTranslate(attacker.getAttribute('transform'));
    expect(windupEnd.x).toBeCloseTo(start.x, 1);
    expect(windupEnd.y).toBeCloseTo(start.y, 1);

    animator.play(
      state,
      frame('attackResolved'),
      plan({
        kind: 'attack',
        phase: 'strike',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'melee',
        at: 0,
        duration: CUE_TIMING.meleeStrike,
      }),
    );
    step(CUE_TIMING.meleeStrike / 2);
    const lunge = parseTranslate(attacker.getAttribute('transform'));
    expect(Math.hypot(lunge.x - start.x, lunge.y - start.y)).toBeGreaterThan(1);
    step(CUE_TIMING.meleeStrike / 2);

    animator.play(
      state,
      frame('attackResolved'),
      plan({
        kind: 'attack',
        phase: 'strike',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'ranged',
        at: 0,
        duration: CUE_TIMING.rangedStrike,
      }),
    );
    expect(board.effectLayer?.querySelector('.animation-projectile')).not.toBeNull();
    step(CUE_TIMING.rangedStrike);
    expect(board.effectLayer?.querySelector('.animation-projectile')).toBeNull();

    animator.play(
      state,
      frame('attackResolved'),
      plan({
        kind: 'attack',
        phase: 'strike',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'thrown',
        at: 0,
        duration: CUE_TIMING.rangedStrike,
      }),
    );
    expect(board.effectLayer?.querySelector('.animation-projectile')).not.toBeNull();
    animator.cancel();
  });

  it('plays every reaction outcome and removes transient effects when done', () => {
    const { board, animator, state, frame } = setup();
    const target = board.getTokenNode('p1-s2')!;
    const center = board.getTileCenter(10)!;
    const anchorBefore = target.getAttribute('transform');

    const reactions: AnimationCue[] = [
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'hit',
        label: 'Critical injury',
        severity: 3,
        armorHit: true,
        armorFailed: true,
        at: 0,
        duration: CUE_TIMING.hit,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'hit',
        label: 'Minor injury',
        severity: 1,
        at: 0,
        duration: CUE_TIMING.hit,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'dodged',
        label: 'Dodged',
        at: 0,
        duration: CUE_TIMING.dodge,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'stumbled',
        label: 'Dodge failed',
        at: 0,
        duration: CUE_TIMING.stumble,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'parried',
        label: 'Parried — weapon breaks',
        itemBroken: true,
        at: 0,
        duration: CUE_TIMING.parry,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'armor-held',
        label: 'Armor breaks',
        armorHit: true,
        armorFailed: true,
        at: 0,
        duration: CUE_TIMING.armor,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'missed',
        label: 'Miss',
        at: 0,
        duration: CUE_TIMING.miss,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'unharmed',
        label: 'Unharmed',
        at: 0,
        duration: CUE_TIMING.unharmed,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        outcome: 'died',
        label: 'Fallen',
        at: 0,
        duration: CUE_TIMING.death,
      },
    ];

    for (const cue of reactions) {
      animator.play(state, frame('reaction'), plan(cue));
      expect(board.effectLayer?.querySelector('.animation-label')).not.toBeNull();
      step(cue.duration);
      step(500);
      const resting = parseTranslate(target.getAttribute('transform'));
      const died = cue.kind === 'reaction' && cue.outcome === 'died';
      expect(resting.x).toBeCloseTo(center.x, 1);
      expect(resting.y).toBeCloseTo(center.y + (died ? 9 : 0), 1);
      if (died) {
        expect(target.style.opacity).not.toBe('');
        animator.cancel();
        expect(target.style.opacity).toBe('');
      } else {
        expect(board.effectLayer?.childElementCount).toBe(0);
      }
    }
    animator.play(
      state,
      frame('reaction'),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'armor-held',
        label: 'Armor holds',
        armorHit: true,
        at: 0,
        duration: CUE_TIMING.armor,
      }),
    );
    step(10);
    expect(board.effectLayer?.childElementCount).toBeGreaterThan(0);
    animator.cancel();
    expect(board.effectLayer?.childElementCount).toBe(0);
    const restored = parseTranslate(target.getAttribute('transform'));
    const original = parseTranslate(anchorBefore);
    expect(restored.x).toBeCloseTo(original.x, 1);
    expect(restored.y).toBeCloseTo(original.y, 1);
  });

  it('ignores cues for missing tokens and delayed cues start later', () => {
    const { board, animator, state, frame } = setup();
    animator.play(
      state,
      frame(),
      plan({
        kind: 'move',
        soldierId: 'missing',
        from: 11,
        to: 12,
        at: 0,
        duration: 100,
      }),
    );
    expect(frameCallbacks.size).toBe(0);

    animator.play(
      state,
      frame(),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'unharmed',
        label: 'Late',
        at: 120,
        duration: 100,
      }),
    );
    step(60);
    expect(board.effectLayer?.querySelector('.animation-label')).toBeNull();
    step(70);
    expect(board.effectLayer?.querySelector('.animation-label')).not.toBeNull();
    animator.cancel();
  });
});
