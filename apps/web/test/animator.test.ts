import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTool, makeWeapon, NORTH, type GameState, type Item } from '@arena/engine';
import { createBoardAnimator } from '../src/animation/animator';
import {
  CUE_TIMING,
  INSTANT_DEATH_AUDIO_MS,
  labelLifetime,
  type AnimationCue,
  type CuePlan,
} from '../src/animation/cues';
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
  return {
    cues,
    duration: Math.max(...cues.map((cue) => cue.at + cue.duration), 0),
    hold: 0,
  };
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

  it('draws and holds the wind-up pose, then leads and releases melee/ranged strikes', () => {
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
    step(CUE_TIMING.windupDraw);
    const drawn = parseTranslate(attacker.getAttribute('transform'));
    expect(Math.hypot(drawn.x - start.x, drawn.y - start.y)).toBeGreaterThan(1);
    // The drawn pose is held for the rest of the telegraph, not snapped back.
    step(CUE_TIMING.windup - CUE_TIMING.windupDraw);
    const held = parseTranslate(attacker.getAttribute('transform'));
    expect(held.x).toBeCloseTo(drawn.x, 1);
    expect(held.y).toBeCloseTo(drawn.y, 1);
    animator.cancel();

    // The strike picks the drawn pose back up, holds through the lead, lunges.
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
    const leadPose = parseTranslate(attacker.getAttribute('transform'));
    expect(Math.hypot(leadPose.x - start.x, leadPose.y - start.y)).toBeGreaterThan(1);
    step(CUE_TIMING.meleeLead);
    const stillDrawn = parseTranslate(attacker.getAttribute('transform'));
    expect(stillDrawn.x).toBeCloseTo(leadPose.x, 1);
    expect(stillDrawn.y).toBeCloseTo(leadPose.y, 1);
    step(CUE_TIMING.meleeStrike - CUE_TIMING.meleeLead);
    const recovered = parseTranslate(attacker.getAttribute('transform'));
    expect(recovered.x).toBeCloseTo(start.x, 1);
    expect(recovered.y).toBeCloseTo(start.y, 1);

    // Ranged: the missile leaves only after the aim lead, then flies and lands.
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
    expect(board.effectLayer?.querySelector('.animation-projectile')).toBeNull();
    step(CUE_TIMING.rangedLead);
    expect(board.effectLayer?.querySelector('.animation-projectile')).not.toBeNull();
    step(CUE_TIMING.rangedStrike - CUE_TIMING.rangedLead);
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
    step(CUE_TIMING.rangedLead);
    expect(board.effectLayer?.querySelector('.animation-projectile')).not.toBeNull();
    animator.cancel();
    expect(board.effectLayer?.querySelector('.animation-projectile')).toBeNull();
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
        towardId: 'p2-s1',
        outcome: 'guarding',
        itemBroken: true,
        at: 0,
        duration: CUE_TIMING.tell,
      },
      {
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'evading',
        at: 0,
        duration: CUE_TIMING.tell,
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
      const label = cue.kind === 'reaction' && cue.label ? cue.label : null;
      if (label) expect(board.effectLayer?.querySelector('.animation-label')).not.toBeNull();
      step(cue.duration);
      if (label) {
        // Combat text outlives the motion it belongs to, never a quick flash.
        expect(labelLifetime(cue.duration)).toBeGreaterThanOrEqual(cue.duration * 2);
        expect(board.effectLayer?.querySelector('.animation-label')).not.toBeNull();
        step(labelLifetime(cue.duration));
        expect(board.effectLayer?.querySelector('.animation-label')).toBeNull();
      }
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

  function severedSetup(options: { owner: 0 | 1; held: Item[]; side: 'left' | 'right'; dropUid: string }) {
    const before = createDemoState();
    const soldier = before.soldiers.find(
      (candidate) => candidate.id === (options.owner === 0 ? 'p1-s1' : 'p2-s1'),
    )!;
    soldier.tile = 11;
    soldier.facing = NORTH;
    soldier.held = options.held;
    soldier.stowed = [];
    soldier.armor = [];
    soldier.armsLost = 0;
    soldier.lostArm = null;
    soldier.injuries = [{ uid: 'cut', kind: 'severedArm' }];
    const mount = document.createElement('div');
    document.body.append(mount);
    const board = createBoardView(mount, { tokens: createDemoRoster(before) });
    board.setMarkers([
      { id: `item-${options.dropUid}`, tile: 11, kind: 'item', label: 'Dropped item' },
    ]);
    const animator = createBoardAnimator(board);
    const after = structuredClone(before);
    const survivor = after.soldiers.find((candidate) => candidate.id === soldier.id)!;
    survivor.held = survivor.held.filter((item) => item.uid !== options.dropUid);
    survivor.armsLost = 1;
    survivor.lostArm = options.side;
    const frame: PresentationFrame = {
      event: { type: 'severedArm', soldierId: soldier.id, side: options.side, dropUid: options.dropUid },
      eventIndex: 0,
      state: after,
    };
    return { before, board, animator, frame, soldier };
  }

  it('shows the severed body at once and drops the detached arm and held item away', () => {
    const shield = makeTool('shield-1', 'shield');
    const axe = makeWeapon('axe-1', 'axe');
    const { before, board, animator, frame, soldier } = severedSetup({
      owner: 0,
      held: [shield, axe],
      side: 'left',
      dropUid: shield.uid,
    });
    const anchor = board.getTokenNode(soldier.id)!;
    const center = board.getTileCenter(11)!;
    animator.play(
      before,
      frame,
      plan({
        kind: 'severedArm',
        soldierId: soldier.id,
        side: 'left',
        dropUid: shield.uid,
        at: 0,
        duration: CUE_TIMING.severArm,
      }),
    );

    // The token is already the surviving body and right-hand axe.
    expect(anchor.querySelector('[data-layer="severed-body-left-none"]')).not.toBeNull();
    expect(anchor.querySelector('[data-layer="shield-left"]')).toBeNull();
    expect(anchor.querySelector('[data-layer="axe-right"]')).not.toBeNull();
    expect(anchor.querySelector('[data-layer="hand-left"]')).toBeNull();

    // The overlay reconstructs the arm and shield that left, aligned at t=0.
    const overlay = board.effectLayer?.querySelector<SVGGElement>('[data-severed-arm="p1-s1"]');
    expect(overlay).not.toBeNull();
    expect([...(overlay?.querySelectorAll('[data-layer]') ?? [])].map((node) => node.getAttribute('data-layer'))).toEqual([
      'shield-left',
      'severed-arm-left-none',
    ]);
    expect(parseTranslate(overlay!.getAttribute('transform')).x).toBeCloseTo(center.x, 1);
    expect(parseTranslate(overlay!.getAttribute('transform')).y).toBeCloseTo(center.y, 1);

    const marker = board.element.querySelector<SVGElement>('[data-marker-id="item-shield-1"]')!;
    expect(marker.getAttribute('visibility')).toBe('hidden');

    step(CUE_TIMING.severArm / 2);
    const mid = parseTranslate(overlay!.getAttribute('transform'));
    expect(Math.hypot(mid.x - center.x, mid.y - center.y)).toBeGreaterThan(10);
    expect(Number(overlay!.getAttribute('opacity'))).toBeLessThan(1);
    expect(overlay!.querySelector('.token-art > g')?.getAttribute('transform')).not.toMatch(/^rotate\(0 /);

    step(CUE_TIMING.severArm / 2);
    expect(board.effectLayer?.querySelector('[data-severed-arm]')).toBeNull();
    expect(marker.hasAttribute('visibility')).toBe(false);
  });

  it('tints a two-handed detachment with its owner and restores everything on cancel', () => {
    const bow = makeWeapon('bow-1', 'longbow');
    const { before, board, animator, frame, soldier } = severedSetup({
      owner: 1,
      held: [bow],
      side: 'right',
      dropUid: bow.uid,
    });
    animator.play(
      before,
      frame,
      plan({
        kind: 'severedArm',
        soldierId: soldier.id,
        side: 'right',
        dropUid: bow.uid,
        at: 0,
        duration: CUE_TIMING.severArm,
      }),
    );
    const overlay = board.effectLayer?.querySelector<SVGGElement>('[data-severed-arm="p2-s1"]')!;
    expect(overlay.classList.contains('token--p2')).toBe(true);
    expect([...overlay.querySelectorAll('[data-layer]')].map((node) => node.getAttribute('data-layer'))).toEqual([
      'bow',
      'severed-arm-right-none',
      'hand-right',
    ]);
    const anchor = board.getTokenNode(soldier.id)!;
    expect(anchor.querySelector('[data-layer="severed-body-right-none"]')).not.toBeNull();
    expect(anchor.querySelector('[data-layer="hand-left"]')).not.toBeNull();
    expect(anchor.querySelector('[data-layer="bow"]')).toBeNull();
    const marker = board.element.querySelector<SVGElement>('[data-marker-id="item-bow-1"]')!;
    expect(marker.getAttribute('visibility')).toBe('hidden');

    animator.cancel();
    expect(board.effectLayer?.querySelector('[data-severed-arm]')).toBeNull();
    expect(marker.hasAttribute('visibility')).toBe(false);
  });

  it('gives instant death a camera push, its own text style and a long readable beat', () => {
    const { board, animator, state, frame } = setup();
    const baseViewBox = board.element.getAttribute('viewBox');
    animator.play(
      state,
      frame('attackResolved'),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'hit',
        label: 'Instant Death',
        severity: 4,
        instantDeath: true,
        at: 0,
        duration: CUE_TIMING.instantDeath,
      }),
    );
    const label = board.effectLayer?.querySelector<SVGGElement>('.animation-label--instant-death');
    expect(label?.querySelector('text')?.textContent).toBe('Instant Death');

    // The camera is pushed in partway through the hit reaction...
    step(360);
    expect(board.element.getAttribute('viewBox')).not.toBe(baseViewBox);
    // ...and stays pushed in past the shortened reaction while the death fall
    // overlaps the final second of the clip.
    step(CUE_TIMING.instantDeath - 360);
    expect(board.element.getAttribute('viewBox')).not.toBe(baseViewBox);
    // It has eased back to the whole board once the clip ends.
    step(INSTANT_DEATH_AUDIO_MS - CUE_TIMING.instantDeath);
    expect(board.element.getAttribute('viewBox')).toBe(baseViewBox);
    // The label outlives the clip and fades shortly after it.
    expect(board.effectLayer?.querySelector('.animation-label--instant-death')).not.toBeNull();
    step(labelLifetime(INSTANT_DEATH_AUDIO_MS));
    expect(board.effectLayer?.querySelector('.animation-label--instant-death')).toBeNull();
  });

  it('stacks combat text spawned at one tile so labels do not overlap', () => {
    const { board, animator, state, frame } = setup();
    animator.play(
      state,
      frame('reaction'),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'armor-held',
        label: 'Armor breaks',
        armorHit: true,
        armorFailed: true,
        at: 0,
        duration: CUE_TIMING.armor,
      }),
    );
    step(40);
    animator.play(
      state,
      frame('reaction'),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'hit',
        label: 'Minor injury',
        severity: 1,
        at: 0,
        duration: CUE_TIMING.hit,
      }),
    );
    const labels = [
      ...(board.effectLayer?.querySelectorAll<SVGGElement>('.animation-label') ?? []),
    ];
    expect(labels).toHaveLength(2);
    const ys = labels.map((node) => parseTranslate(node.getAttribute('transform')).y);
    expect(ys[1]!).toBeLessThan(ys[0]! - 20);
    animator.cancel();
  });

  it('restores the camera view on cancel during an instant-death push', () => {
    const { board, animator, state, frame } = setup();
    const baseViewBox = board.element.getAttribute('viewBox');
    animator.play(
      state,
      frame('attackResolved'),
      plan({
        kind: 'reaction',
        soldierId: 'p1-s2',
        towardId: 'p2-s1',
        outcome: 'hit',
        label: 'Instant Death',
        severity: 4,
        instantDeath: true,
        at: 0,
        duration: CUE_TIMING.instantDeath,
      }),
    );
    step(360);
    expect(board.element.getAttribute('viewBox')).not.toBe(baseViewBox);
    animator.cancel();
    expect(board.element.getAttribute('viewBox')).toBe(baseViewBox);
  });
});
