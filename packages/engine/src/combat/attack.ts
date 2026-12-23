import type { ArmorId } from '../data/armor';
import {
  damageOutermost,
  protection,
  vulnerability,
  type ArmorStack,
} from './armor';
import type { DamageType } from './damage';
import { Severity, downgradeSeverity, severityFromRoll } from './severity';

export type Defense = 'none' | 'dodge' | 'parry';

export interface AttackInput {
  /** The attacker's d20. */
  readonly roll: number;
  /** Type used for the injury and, by default, for damaging armour. */
  readonly damageType: DamageType;
  /**
   * Primary or secondary damage may be used for the armour-damage check.
   * Defaults to the injury's damage type.
   */
  readonly armorDamageType?: DamageType;
  readonly armor: ArmorStack;
  /** A successful Dodge or Parry avoids the attack outright. */
  readonly defense?: Defense;
  /** Katana: injuries upgrade one step against an unarmoured target. */
  readonly deadly?: boolean;
  /** Warhammer: armour or a parry that prevents all damage still leaves a minor injury. */
  readonly brutal?: boolean;
  /** Dagger: piercing attacks from outside the target's vision ignore armour. */
  readonly backstab?: boolean;
  /**
   * Flurry: the final injury severity is downgraded one step after Deadly,
   * armour, and Brutal. A natural 20 therefore becomes a critical injury
   * rather than instant death (D25).
   */
  readonly downgrade?: boolean;
}

export interface AttackOutcome {
  /** Natural 1. */
  readonly miss: boolean;
  /** The outcome kills the target outright (critical with Deadly, or natural 20). */
  readonly instantDeath: boolean;
  /** Severity straight off the d20 table, before modifiers. */
  readonly baseSeverity: Severity;
  /** Final severity after Deadly, armour, and Brutal. */
  readonly severity: Severity;
  /** Damage type of the injury, or null for no injury. */
  readonly injuryType: DamageType | null;
  /**
   * Whether worn armour reduced the severity of this hit (including to zero).
   * Backstab ignores armour and never sets this.
   */
  readonly armorReduced: boolean;
  /** Armour after this hit, with any damage or failure applied. */
  readonly armor: ArmorStack;
  readonly armorDamaged: boolean;
  readonly armorFailed: ArmorId | null;
}

export function resolveAttack(input: AttackInput): AttackOutcome {
  const defense = input.defense ?? 'none';
  const rolled = severityFromRoll(input.roll);

  const untouched = {
    armor: input.armor,
    armorReduced: false,
    armorDamaged: false,
    armorFailed: null,
    baseSeverity: rolled.kind === 'miss' ? Severity.None : rolled.severity,
  } as const;

  // Natural 1: no injury, no armour damage.
  if (rolled.kind === 'miss') {
    return {
      ...untouched,
      miss: true,
      instantDeath: false,
      severity: Severity.None,
      injuryType: null,
    };
  }

  // A successful Dodge or Parry avoids the blow: no injury, no armour damage.
  // Brutal only applies to a parry, not to a dodge.
  if (defense !== 'none') {
    const severity = input.brutal && defense === 'parry' ? Severity.Minor : Severity.None;
    return {
      ...untouched,
      miss: false,
      instantDeath: false,
      severity,
      injuryType: severity > 0 ? input.damageType : null,
    };
  }

  const baseSeverity = rolled.severity;

  // Natural 20 normally kills outright. Armour does not soften it, and with
  // no injury to reduce there is no armour damage either. Under Flurry the
  // death severity is downgraded to a critical injury instead (D25).
  if (baseSeverity === Severity.Death) {
    const severity = input.downgrade ? downgradeSeverity(Severity.Death) : Severity.Death;
    return {
      ...untouched,
      miss: false,
      instantDeath: severity === Severity.Death,
      severity,
      injuryType: input.damageType,
    };
  }

  let severity: Severity = baseSeverity;

  // Deadly: only against a target wearing no armour at all.
  if (input.deadly && input.armor.length === 0) {
    severity = Math.min(Severity.Death, severity + 1) as Severity;
  }

  // Armour reduces severity by its protection, floored at none. Backstab
  // ignores armour completely.
  const severityBeforeArmor = severity;
  if (!input.backstab) {
    severity = Math.max(Severity.None, severity - protection(input.armor, input.damageType)) as Severity;
  }
  const armorReduced = severity < severityBeforeArmor;

  // Armour takes damage when the hit type matches the outermost layer's
  // vulnerability, even if the injury was reduced to nothing. The attacker
  // may use primary or secondary damage for this check.
  let armor = input.armor;
  let armorDamaged = false;
  let armorFailed: ArmorId | null = null;

  if (!input.backstab && input.armor.length > 0) {
    const checkType = input.armorDamageType ?? input.damageType;
    if (vulnerability(input.armor) === checkType) {
      const result = damageOutermost(input.armor);
      armor = result.stack;
      armorDamaged = true;
      armorFailed = result.failed;
    }
  }

  // Brutal: armour or a parry that would have prevented all damage instead
  // leaves a minor injury.
  if (input.brutal && severity === Severity.None) {
    severity = Severity.Minor;
  }

  // Flurry: the final severity is downgraded one step after every other
  // modifier, so Deadly can still reach Death and then drop to Critical.
  if (input.downgrade) {
    severity = downgradeSeverity(severity);
  }

  return {
    miss: false,
    instantDeath: severity === Severity.Death,
    baseSeverity,
    severity,
    injuryType: severity > 0 ? input.damageType : null,
    armorReduced,
    armor,
    armorDamaged,
    armorFailed,
  };
}
