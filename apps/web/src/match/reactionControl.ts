import {
  FIST_WEAPON_ID,
  defensePreferenceOptionsFor,
  reactionPreferenceKey,
  reactionPreferenceOptionsFor,
  type DefensePreference,
  type GameState,
  type ReactionAttackPreference,
  type SoldierState,
  type Stance,
} from '@arena/engine';
import { EQUIPMENT_GLYPHS, equipmentGlyphId } from '../tokens/glyphs';
import { escapeHtml } from './html';
import { withStanceMode, type StanceDraft } from './planning';
import {
  REACTION_DODGE_GLYPH,
  REACTION_FIST_GLYPH,
  REACTION_MODE_ICONS as MODE_ICONS,
  REACTION_MODE_LABELS as MODE_LABELS,
  renderReactionControlsHtml,
} from './reactionUi';

type StancePreference = DefensePreference | ReactionAttackPreference;

interface AvailablePreference {
  readonly preference: StancePreference;
  readonly label: string;
  readonly held: boolean;
}

export interface ReactionControlModel {
  readonly state: GameState;
  readonly selectedSoldierId: string | null;
  readonly stances: StanceDraft;
}

export interface ReactionControlOptions {
  /** Viewport box of the selected soldier's token (or planned-destination ghost). */
  anchorForSoldier(soldierId: string): DOMRect | null;
  onSetStance(soldierId: string, stance: Stance): void;
}

export interface ReactionControl {
  readonly element: HTMLElement;
  render(model: ReactionControlModel): void;
  hide(): void;
  destroy(): void;
}

const CARD_WIDTH = 304;
const CARD_ESTIMATED_HEIGHT = 360;
const BADGE_HALF_WIDTH = 58;
const BADGE_DROP = 18;
const CARD_GAP = 12;
const EDGE = 12;
/** Keep the persistent state ribbon and Lock Orders dock clear while open. */
const DOCK_CLEARANCE = 140;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function preferenceKey(preference: StancePreference): string {
  if ('kind' in preference) {
    return preference.kind === 'dodge' ? 'dodge' : `parry:${preference.itemUid}`;
  }
  return `attack:${reactionPreferenceKey(preference)}`;
}

function includedPreferences(stance: Stance): readonly StancePreference[] {
  return stance.mode === 'aggressive' ? stance.reactions : stance.defenses;
}

function withPreferences(stance: Stance, preferences: readonly StancePreference[]): Stance {
  return stance.mode === 'aggressive'
    ? { ...stance, reactions: preferences as readonly ReactionAttackPreference[] }
    : { ...stance, defenses: preferences as readonly DefensePreference[] };
}

function availablePreferences(
  soldier: SoldierState,
  mode: Stance['mode'],
): AvailablePreference[] {
  if (mode === 'aggressive') {
    return reactionPreferenceOptionsFor(soldier).map((option) => ({
      preference: option.preference,
      label: option.label,
      held: option.held,
    }));
  }
  return defensePreferenceOptionsFor(soldier).map((option) => ({
    preference: option.preference,
    label: option.label,
    held: option.held,
  }));
}

function glyphFor(preference: StancePreference, soldier: SoldierState): string {
  if ('kind' in preference) {
    if (preference.kind === 'dodge') return REACTION_DODGE_GLYPH;
    const item = [...soldier.held, ...soldier.stowed].find(
      (candidate) => candidate.uid === preference.itemUid,
    );
    return item ? EQUIPMENT_GLYPHS[equipmentGlyphId(item)] : REACTION_FIST_GLYPH;
  }
  if (preference.weaponUid === FIST_WEAPON_ID) return REACTION_FIST_GLYPH;
  const item = [...soldier.held, ...soldier.stowed].find(
    (candidate) => candidate.uid === preference.weaponUid,
  );
  return item ? EQUIPMENT_GLYPHS[equipmentGlyphId(item)] : REACTION_FIST_GLYPH;
}

function renderCard(soldier: SoldierState, stance: Stance): string {
  const mode = stance.mode;
  const available = availablePreferences(soldier, mode);
  const labelByKey = new Map(
    available.map((option) => [preferenceKey(option.preference), option]),
  );
  const included = includedPreferences(stance);
  const includedKeys = new Set(included.map(preferenceKey));
  const remaining = available.filter(
    (option) => !includedKeys.has(preferenceKey(option.preference)),
  );
  const rows = included.map((preference) => {
    const option = labelByKey.get(preferenceKey(preference));
    return {
      label: option?.label.replace(/ \(stowed\)$/, '') ?? 'Unavailable preference',
      stowed: option !== undefined && !option.held,
      glyph: glyphFor(preference, soldier),
    };
  });
  const controls = renderReactionControlsHtml({
    mode,
    rows,
    remainingLabels: remaining.map((option) => option.label),
    actions: { mode: 'set-mode', move: 'move', remove: 'remove' },
    focusKeys: {
      mode: (candidate) => `mode-${candidate}`,
      move: (direction, index) => `move-${direction}-${index}`,
      remove: (index) => `remove-${index}`,
      add: 'add',
    },
    selectRole: 'reaction-add',
  });

  return `<section class="reaction-card reaction-card--${mode}" id="reaction-card" role="dialog" aria-label="Reaction for ${escapeHtml(soldier.name)}" data-focus-key="card" tabindex="-1">
    <header class="reaction-card-head">
      <div>
        <p class="reaction-card-kicker">Reaction stance</p>
        <h2 class="reaction-card-title">${escapeHtml(soldier.name)}</h2>
      </div>
      <button type="button" class="reaction-card-close" data-action="close" aria-label="Close reaction settings" title="Close">&times;</button>
    </header>
    ${controls}
  </section>`;
}

export function createReactionControl(
  mount: HTMLElement,
  options: ReactionControlOptions,
): ReactionControl {
  const root = document.createElement('div');
  root.className = 'reaction-layer';
  root.hidden = true;
  mount.append(root);

  let model: ReactionControlModel | null = null;
  let open = false;
  let painting = false;
  let focusCardOnPaint = false;
  let pendingFocus: string | null = null;

  const selectedSoldier = (): SoldierState | null => {
    if (!model || model.selectedSoldierId === null) return null;
    const soldier = model.state.soldiers.find(
      (candidate) => candidate.id === model!.selectedSoldierId,
    );
    return soldier && soldier.alive ? soldier : null;
  };

  const stanceFor = (soldier: SoldierState): Stance =>
    model?.stances[soldier.id] ?? soldier.stance;

  const commitStance = (soldier: SoldierState, stance: Stance): void => {
    options.onSetStance(soldier.id, stance);
  };

  const layout = (): void => {
    const soldier = selectedSoldier();
    if (!soldier) return;
    const anchor = options.anchorForSoldier(soldier.id);
    if (!anchor) return;
    const mountRect = mount.getBoundingClientRect();
    const width = mountRect.width || mount.clientWidth;
    const height = mountRect.height || mount.clientHeight;
    if (width <= 0 || height <= 0) return;

    const centerX = anchor.left + anchor.width / 2 - mountRect.left;
    const anchorBottom = anchor.top + anchor.height - mountRect.top;
    const badge = root.querySelector<HTMLElement>('.reaction-badge');
    if (!badge) return;

    const half = Math.min(BADGE_HALF_WIDTH, width / 2);
    const badgeX = clamp(centerX, half, width - half);
    const badgeY = clamp(anchorBottom + BADGE_DROP, EDGE, height - 34);
    badge.style.left = `${badgeX}px`;
    badge.style.top = `${badgeY}px`;

    const card = root.querySelector<HTMLElement>('.reaction-card');
    if (!card) return;
    const bottomLimit = Math.max(EDGE + 160, height - DOCK_CLEARANCE);
    card.style.maxHeight = `${bottomLimit - EDGE}px`;
    const cardWidth = card.offsetWidth || Math.min(CARD_WIDTH, Math.max(0, width - EDGE * 2));
    const cardHeight =
      card.offsetHeight || Math.min(CARD_ESTIMATED_HEIGHT, bottomLimit - EDGE);
    const step = 34;

    if (width < 520) {
      const left = clamp(centerX - cardWidth / 2, EDGE, width - cardWidth - EDGE);
      const below = badgeY + step;
      const top =
        below + cardHeight <= bottomLimit
          ? below
          : clamp(badgeY - 12 - cardHeight, EDGE, bottomLimit - cardHeight - EDGE);
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
      return;
    }

    const tokenLeft = anchor.left - mountRect.left;
    const tokenRight = anchor.right - mountRect.left;
    let left = tokenRight + CARD_GAP;
    if (left + cardWidth > width - EDGE) {
      left = tokenLeft - CARD_GAP - cardWidth;
    }
    left = clamp(left, EDGE, width - cardWidth - EDGE);
    const top = clamp(badgeY - step, EDGE, bottomLimit - cardHeight - EDGE);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  const paint = (): void => {
    painting = true;
    try {
      root.replaceChildren();
      const soldier = selectedSoldier();
      if (!model || !soldier) {
        open = false;
        pendingFocus = null;
        focusCardOnPaint = false;
        root.hidden = true;
        return;
      }
      root.hidden = false;
      const stance = stanceFor(soldier);
      const label = MODE_LABELS[stance.mode];
      const badge = document.createElement('div');
      badge.innerHTML = `<button type="button" class="reaction-badge reaction-badge--${stance.mode}" data-action="toggle" data-focus-key="badge" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="reaction-card" aria-label="Reaction: ${label}. Edit reaction for ${escapeHtml(soldier.name)}" title="Reaction: ${label}">
        ${MODE_ICONS[stance.mode]}<span class="reaction-badge-text">${label}</span>
      </button>`;
      const badgeButton = badge.firstElementChild;
      if (badgeButton) root.append(badgeButton);
      if (open) {
        const cardHost = document.createElement('div');
        cardHost.innerHTML = renderCard(soldier, stance);
        const card = cardHost.firstElementChild;
        if (card) root.append(card);
      }
      layout();

      if (focusCardOnPaint) {
        focusCardOnPaint = false;
        pendingFocus = 'card';
      }
      if (pendingFocus !== null) {
        const key = pendingFocus;
        pendingFocus = null;
        const target =
          root.querySelector<HTMLElement>(
            `[data-focus-key="${key}"]:not(:disabled)`,
          ) ??
          root.querySelector<HTMLElement>('.reaction-badge');
        target?.focus();
      }
    } finally {
      painting = false;
    }
  };

  const close = (restoreFocus: boolean): void => {
    if (!open) return;
    open = false;
    if (restoreFocus) pendingFocus = 'badge';
    paint();
  };

  const commitPreferences = (
    soldier: SoldierState,
    stance: Stance,
    preferences: readonly StancePreference[],
    focusKey: string,
  ): void => {
    pendingFocus = focusKey;
    commitStance(soldier, withPreferences(stance, preferences));
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-action]');
    if (!button || button.disabled) return;
    const soldier = selectedSoldier();
    if (!soldier) return;
    const action = button.dataset.action;
    if (action === 'toggle') {
      if (open) {
        close(true);
      } else {
        open = true;
        focusCardOnPaint = true;
        paint();
      }
      return;
    }
    if (action === 'close') {
      close(true);
      return;
    }
    const stance = stanceFor(soldier);
    if (action === 'set-mode') {
      const mode = button.dataset.mode === 'aggressive' ? 'aggressive' : 'defensive';
      if (mode === stance.mode) return;
      pendingFocus = `mode-${mode}`;
      commitStance(soldier, withStanceMode(stance, soldier, mode));
      return;
    }
    const preferences = [...includedPreferences(stance)];
    const index = Number(button.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= preferences.length) return;
    if (action === 'remove') {
      preferences.splice(index, 1);
      const nextFocus = preferences.length === 0 ? 'add' : `remove-${Math.min(index, preferences.length - 1)}`;
      commitPreferences(soldier, stance, preferences, nextFocus);
      return;
    }
    if (action === 'move') {
      const delta = button.dataset.dir === '1' ? 1 : -1;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= preferences.length) return;
      const moved = preferences[index]!;
      preferences[index] = preferences[targetIndex]!;
      preferences[targetIndex] = moved;
      const prefix = delta === 1 ? 'move-down' : 'move-up';
      const alternate = delta === 1 ? 'move-up' : 'move-down';
      const sameDirectionEnabled =
        (delta === 1 && targetIndex < preferences.length - 1) ||
        (delta === -1 && targetIndex > 0);
      const focusKey = sameDirectionEnabled
        ? `${prefix}-${targetIndex}`
        : `${alternate}-${targetIndex}`;
      commitPreferences(soldier, stance, preferences, focusKey);
    }
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || target.dataset.role !== 'reaction-add') return;
    const soldier = selectedSoldier();
    if (!soldier) return;
    const stance = stanceFor(soldier);
    const included = includedPreferences(stance);
    const includedKeys = new Set(included.map(preferenceKey));
    const available = availablePreferences(soldier, stance.mode);
    const remaining = available.filter(
      (option) => !includedKeys.has(preferenceKey(option.preference)),
    );
    const choice = target.value === '' ? undefined : remaining[Number(target.value)];
    if (!choice) return;
    const nextIndex = included.length;
    commitPreferences(
      soldier,
      stance,
      [...included, choice.preference],
      `remove-${nextIndex}`,
    );
  });

  root.addEventListener('focusout', (event) => {
    if (!open || painting) return;
    const next = event.relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    close(false);
  });

  const onDocumentPointerDown = (event: PointerEvent): void => {
    if (!open) return;
    const target = event.target;
    if (target instanceof Node && root.contains(target)) return;
    close(false);
  };

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close(true);
    }
  };

  const onResize = (): void => layout();

  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
  window.addEventListener('resize', onResize);

  return {
    element: root,
    render: (next) => {
      const previousId = model?.selectedSoldierId ?? null;
      model = next;
      if (previousId !== next.selectedSoldierId) {
        open = false;
        pendingFocus = null;
        focusCardOnPaint = false;
      }
      paint();
    },
    hide: () => {
      model = null;
      open = false;
      pendingFocus = null;
      focusCardOnPaint = false;
      root.hidden = true;
      root.replaceChildren();
    },
    destroy: () => {
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
      window.removeEventListener('resize', onResize);
      root.remove();
    },
  };
}
