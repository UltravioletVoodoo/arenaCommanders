import { escapeHtml } from './html';
import './reactionControl.css';

export type ReactionMode = 'aggressive' | 'defensive';

export const REACTION_MODE_LABELS: Readonly<Record<ReactionMode, string>> = {
  aggressive: 'Aggressive',
  defensive: 'Defensive',
};

export const REACTION_MODE_ICONS: Readonly<Record<ReactionMode, string>> = {
  defensive: `<svg class="reaction-icon" viewBox="0 0 16 18" aria-hidden="true" focusable="false">
    <path d="M8 1.4 13.6 3.7v4.4c0 3.7-2.2 6.4-5.6 8.1-3.4-1.7-5.6-4.4-5.6-8.1V3.7L8 1.4Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M8 4.7v6.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`,
  aggressive: `<svg class="reaction-icon" viewBox="0 0 16 18" aria-hidden="true" focusable="false">
    <path d="M8 1.5 13.2 8.6H9.8v7.2H6.2V8.6H2.8L8 1.5Z" fill="currentColor"/>
  </svg>`,
};

export const REACTION_DODGE_GLYPH = `
  <path d="M4 -6.3 C7.7 -3 7.7 2.6 2.8 5.6" stroke-width="1.8"/>
  <path d="M4.2 -7.3 2.5 -5.2 5 -4.3" stroke-width="1.5"/>
  <path d="M1.6 6.6 3.5 4.6 1.1 3.5" stroke-width="1.5"/>
`;

export const REACTION_FIST_GLYPH = `
  <circle cx="0" cy="0.6" r="4.5" stroke-width="1.7"/>
  <path d="M-3.8 -2.5 H3.8 M-2 -2.5 V-6 M0 -2.5 V-6.5 M2 -2.5 V-6" stroke-width="1.5"/>
`;

export function reactionGlyphMarkup(glyph: string): string {
  return `<span class="reaction-pref-glyph" aria-hidden="true"><svg viewBox="-10 -10 20 20" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></svg></span>`;
}

export function reactionCardCopy(mode: ReactionMode): {
  readonly heading: string;
  readonly addLabel: string;
  readonly hint: string;
  readonly empty: string;
} {
  return mode === 'aggressive'
    ? {
        heading: 'Attack priority',
        addLabel: '+ Add reaction',
        hint: 'The first legal reaction attack is used.',
        empty: 'No reaction attack \u2014 will not strike back.',
      }
    : {
        heading: 'Defence priority',
        addLabel: '+ Add defence',
        hint: 'The first legal defence is used.',
        empty: 'No defence \u2014 takes the hit.',
      };
}

export interface ReactionPreferenceRowView {
  readonly label: string;
  readonly stowed: boolean;
  readonly glyph: string;
}

export interface ReactionControlsOptions {
  readonly mode: ReactionMode;
  readonly rows: readonly ReactionPreferenceRowView[];
  readonly remainingLabels: readonly string[];
  readonly extraData?: string;
  readonly actions: {
    readonly mode: string;
    readonly move: string;
    readonly remove: string;
  };
  readonly focusKeys: {
    readonly mode: (mode: ReactionMode) => string;
    readonly move: (direction: 'up' | 'down', index: number) => string;
    readonly remove: (index: number) => string;
    readonly add: string;
  };
  readonly selectRole: string;
  readonly modeGroupLabel?: string;
}

/** Shared mode capsule + ranked priority editor used in battle and muster. */
export function renderReactionControlsHtml(options: ReactionControlsOptions): string {
  const { mode, rows, remainingLabels, focusKeys, actions } = options;
  const extra = options.extraData ?? '';
  const copy = reactionCardCopy(mode);

  const modeButton = (candidate: ReactionMode): string =>
    `<button type="button" class="reaction-mode-btn reaction-mode-btn--${candidate}${mode === candidate ? ' is-active' : ''}" data-action="${actions.mode}" data-mode="${candidate}"${extra} data-focus-key="${focusKeys.mode(candidate)}" aria-pressed="${mode === candidate}">
      ${REACTION_MODE_ICONS[candidate]}<span>${REACTION_MODE_LABELS[candidate]}</span>
    </button>`;

  const rowMarkup = rows
    .map((row, index) => {
      const label = escapeHtml(row.label);
      const tag = row.stowed ? '<span class="reaction-pref-stowed">stowed</span>' : '';
      const upDisabled = index === 0 ? ' disabled' : '';
      const downDisabled = index === rows.length - 1 ? ' disabled' : '';
      return `<li class="reaction-preference">
        <span class="reaction-rank" aria-hidden="true">${index + 1}</span>
        ${reactionGlyphMarkup(row.glyph)}
        <span class="reaction-pref-label">${label}${tag}</span>
        <span class="reaction-pref-actions">
          <button type="button" class="reaction-pref-btn" data-action="${actions.move}" data-dir="-1" data-index="${index}"${extra} data-focus-key="${focusKeys.move('up', index)}" aria-label="Move ${label} up" title="Move up"${upDisabled}>&#8593;</button>
          <button type="button" class="reaction-pref-btn" data-action="${actions.move}" data-dir="1" data-index="${index}"${extra} data-focus-key="${focusKeys.move('down', index)}" aria-label="Move ${label} down" title="Move down"${downDisabled}>&#8595;</button>
          <button type="button" class="reaction-pref-btn reaction-pref-btn--remove" data-action="${actions.remove}" data-index="${index}"${extra} data-focus-key="${focusKeys.remove(index)}" aria-label="Remove ${label}" title="Remove preference">&times;</button>
        </span>
      </li>`;
    })
    .join('');

  const listMarkup =
    rows.length === 0
      ? `<p class="reaction-empty">${escapeHtml(copy.empty)}</p>`
      : `<ol class="reaction-priority-list">${rowMarkup}</ol>`;

  const addMarkup =
    remainingLabels.length > 0
      ? `<div class="reaction-add-wrap">
          <select class="reaction-add" data-role="${options.selectRole}"${extra} data-focus-key="${focusKeys.add}" aria-label="${escapeHtml(copy.addLabel.replace('+ ', '').trim())}">
            <option value="">${escapeHtml(copy.addLabel)}</option>
            ${remainingLabels
              .map(
                (label, index) =>
                  `<option value="${index}">${escapeHtml(label)}</option>`,
              )
              .join('')}
          </select>
        </div>`
      : '';

  return `<div class="reaction-mode" role="group" aria-label="${escapeHtml(options.modeGroupLabel ?? 'Reaction mode')}">
      ${modeButton('aggressive')}
      ${modeButton('defensive')}
    </div>
    <section class="reaction-priority" aria-label="${escapeHtml(copy.heading)}">
      <div class="reaction-priority-head">
        <span class="reaction-priority-title">${escapeHtml(copy.heading)}</span>
        <span class="reaction-priority-hint">${escapeHtml(copy.hint)}</span>
      </div>
      ${listMarkup}
      ${addMarkup}
    </section>`;
}
