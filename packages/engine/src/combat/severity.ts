/**
 * The d20 severity ladder.
 *
 *   1        miss
 *   2-7      minor
 *   8-13     major
 *   14-19    critical
 *   20       instant death
 */
export const Severity = {
  None: 0,
  Minor: 1,
  Major: 2,
  Critical: 3,
  Death: 4,
} as const;

export type Severity = (typeof Severity)[keyof typeof Severity];

export const SEVERITY_NAMES: readonly string[] = [
  'none',
  'minor',
  'major',
  'critical',
  'death',
];

export type RollOutcome =
  | { readonly kind: 'miss' }
  | { readonly kind: 'severity'; readonly severity: Severity };

export function severityFromRoll(roll: number): RollOutcome {
  if (!Number.isInteger(roll) || roll < 1 || roll > 20) {
    throw new RangeError(`Attack roll must be an integer 1..20, got ${roll}`);
  }
  if (roll === 1) {
    return { kind: 'miss' };
  }
  if (roll <= 7) {
    return { kind: 'severity', severity: Severity.Minor };
  }
  if (roll <= 13) {
    return { kind: 'severity', severity: Severity.Major };
  }
  if (roll <= 19) {
    return { kind: 'severity', severity: Severity.Critical };
  }
  return { kind: 'severity', severity: Severity.Death };
}

/** One step more severe, capped at death. */
export function upgradeSeverity(severity: Severity): Severity {
  return Math.min(Severity.Death, severity + 1) as Severity;
}

/** One step less severe, floored at none. */
export function downgradeSeverity(severity: Severity): Severity {
  return Math.max(Severity.None, severity - 1) as Severity;
}
