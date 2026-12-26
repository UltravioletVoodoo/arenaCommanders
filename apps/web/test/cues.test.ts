import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '@arena/engine';
import { CUE_TIMING, cuesForFrame, labelLifetime } from '../src/animation/cues';

function stateWith(
  soldiers: Array<{ id: string; tile: number; facing?: number }>,
): GameState {
  return {
    soldiers: soldiers.map((soldier) => ({
      id: soldier.id,
      tile: soldier.tile,
      facing: soldier.facing ?? 0,
    })),
  } as unknown as GameState;
}

const before = stateWith([
  { id: 'p1-s1', tile: 11, facing: 0 },
  { id: 'p2-s1', tile: 12, facing: 3 },
]);

function planFor(event: Partial<GameEvent> & { type: string }) {
  const full = { ...event } as GameEvent;
  return cuesForFrame(full, before, before);
}

describe('cue mapping', () => {
  it('animates movement per step and turns only when facing changes', () => {
    const move = planFor({ type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 12 });
    expect(move.cues).toEqual([
      {
        kind: 'move',
        soldierId: 'p1-s1',
        from: 11,
        to: 12,
        at: 0,
        duration: CUE_TIMING.moveStep,
      },
    ]);
    expect(move.duration).toBe(CUE_TIMING.moveStep);

    // A zero-step or malformed move has nothing to animate.
    expect(planFor({ type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 11 }).cues).toEqual([]);
    expect(planFor({ type: 'moveStep', soldierId: 'p1-s1', tile: 12 }).cues).toEqual([]);

    const turn = planFor({ type: 'facingSet', soldierId: 'p1-s1', tile: 11, direction: 2 });
    expect(turn.cues).toEqual([
      {
        kind: 'turn',
        soldierId: 'p1-s1',
        fromFacing: 0,
        toFacing: 2,
        at: 0,
        duration: CUE_TIMING.turn,
      },
    ]);
    expect(planFor({ type: 'facingSet', soldierId: 'p1-s1', direction: 0 }).cues).toEqual([]);
  });

  it('plays an attacker wind-up on attackDeclared, normalizing improvised to melee', () => {
    const melee = planFor({
      type: 'attackDeclared',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
    });
    expect(melee.cues).toEqual([
      {
        kind: 'attack',
        phase: 'windup',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'melee',
        at: 0,
        duration: CUE_TIMING.windup,
      },
    ]);
    expect(
      planFor({
        type: 'attackDeclared',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'improvised',
      }).cues[0],
    ).toMatchObject({ kind: 'attack', phase: 'windup', mode: 'melee' });
    expect(
      planFor({
        type: 'attackDeclared',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'ranged',
      }).cues[0],
    ).toMatchObject({ kind: 'attack', phase: 'windup', mode: 'ranged' });
  });

  it('distinguishes armor-held from armored hits and flesh injuries', () => {
    const held = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'none',
      severity: 0,
      baseSeverity: 1,
      armorReduced: true,
      armorFailed: null,
    });
    expect(held.cues).toEqual([
      {
        kind: 'attack',
        phase: 'strike',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'melee',
        at: 0,
        duration: CUE_TIMING.meleeStrike,
      },
      {
        kind: 'reaction',
        soldierId: 'p2-s1',
        towardId: 'p1-s1',
        outcome: 'armor-held',
        label: 'Armor holds',
        armorHit: true,
        armorFailed: false,
        at: CUE_TIMING.meleeImpactDelay,
        duration: CUE_TIMING.armor,
      },
    ]);
    expect(held.duration).toBe(
      Math.max(CUE_TIMING.meleeStrike, CUE_TIMING.meleeImpactDelay + CUE_TIMING.armor),
    );

    expect(
      planFor({
        type: 'attackResolved',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'melee',
        defense: 'none',
        severity: 0,
        armorReduced: true,
        armorFailed: 'gambeson',
      }).cues.find((cue) => cue.kind === 'reaction'),
    ).toMatchObject({ outcome: 'armor-held', label: 'Armor breaks', armorFailed: true });

    const armoredHit = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'none',
      severity: 1,
      baseSeverity: 2,
      armorReduced: true,
      armorFailed: 'gambeson',
    });
    expect(armoredHit.cues.find((cue) => cue.kind === 'reaction')).toMatchObject({
      outcome: 'hit',
      label: 'Minor injury',
      severity: 1,
      armorHit: true,
      armorFailed: true,
    });

    const plainHit = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'none',
      severity: 2,
      baseSeverity: 2,
      armorReduced: false,
    });
    expect(plainHit.cues.find((cue) => cue.kind === 'reaction')).toMatchObject({
      outcome: 'hit',
      label: 'Major injury',
      severity: 2,
      armorHit: false,
    });
  });

  it('uses ranged timing and impact delay for ranged strikes', () => {
    const plan = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'ranged',
      defense: 'none',
      severity: 1,
      baseSeverity: 1,
    });
    expect(plan.cues[0]).toMatchObject({ kind: 'attack', mode: 'ranged', duration: CUE_TIMING.rangedStrike });
    expect(plan.cues[1]).toMatchObject({
      kind: 'reaction',
      at: CUE_TIMING.rangedImpactDelay,
      outcome: 'hit',
    });
    expect(plan.duration).toBe(CUE_TIMING.rangedImpactDelay + CUE_TIMING.hit);
  });

  it('plays dodge and parry reactions with the strike, including broken weapons and Brutal wounds', () => {
    // The committed defense shows a tell right away: an evasive coil for a
    // dodge that will work, a raised guard for a parry. The outcome itself
    // plays with the physical strike on attackResolved.
    expect(
      planFor({ type: 'dodge', soldierId: 'p2-s1', targetId: 'p1-s1', success: true }).cues,
    ).toEqual([
      {
        kind: 'reaction',
        soldierId: 'p2-s1',
        towardId: 'p1-s1',
        outcome: 'evading',
        at: 0,
        duration: CUE_TIMING.tell,
      },
    ]);
    expect(
      planFor({ type: 'dodge', soldierId: 'p2-s1', targetId: 'p1-s1', success: false }).cues[0],
    ).toMatchObject({ outcome: 'stumbled', label: 'Dodge failed' });
    expect(
      planFor({ type: 'parry', soldierId: 'p2-s1', targetId: 'p1-s1', destroyed: false }).cues,
    ).toEqual([
      {
        kind: 'reaction',
        soldierId: 'p2-s1',
        towardId: 'p1-s1',
        outcome: 'guarding',
        at: 0,
        duration: CUE_TIMING.tell,
      },
    ]);
    expect(
      planFor({ type: 'parry', soldierId: 'p2-s1', targetId: 'p1-s1', destroyed: true }).cues[0],
    ).toMatchObject({ outcome: 'guarding', itemBroken: true });

    const resolvedDodge = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'dodge',
      severity: 0,
    });
    expect(resolvedDodge.cues).toEqual([
      {
        kind: 'attack',
        phase: 'strike',
        attackerId: 'p1-s1',
        targetId: 'p2-s1',
        mode: 'melee',
        at: 0,
        duration: CUE_TIMING.meleeStrike,
      },
      {
        kind: 'reaction',
        soldierId: 'p2-s1',
        towardId: 'p1-s1',
        outcome: 'dodged',
        label: 'Dodged',
        at: CUE_TIMING.meleeImpactDelay,
        duration: CUE_TIMING.dodge,
      },
    ]);

    const resolvedParry = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'parry',
      severity: 0,
      parryBroken: false,
    });
    expect(resolvedParry.cues[1]).toMatchObject({
      outcome: 'parried',
      label: 'Parried',
      itemBroken: false,
      at: CUE_TIMING.meleeImpactDelay,
      duration: CUE_TIMING.parry,
    });
    expect(resolvedParry.cues[1]).not.toHaveProperty('severity');
    expect(
      planFor({
        type: 'attackResolved',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'melee',
        defense: 'parry',
        severity: 0,
        parryBroken: true,
      }).cues[1],
    ).toMatchObject({
      outcome: 'parried',
      label: 'Parried — weapon breaks',
      itemBroken: true,
    });

    // Brutal through a parry still leaves a minor injury.
    const brutalParry = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'parry',
      severity: 1,
      baseSeverity: 1,
      parryBroken: false,
    });
    expect(brutalParry.cues.find((cue) => cue.kind === 'reaction')).toMatchObject({
      outcome: 'parried',
      label: 'Parried — Minor injury',
      severity: 1,
      duration: CUE_TIMING.hit,
    });
  });

  it('animates misses, instant death and the death event', () => {
    const miss = planFor({
      type: 'attackMissed',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      reason: 'miss',
      attackMode: 'ranged',
    });
    // The windup telegraph already played on attackDeclared, so a miss is
    // just the release and its consequence.
    expect(miss.cues.map((cue) => cue.kind)).toEqual(['attack', 'reaction']);
    expect(miss.cues[0]).toMatchObject({ phase: 'strike', at: 0, duration: CUE_TIMING.rangedStrike });
    expect(miss.cues[1]).toMatchObject({
      outcome: 'missed',
      label: 'Miss',
      at: CUE_TIMING.rangedImpactDelay,
    });

    const instantDeath = planFor({
      type: 'attackResolved',
      soldierId: 'p1-s1',
      targetId: 'p2-s1',
      attackMode: 'melee',
      defense: 'none',
      severity: 4,
      instantDeath: true,
    });
    expect(instantDeath.cues.find((cue) => cue.kind === 'reaction')).toMatchObject({
      outcome: 'hit',
      label: 'Instant Death',
      instantDeath: true,
      duration: CUE_TIMING.instantDeath,
    });
    expect(instantDeath.duration).toBe(CUE_TIMING.meleeImpactDelay + CUE_TIMING.instantDeath);
    expect(instantDeath.hold).toBe(CUE_TIMING.holdInstantDeath);

    const death = planFor({ type: 'death', soldierId: 'p2-s1', tile: 12 });
    expect(death.cues).toEqual([
      {
        kind: 'reaction',
        soldierId: 'p2-s1',
        outcome: 'died',
        label: 'Fallen',
        at: 0,
        duration: CUE_TIMING.death,
      },
    ]);
    expect(death.hold).toBe(CUE_TIMING.holdDeath);
  });

  it('gives graver wounds a longer reaction and a longer hold before the next beat', () => {
    const hit = (severity: number) =>
      planFor({
        type: 'attackResolved',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'melee',
        defense: 'none',
        severity,
      });
    const minor = hit(1);
    const major = hit(2);
    const critical = hit(3);
    const reactionOf = (plan: ReturnType<typeof hit>) =>
      plan.cues.find((cue) => cue.kind === 'reaction')!;

    expect(reactionOf(minor)).toMatchObject({ label: 'Minor injury', duration: CUE_TIMING.hit });
    expect(reactionOf(major)).toMatchObject({
      label: 'Major injury',
      duration: CUE_TIMING.hitMajor,
    });
    expect(reactionOf(critical)).toMatchObject({
      label: 'Critical injury',
      duration: CUE_TIMING.hitCritical,
    });
    expect(minor.hold).toBe(0);
    expect(major.hold).toBe(CUE_TIMING.holdMajor);
    expect(critical.hold).toBe(CUE_TIMING.holdCritical);
    expect(minor.duration).toBeLessThan(major.duration);
    expect(major.duration).toBeLessThan(critical.duration);
    expect(critical.duration + critical.hold).toBeLessThan(
      CUE_TIMING.meleeImpactDelay + CUE_TIMING.instantDeath + CUE_TIMING.holdInstantDeath,
    );
  });

  it('keeps floating combat text up for several times its animation', () => {
    expect(labelLifetime(CUE_TIMING.miss)).toBe(CUE_TIMING.labelMin);
    expect(labelLifetime(CUE_TIMING.hit)).toBe(CUE_TIMING.labelMin);
    expect(labelLifetime(CUE_TIMING.hit)).toBeGreaterThanOrEqual(CUE_TIMING.hit * 4);
    expect(labelLifetime(CUE_TIMING.hitMajor)).toBe(CUE_TIMING.hitMajor * CUE_TIMING.labelFactor);
    expect(labelLifetime(CUE_TIMING.hitCritical)).toBe(
      CUE_TIMING.hitCritical * CUE_TIMING.labelFactor,
    );
    expect(labelLifetime(CUE_TIMING.instantDeath)).toBe(CUE_TIMING.instantDeath * 4);
  });

  it('maps a severed arm to a detachment cue with its side and dropped item', () => {
    const plan = planFor({
      type: 'severedArm',
      soldierId: 'p2-s1',
      side: 'right',
      dropUid: 'bow',
    });
    expect(plan.cues).toEqual([
      {
        kind: 'severedArm',
        soldierId: 'p2-s1',
        side: 'right',
        dropUid: 'bow',
        at: 0,
        duration: CUE_TIMING.severArm,
      },
    ]);
    expect(plan.duration).toBe(CUE_TIMING.severArm);
    expect(plan.hold).toBe(CUE_TIMING.holdSeverArm);
    expect(planFor({ type: 'severedArm', soldierId: 'p2-s1' }).cues).toEqual([]);
  });

  it('returns an empty instant plan for events without a dedicated animation', () => {
    for (const type of ['injury', 'armorDamaged', 'ordersRevealed', 'roundStart', 'somethingNew']) {
      const plan = planFor({ type });
      expect(plan.cues).toEqual([]);
      expect(plan.duration).toBe(0);
      expect(plan.hold).toBe(0);
    }
  });
});
