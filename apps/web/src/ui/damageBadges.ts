import { WEAPONS, type DamageType, type WeaponId } from '@arena/engine';
import { escapeHtml } from '../match/html';
import '../styles/damageBadges.css';

const DAMAGE_LABELS: Readonly<Record<DamageType, string>> = {
  slashing: 'Slashing',
  piercing: 'Piercing',
  bludgeoning: 'Bludgeoning',
};

/**
 * Monochrome damage symbols. The badge provides the hue, so the same paths
 * also work in tooltips and future legends. Shapes differ by damage type so
 * colour is never the only cue.
 */
const DAMAGE_ICONS: Readonly<Record<DamageType, string>> = {
  slashing: `
    <path d="M2 9.5 L4.8 3.1 M5.3 10 L8.1 3.5 M8.7 9.3 L10.5 5.1" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>
  `,
  piercing: `
    <path d="M6 1 L8.5 5.7 L6 11 L3.5 5.7 Z" fill="currentColor"/>
  `,
  bludgeoning: `
    <path d="M11.2 6 L8.13 6.88 L9.68 9.68 L6.88 8.13 L6 11.2 L5.12 8.13 L2.32 9.68 L3.87 6.88 L0.8 6 L3.87 5.12 L2.32 2.32 L5.12 3.87 L6 0.8 L6.88 3.87 L9.68 2.32 L8.13 5.12 Z" fill="currentColor"/>
  `,
};

export function damageTypeLabel(type: DamageType): string {
  return DAMAGE_LABELS[type];
}

function primaryDamageTypes(id: WeaponId): readonly DamageType[] {
  const primary = WEAPONS[id].primary;
  return Array.isArray(primary) ? [...primary] : [primary as DamageType];
}

/**
 * Injury types the weapon can deal, independent of armour-only secondary
 * damage. The longsword's two modes are automatic; the longbow's bludgeoning
 * mode is its melee bash.
 */
export function weaponInjuryTypes(id: WeaponId): readonly DamageType[] {
  if (id === 'longsword') return ['slashing', 'piercing'];
  if (id === 'longbow') return ['piercing', 'bludgeoning'];
  return primaryDamageTypes(id);
}

/** Short explanation used by the badge group's accessible name and tooltip. */
export function weaponDamageSummary(id: WeaponId): string {
  switch (id) {
    case 'longsword':
      return 'Slashing or piercing — automatic by outermost armour';
    case 'dagger':
      return 'Slashing or piercing — chosen per melee attack';
    case 'longbow':
      return 'Piercing at range, or bludgeoning with the improvised bash';
    default:
      return weaponInjuryTypes(id).map(damageTypeLabel).join(' / ');
  }
}

function iconSvg(type: DamageType): string {
  return `<svg class="damage-icon" viewBox="0 0 12 12" aria-hidden="true" focusable="false">${DAMAGE_ICONS[type]}</svg>`;
}

export interface DamageBadgeOptions {
  readonly compact?: boolean;
  /** Overrides the group accessible name. */
  readonly summary?: string;
  /** Outlined treatment for armour-only secondary damage. */
  readonly secondary?: boolean;
}

export function damageBadgesHtml(
  types: readonly DamageType[],
  options: DamageBadgeOptions = {},
): string {
  const summary =
    options.summary ??
    `${options.secondary ? 'Secondary armour damage' : 'Damage'}: ${types
      .map(damageTypeLabel)
      .join(' / ')}`;
  const classNames = [
    'damage-badges',
    options.compact ? 'damage-badges--compact' : '',
    options.secondary ? 'damage-badges--secondary' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const badges = types
    .map(
      (type) =>
        `<span class="damage-badge damage-badge--${type}" data-damage-type="${type}" aria-hidden="true">${iconSvg(type)}</span>`,
    )
    .join('');
  return `<span class="${classNames}" role="img" aria-label="${escapeHtml(summary)}">${badges}</span>`;
}

/** Compact at-a-glance badges for a weapon's possible injury types. */
export function weaponDamageBadgesHtml(
  id: WeaponId,
  options: Pick<DamageBadgeOptions, 'compact'> = {},
): string {
  return damageBadgesHtml(weaponInjuryTypes(id), {
    ...(options.compact !== undefined ? { compact: options.compact } : {}),
    summary: `Damage: ${weaponDamageSummary(id)}`,
  });
}

/** Labelled legend for the armoury detail panel, including secondary use. */
export function weaponDamageDetailHtml(id: WeaponId): string {
  const secondary = WEAPONS[id].secondary;
  const secondaryUsage = id === 'longsword' ? 'slashing mode, armour only' : 'armour only';
  const secondaryNote =
    secondary === null
      ? ''
      : `<span class="damage-detail-item damage-detail-item--secondary">${damageBadgesHtml([secondary], {
          secondary: true,
          summary: `Secondary armour damage: ${damageTypeLabel(secondary)}`,
        })}<span><strong>Armour damage:</strong> ${escapeHtml(damageTypeLabel(secondary))} secondary (${escapeHtml(secondaryUsage)})</span></span>`;
  return `<div class="damage-detail">
    <span class="damage-detail-item">${weaponDamageBadgesHtml(id)}<span><strong>Damage:</strong> ${escapeHtml(weaponDamageSummary(id))}</span></span>
    ${secondaryNote}
  </div>`;
}
