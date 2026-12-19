import type { DamageType } from './combat/damage';
import { Severity } from './combat/severity';
import type { InjuryKind } from './types';

export type InjurySeverity = 'minor' | 'major' | 'critical';

export interface InjuryDef {
  readonly kind: InjuryKind;
  readonly name: string;
  readonly type: DamageType;
  readonly severity: InjurySeverity;
  readonly severityValue: 1 | 2 | 3;
}

export const INJURY_DEFS: Record<InjuryKind, InjuryDef> = {
  bleeding: {
    kind: 'bleeding',
    name: 'Bleeding',
    type: 'slashing',
    severity: 'minor',
    severityValue: 1,
  },
  fleshWound: {
    kind: 'fleshWound',
    name: 'Flesh Wound',
    type: 'slashing',
    severity: 'major',
    severityValue: 2,
  },
  severedArm: {
    kind: 'severedArm',
    name: 'Severed Arm',
    type: 'slashing',
    severity: 'critical',
    severityValue: 3,
  },
  impaled: {
    kind: 'impaled',
    name: 'Impaled',
    type: 'piercing',
    severity: 'minor',
    severityValue: 1,
  },
  blinded: {
    kind: 'blinded',
    name: 'Blinded',
    type: 'piercing',
    severity: 'major',
    severityValue: 2,
  },
  puncturedOrgan: {
    kind: 'puncturedOrgan',
    name: 'Punctured Organ',
    type: 'piercing',
    severity: 'critical',
    severityValue: 3,
  },
  dazed: {
    kind: 'dazed',
    name: 'Dazed',
    type: 'bludgeoning',
    severity: 'minor',
    severityValue: 1,
  },
  brokenLeg: {
    kind: 'brokenLeg',
    name: 'Broken Leg',
    type: 'bludgeoning',
    severity: 'major',
    severityValue: 2,
  },
  concussed: {
    kind: 'concussed',
    name: 'Concussed',
    type: 'bludgeoning',
    severity: 'critical',
    severityValue: 3,
  },
};

export function injuryKindFor(type: DamageType, severity: number): InjuryKind | null {
  const sev = severity === Severity.Minor ? 'minor' : severity === Severity.Major ? 'major' : severity === Severity.Critical ? 'critical' : null;
  if (!sev) return null;
  for (const def of Object.values(INJURY_DEFS)) {
    if (def.type === type && def.severity === sev) {
      return def.kind;
    }
  }
  return null;
}

export const DEATH_THRESHOLDS = { minor: 4, major: 3, critical: 2 } as const;
