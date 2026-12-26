import { describe, expect, it } from 'vitest';
import { INJURY_DEFS, Severity, injuryKindFor } from '../src/index';

describe('injury kind lookup', () => {
  it('maps every recorded injury definition back to its kind', () => {
    for (const def of Object.values(INJURY_DEFS)) {
      expect(injuryKindFor(def.type, def.severityValue)).toBe(def.kind);
    }
    expect(injuryKindFor('slashing', Severity.Minor)).toBe('bleeding');
    // Invalid severity codes short-circuit before searching definitions.
    expect(injuryKindFor('slashing', 0)).toBeNull();
    expect(injuryKindFor('slashing', 4)).toBeNull();
    expect(injuryKindFor('slashing', 99)).toBeNull();
    // Unknown damage type exhausts the definition table and returns null.
    expect(injuryKindFor('force' as never, Severity.Minor)).toBeNull();
    expect(injuryKindFor('force' as never, Severity.Major)).toBeNull();
    expect(injuryKindFor('force' as never, Severity.Critical)).toBeNull();
  });
});
