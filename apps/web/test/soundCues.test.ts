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
  it('clashes on landed melee and ranged attacks at their impact time', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved())).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'ranged' }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'thrown' }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.rangedImpactDelay },
    ]);
    expect(scorer.cuesForEvent(resolved({ attackMode: 'improvised' }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
  });

  it('clashes for parries and armour-only hits, but never for dodges or misses', () => {
    const scorer = createSoundCueScorer();
    expect(
      scorer.cuesForEvent(resolved({ defense: 'parry', severity: 0 })),
    ).toEqual([{ kind: 'clash', at: CUE_TIMING.meleeImpactDelay }]);
    expect(
      scorer.cuesForEvent(
        resolved({ defense: 'none', severity: 0, armorReduced: true }),
      ),
    ).toEqual([{ kind: 'clash', at: CUE_TIMING.meleeImpactDelay }]);
    expect(scorer.cuesForEvent(resolved({ defense: 'dodge', severity: 0 }))).toEqual([]);
    expect(
      scorer.cuesForEvent({
        type: 'attackMissed',
        soldierId: 'p1-s1',
        targetId: 'p2-s1',
        attackMode: 'ranged',
      }),
    ).toEqual([]);
    expect(
      scorer.cuesForEvent({ type: 'attackDeclared', soldierId: 'p1-s1', targetId: 'p2-s1' }),
    ).toEqual([]);
    expect(
      scorer.cuesForEvent({ type: 'parry', soldierId: 'p2-s1', targetId: 'p1-s1' }),
    ).toEqual([]);
    expect(
      scorer.cuesForEvent({ type: 'dodge', soldierId: 'p2-s1', targetId: 'p1-s1' }),
    ).toEqual([]);
  });

  it('waits for the injury event before grunting, even on an injuring attack', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ severity: 2 }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
  });

  it('plays one grunt for a lethal injury followed by death', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ severity: 3 }))).toHaveLength(1);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
    expect(
      scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'injury' }),
    ).toEqual([]);
  });

  it('plays one grunt for an outright slaying attack', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent(resolved({ instantDeath: true }))).toEqual([
      { kind: 'clash', at: CUE_TIMING.meleeImpactDelay },
    ]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1', cause: 'attack' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
  });

  it('grunts for injuries outside attacks and for later deaths not tied to an injury', () => {
    const scorer = createSoundCueScorer();
    expect(scorer.cuesForEvent({ type: 'bleedingTick', soldierId: 'p1-s1' })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
    // The window closes as soon as another event intervenes.
    expect(scorer.cuesForEvent({ type: 'activationEnd', soldierId: 'p1-s1' })).toEqual([]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p1-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
  });

  it('only suppresses death immediately following the same soldier injury', () => {
    const scorer = createSoundCueScorer();
    scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1' });
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
    scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1' });
    scorer.cuesForEvent({ type: 'injury', soldierId: 'p2-s1' });
    // p1's death no longer immediately follows p1's injury, so both count.
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p1-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p2-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
  });

  it('forgets adjacency on reset', () => {
    const scorer = createSoundCueScorer();
    scorer.cuesForEvent({ type: 'injury', soldierId: 'p1-s1' });
    scorer.reset();
    expect(scorer.cuesForEvent({ type: 'death', soldierId: 'p1-s1' })).toEqual([
      { kind: 'grunt', at: 0 },
    ]);
  });
});
