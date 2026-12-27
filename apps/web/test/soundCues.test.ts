import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@arena/engine';
import { CUE_TIMING } from '../src/animation/cues';
import { createSoundCueScorer } from '../src/audio/cues';

function resolved(extra: Partial<GameEvent> = {}): GameEvent {
  return {
    type: 'attackResolved',
    soldierId: 'p1-s1',
    targetId: 'p2-s1',
    attackMode: 'melee',
    defense: 'none',
    severity: 0,
    ...extra,
  };
}

describe('combat sound cue policy', () => {
  it('clashes on landed melee, ranged and thrown attacks at impact and whooshes ranged flight', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved())).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'ranged' }))).toEqual([
      { kind: 'whoosh', at: 0 },
      { kind: 'clash', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'thrown' }))).toEqual([
      { kind: 'whoosh', at: 0 },
      { kind: 'clash', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'improvised' }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
  });

  it('plays wound sets at impact by severity and skips the paired injury frame', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ severity: 1 }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'woundLight', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 1 })).toEqual([]);

    expect(scorer.cuesForEvent(resolved({ attackMode: 'ranged', severity: 2 }))).toEqual([
      { kind: 'whoosh', at: 0 },
      { kind: 'clash', at: CUE_TIMING.rangedImpactDelay },
      { kind: 'woundMedium', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 2 })).toEqual([]);

    expect(scorer.cuesForEvent(resolved({ severity: 3 }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'woundCritical', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 3 })).toEqual([]);
  });

  it('voices injuries outside attacks, and only suppresses the immediately paired injury', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1', severity: 1 })).toEqual([
      { kind: 'woundLight', at: 0 },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1', severity: 2 })).toEqual([
      { kind: 'woundMedium', at: 0 },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1', severity: 3 })).toEqual([
      { kind: 'woundCritical', at: 0 },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1' })).toEqual([
      { kind: 'woundLight', at: 0 },
    ]);

    // The attack wound is already voiced at impact; a second injury later in
    // the same batch (for example Fist recoil on the attacker) still sounds.
    scorer.cuesForEvent(resolved({ severity: 1 }));
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 1 })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1', severity: 1 })).toEqual([
      { kind: 'woundLight', at: 0 },
    ]);
  });

  it('plays the death set for real deaths, but not for instant death or a lethal injury card', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'injury' })).toEqual([
      { kind: 'death', at: 0 },
    ]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1' })).toEqual([
      { kind: 'death', at: 0 },
    ]);
    // Instant death: special sound plays at impact; the death frame is silent.
    expect(scorer.cuesForEvent(resolved({ severity: 4, instantDeath: true }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'instantDeath', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'attack' })).toEqual([]);

    // A lethal injury outside an attack (bleeding) is voiced by its death event.
    expect(
      scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 1, lethal: true }),
    ).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'injury' })).toEqual([
      { kind: 'death', at: 0 },
    ]);

    // A lethal attack wound plays the critical wound at impact and then the
    // death set when the soldier falls.
    scorer.cuesForEvent(resolved({ severity: 3 }));
    expect(
      scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 3, lethal: true }),
    ).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'injury' })).toEqual([
      { kind: 'death', at: 0 },
    ]);
  });

  it('plays dodge on a successful dodge outcome and never clashes there', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ defense: 'dodge', severity: 0 }))).toEqual([
      { kind: 'dodge', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(
      scorer.cuesForEvent(resolved({ attackMode: 'ranged', defense: 'dodge', severity: 0 })),
    ).toEqual([
      { kind: 'whoosh', at: 0 },
      { kind: 'dodge', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'dodge', soldierId: 'p2-s1', success: true })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'dodge', soldierId: 'p2-s1', success: false })).toEqual([]);
  });

  it('clashes for parries and armor-only hits, and breaks items at impact', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ defense: 'parry', severity: 0 }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(
      scorer.cuesForEvent(resolved({ severity: 0, armorReduced: true })),
    ).toEqual([{ kind: 'clash', at: CUE_TIMING.meleeImpactDelay }]);

    // Parry break: the parry event and its itemDestroyed do not sound early;
    // the resolved attack plays the break at impact.
    expect(scorer.cuesForEvent({ type: 'parry', soldierId: 'p2-s1', destroyed: true })).toEqual(
      [],
    );
    expect(scorer.cuesForEvent({ type: 'itemDestroyed', soldierId: 'p2-s1' })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'attackRoll', soldierId: 'p1-s1' })).toEqual([]);
    expect(
      scorer.cuesForEvent(
        resolved({ defense: 'parry', severity: 0, parryBroken: true }),
      ),
    ).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'itemBreak', at: CUE_TIMING.meleeImpactDelay },
    ]);

    // Armor break: same impact timing, with the wound when one is also dealt.
    expect(
      scorer.cuesForEvent(
        resolved({ severity: 1, armorFailed: 'gambeson', armorReduced: true }),
      ),
    ).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'woundLight', at: CUE_TIMING.meleeImpactDelay },
      { kind: 'itemBreak', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 1 })).toEqual([]);
  });

  it('plays item breaks for orphan destructions such as an improvised weapon wearing out', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent({ type: 'itemDamaged', soldierId: 'p1-s1' })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'itemDestroyed', soldierId: 'p1-s1' })).toEqual([
      { kind: 'itemBreak', at: 0 },
    ]);
  });

  it('plays whoosh on missed ranged and thrown attacks, but not on melee misses', () => {
    const scorer = createSoundCueScorer();
    expect(
      scorer.cuesForEvent({
        type: 'attackMissed',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'ranged',
      }),
    ).toEqual([{ kind: 'whoosh', at: 0 }]);
    expect(
      scorer.cuesForEvent({
        type: 'attackMissed',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'thrown',
      }),
    ).toEqual([{ kind: 'whoosh', at: 0 }]);
    expect(
      scorer.cuesForEvent({
        type: 'attackMissed',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'melee',
      }),
    ).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'attackDeclared', attackMode: 'ranged' })).toEqual([]);
  });

  it('plays one footstep per moveStep', () => {
    const scorer = createSoundCueScorer();
    expect(
      scorer.cuesForEvent({ type: 'moveStep', soldierId: 'p1-s1', from: 11, tile: 12 }),
    ).toEqual([{ kind: 'footstep', at: 0 }]);
    expect(scorer.cuesForEvent({ type: 'facingSet', soldierId: 'p1-s1', direction: 2 })).toEqual(
      [],
    );
  });

  it('forgets pending pairings on reset', () => {
    const scorer = createSoundCueScorer();
    scorer.cuesForEvent(resolved({ severity: 1 }));
    scorer.reset();
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1', severity: 1 })).toEqual([
      { kind: 'woundLight', at: 0 },
    ]);

    scorer.cuesForEvent({ type: 'parry', soldierId: 'p2-s1', destroyed: true });
    scorer.reset();
    expect(scorer.cuesForEvent({ type: 'itemDestroyed', soldierId: 'p2-s1' })).toEqual([
      { kind: 'itemBreak', at: 0 },
    ]);
  });
});
