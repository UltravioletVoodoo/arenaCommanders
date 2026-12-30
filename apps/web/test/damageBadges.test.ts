import { describe, expect, it } from 'vitest';
import { WEAPONS, type DamageType, type WeaponId } from '@arena/engine';
import {
  damageTypeLabel,
  weaponDamageBadgesHtml,
  weaponDamageDetailHtml,
  weaponDamageSummary,
  weaponInjuryTypes,
} from '../src/ui/damageBadges';

const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

function badgeTypes(html: string): DamageType[] {
  return [...html.matchAll(/data-damage-type="([^"]+)"/g)].map(
    (match) => match[1] as DamageType,
  );
}

describe('weapon damage badges', () => {
  it('derives each weapon injury types without treating armour secondary as a wound', () => {
    const expected: Record<WeaponId, DamageType[]> = {
      longsword: ['slashing', 'piercing'],
      axe: ['bludgeoning'],
      warhammer: ['bludgeoning'],
      katana: ['slashing'],
      spear: ['piercing'],
      dagger: ['slashing', 'piercing'],
      longbow: ['piercing', 'bludgeoning'],
      sling: ['bludgeoning'],
    };
    for (const id of WEAPON_IDS) {
      expect(weaponInjuryTypes(id), id).toEqual(expected[id]);
    }
  });

  it('shows the axe as bludgeoning only while calling out slashing as secondary armour damage', () => {
    const badges = weaponDamageBadgesHtml('axe');
    expect(badgeTypes(badges)).toEqual(['bludgeoning']);
    expect(badges).toContain('aria-label="Damage: Bludgeoning"');
    expect(badges).not.toContain('slashing');

    const detail = weaponDamageDetailHtml('axe');
    expect(detail).toContain('data-damage-type="slashing"');
    expect(detail).toContain('damage-badges--secondary');
    expect(detail).toContain('Armour damage:');
    expect(detail).toContain('armour only');
  });

  it('shows longsword and dagger as two possible wound types with distinct explanations', () => {
    expect(badgeTypes(weaponDamageBadgesHtml('longsword'))).toEqual([
      'slashing',
      'piercing',
    ]);
    expect(weaponDamageSummary('longsword')).toMatch(/automatic/i);
    expect(weaponDamageSummary('dagger')).toMatch(/chosen per melee attack/i);
    expect(weaponDamageBadgesHtml('longsword')).toContain('aria-label="Damage: Slashing or piercing');

    // Slashing is the longsword's wound type, while bludgeoning is only its
    // automatic secondary for armour damage.
    const detail = weaponDamageDetailHtml('longsword');
    expect(detail).toContain('data-damage-type="bludgeoning"');
    expect(detail).toContain('damage-badges--secondary');
    expect(detail).toContain('automatic');
  });

  it('shows the longbow ranged and melee bash types with a mode explanation', () => {
    expect(badgeTypes(weaponDamageBadgesHtml('longbow'))).toEqual([
      'piercing',
      'bludgeoning',
    ]);
    expect(weaponDamageSummary('longbow')).toMatch(/at range/i);
    expect(weaponDamageSummary('longbow')).toMatch(/improvised bash/i);
    expect(weaponDamageDetailHtml('longbow')).not.toContain('damage-badges--secondary');
    expect(damageTypeLabel('slashing')).toBe('Slashing');
  });
});
