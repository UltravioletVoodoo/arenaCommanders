export type RulebookTab = 'current' | 'original' | 'changes';

/** Parse the optional rulebook deep link from a URL hash, ignoring room links. */
export function rulebookTabFromHash(hash: string): RulebookTab | null {
  const normalized = hash.replace(/^#/, '');
  if (normalized === 'rulebook' || normalized === 'rulebook/current') return 'current';
  if (normalized === 'rulebook/original') return 'original';
  if (normalized === 'rulebook/changes') return 'changes';
  return null;
}

/** The canonical hash fragment for a rulebook tab. */
export function rulebookHash(tab: RulebookTab): string {
  if (tab === 'original') return '#rulebook/original';
  if (tab === 'changes') return '#rulebook/changes';
  return '#rulebook';
}
