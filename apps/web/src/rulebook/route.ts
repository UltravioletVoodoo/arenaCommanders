export type RulebookTab = 'current' | 'original';

/** Parse the optional rulebook deep link from a URL hash, ignoring room links. */
export function rulebookTabFromHash(hash: string): RulebookTab | null {
  const normalized = hash.replace(/^#/, '');
  if (normalized === 'rulebook' || normalized === 'rulebook/current') return 'current';
  if (normalized === 'rulebook/original') return 'original';
  return null;
}

/** The canonical hash fragment for a rulebook tab. */
export function rulebookHash(tab: RulebookTab): string {
  return tab === 'original' ? '#rulebook/original' : '#rulebook';
}
