import {
  AMMO,
  ARMOR_ORDER,
  TOOL_IDS,
  WEAPON_IDS,
  type ArmorId,
  type MusterDefensePreference,
  type MusterReactionPreference,
  type MusterStance,
  type PlayerId,
  type TileId,
  type ToolId,
  type WeaponId,
} from '@arena/engine';
import { escapeHtml } from '../match/html';
import {
  REACTION_DODGE_GLYPH,
  REACTION_FIST_GLYPH,
  REACTION_MODE_LABELS,
  renderReactionControlsHtml,
} from '../match/reactionUi';
import { PRESETS, getPreset, type PresetId } from '../match/presets';
import { randomSeed } from '../match/session';
import { EQUIPMENT_GLYPHS } from '../tokens/glyphs';
import { renderMusterFigureSvg } from '../tokens/render';
import { buttonClass } from '../ui/button';
import {
  AMMO_NOTES,
  shopItemDescription,
  shopItemMeta,
} from './catalog';
import {
  weaponDamageBadgesHtml,
  weaponDamageDetailHtml,
} from '../ui/damageBadges';
import {
  ammoGlyphSvg,
  armorGlyphSvg,
  gearGlyphSvg,
  shopGlyphSvg,
} from './musterIcons';
import {
  ARROW_BUNDLE_COST,
  ARROW_BUNDLE_SIZE,
  BULLET_BUNDLE_SIZE,
  MAX_CARRIED_ITEMS,
  MAX_NAME_LENGTH,
  MUSTER_BUDGET,
  addArmor,
  addItem,
  armorName,
  blankRoster,
  changeAmmo,
  checkDeployment,
  clearDeployment,
  coinsLeft,
  deploySoldier,
  finalizeRoster,
  itemName,
  moveItem,
  musterDefenseOptions,
  musterPreferenceKey,
  musterReactionOptions,
  musterStanceFor,
  normalizeDeployment,
  remainingStock,
  removeArmor,
  removeItem,
  renameSoldier,
  rosterCost,
  rosterFromPreset,
  setMusterStance,
  setMusterStanceMode,
  shopItemCost,
  shopItemName,
  soldierStats,
  stockRemaining,
  undeploySoldier,
  validateRoster,
  type CarryZone,
  type MusterRoster,
  type MusterSoldier,
  type MusterStanceOption,
  type Placement,
  type RosterEdit,
  type ShopItem,
} from './roster';
import { createDeploymentView } from './deploymentView';
import './muster.css';

export interface MusterViewOptions {
  /** Called when the general deploys with a valid roster, after all four soldiers are placed. */
  readonly onBegin: (roster: MusterRoster, seed: number | null) => void;
  /** Called when the general leaves mustering without starting a battle. */
  readonly onBack: () => void;
  /** Called after any roster edit or re-render with the current draft. */
  readonly onChange?: (roster: MusterRoster) => void;
}

export interface MusterOpenOptions {
  /** Saved roster draft to restore. */
  readonly initialRoster?: MusterRoster;
  /** Single-player battle seed to edit; omit for online mustering. */
  readonly seed?: number;
  /** Engine seat whose default soldier names this general drafts for. */
  readonly player?: PlayerId;
  /** Alias for the engine seat, matching the online room terminology. */
  readonly seat?: PlayerId;
}

export interface MusterView {
  readonly element: HTMLElement;
  /** Show the muster board with an optional restored draft or single-player seed. */
  open(options?: MusterOpenOptions): void;
  hide(): void;
  isOpen(): boolean;
  getRoster(): MusterRoster;
}

type ArmoryTab = 'weapons' | 'armor' | 'gear' | 'ammo';
type DropZone = 'soldier' | 'held' | 'stowed' | 'armor';
type MusterPreference = MusterDefensePreference | MusterReactionPreference;
type FeedbackTone = 'info' | 'error';
type AmmoType = 'arrow' | 'bullet';
type MusterStage = 'muster' | 'deploy';

/** A shop row the player can select: gear from the racks or a bundle of ammunition. */
type ArmoryPick = ShopItem | { readonly kind: 'ammo'; readonly id: AmmoType };

interface Feedback {
  readonly tone: FeedbackTone;
  readonly text: string;
}

type DragPayload =
  | { readonly type: 'shop'; readonly item: ArmoryPick }
  | {
      readonly type: 'move';
      readonly soldierIndex: number;
      readonly from: CarryZone;
      readonly itemIndex: number;
    };

const TABS: readonly { readonly id: ArmoryTab; readonly label: string }[] = [
  { id: 'weapons', label: 'Weapons' },
  { id: 'armor', label: 'Armour' },
  { id: 'gear', label: 'Gear' },
  { id: 'ammo', label: 'Ammo' },
];

const TAB_ITEMS: Readonly<Record<Exclude<ArmoryTab, 'ammo'>, readonly ShopItem[]>> = {
  weapons: WEAPON_IDS.map((id) => ({ kind: 'weapon', id })),
  armor: ARMOR_ORDER.map((id) => ({ kind: 'armor', id })),
  gear: TOOL_IDS.map((id) => ({ kind: 'tool', id })),
};

const AMMO_BUNDLES: readonly ArmoryPick[] = [
  { kind: 'ammo', id: 'arrow' },
  { kind: 'ammo', id: 'bullet' },
];

function samePick(a: ArmoryPick, b: ArmoryPick): boolean {
  return a.kind === b.kind && a.id === b.id;
}

function pickFromDataset(element: HTMLElement | null): ArmoryPick | null {
  if (!element) return null;
  const kind = element.dataset.kind;
  const id = element.dataset.id;
  if (kind === 'ammo' && (id === 'arrow' || id === 'bullet')) {
    return { kind: 'ammo', id };
  }
  if (kind === 'weapon' && WEAPON_IDS.includes(id as WeaponId)) {
    return { kind: 'weapon', id: id as WeaponId };
  }
  if (kind === 'tool' && TOOL_IDS.includes(id as ToolId)) {
    return { kind: 'tool', id: id as ToolId };
  }
  if (kind === 'armor' && ARMOR_ORDER.includes(id as ArmorId)) {
    return { kind: 'armor', id: id as ArmorId };
  }
  return null;
}

function numberFromDataset(element: HTMLElement | null, key: string): number | null {
  const raw = element?.dataset[key];
  if (raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

function coinLabel(count: number): string {
  return `${count} coin${count === 1 ? '' : 's'}`;
}

function priceLabel(cost: number): string {
  return cost === 0 ? 'free' : coinLabel(cost);
}

function bundleLabel(count: number): string {
  return `${count} bundle${count === 1 ? '' : 's'}`;
}

function pickName(pick: ArmoryPick): string {
  if (pick.kind === 'ammo') return pick.id === 'arrow' ? 'Arrow bundle' : 'Bullet bundle';
  return shopItemName(pick);
}

function pickCost(pick: ArmoryPick): number {
  if (pick.kind === 'ammo') return pick.id === 'arrow' ? ARROW_BUNDLE_COST : 0;
  return shopItemCost(pick);
}

function pickStock(roster: MusterRoster, pick: ArmoryPick): number {
  if (pick.kind === 'ammo') {
    const remaining = remainingStock(roster);
    return pick.id === 'arrow' ? remaining.arrowBundles : remaining.bulletBundles;
  }
  return stockRemaining(roster, pick);
}

function pickDescription(pick: ArmoryPick): string {
  if (pick.kind === 'ammo') return AMMO_NOTES[pick.id];
  return shopItemDescription(pick);
}

function pickMeta(pick: ArmoryPick): string {
  if (pick.kind === 'ammo') {
    const bundle = pick.id === 'arrow' ? ARROW_BUNDLE_SIZE : BULLET_BUNDLE_SIZE;
    const unit = pick.id === 'arrow' ? 'arrow' : 'bullet';
    const weight = bundle * AMMO[pick.id].weight;
    return `${priceLabel(pickCost(pick))} · ${bundle} ${unit}s · ${weight} lb`;
  }
  return `${priceLabel(pickCost(pick))} · ${shopItemMeta(pick)}`;
}

function customFeedback(tone: FeedbackTone, text: string): Feedback {
  return { tone, text };
}

function stanceOptionsFor(
  soldier: MusterSoldier,
  mode: MusterStance['mode'],
): readonly MusterStanceOption<MusterPreference>[] {
  return mode === 'aggressive'
    ? (musterReactionOptions(soldier) as readonly MusterStanceOption<MusterPreference>[])
    : (musterDefenseOptions(soldier) as readonly MusterStanceOption<MusterPreference>[]);
}

function stancePreferences(
  stance: MusterStance,
): readonly MusterPreference[] {
  return stance.mode === 'aggressive' ? stance.reactions : stance.defenses;
}

function withStancePreferences(
  stance: MusterStance,
  preferences: readonly MusterPreference[],
): MusterStance {
  return stance.mode === 'aggressive'
    ? { ...stance, reactions: preferences as readonly MusterReactionPreference[] }
    : { ...stance, defenses: preferences as readonly MusterDefensePreference[] };
}

function musterPreferenceGlyph(preference: MusterPreference): string {
  if ('kind' in preference) {
    if (preference.kind === 'dodge') return REACTION_DODGE_GLYPH;
    return EQUIPMENT_GLYPHS[preference.item.id];
  }
  if (preference.weapon.kind === 'fist') return REACTION_FIST_GLYPH;
  return EQUIPMENT_GLYPHS[preference.weapon.id];
}

/**
 * The interactive muster screen: four soldier cards on the left, the player's
 * own shop on the right. All rules live in roster.ts; this module only renders
 * and translates pointer/keyboard actions into immutable roster edits.
 */
export function createMusterView(options: MusterViewOptions): MusterView {
  const root = document.createElement('div');
  root.className = 'muster-screen';
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute('aria-label', 'Muster your army');

  let open = false;
  let player: PlayerId = 0;
  let stage: MusterStage = 'muster';
  let roster: MusterRoster = blankRoster(player);
  let tab: ArmoryTab = 'weapons';
  let selected: ArmoryPick | null = null;
  let presetId: PresetId | null = null;
  let presetModified = false;
  let feedback: Feedback | null = null;
  let preview: Feedback | null = null;
  let dragPayload: DragPayload | null = null;
  let hoveredDetail: ArmoryPick | null = null;
  let lastStatusHtml = '';
  let seedEnabled = false;
  let seedText = '';
  let seedError: string | null = null;

  // The muster board and the deployment board are separate stages of the same
  // draft. The deployment board is built once and simply hidden while shopping.
  const musterStageEl = document.createElement('div');
  musterStageEl.className = 'muster-stage';
  const deployment = createDeploymentView({
    onPlace: (soldierIndex, tile) => handleDeploymentPlace(soldierIndex, tile),
    onUnplace: (soldierIndex) => handleDeploymentUnplace(soldierIndex),
    onBack: () => backToMuster(),
    onStart: () => handleReady(),
  });
  root.append(musterStageEl, deployment.element);

  /* ------------------------------------------------------------------ */
  /* Preview and status                                                   */
  /* ------------------------------------------------------------------ */

  function movedItem(payload: Extract<DragPayload, { type: 'move' }>): string {
    const soldier = roster.soldiers[payload.soldierIndex];
    const items = soldier ? (payload.from === 'held' ? soldier.held : soldier.stowed) : [];
    const item = items[payload.itemIndex];
    return item ? itemName(item) : 'Item';
  }

  function markEdited(): void {
    if (presetId) presetModified = true;
  }

  function viewEdit(
    payload: DragPayload,
    soldierIndex: number,
    zone: DropZone,
  ): RosterEdit {
    if (payload.type === 'shop') {
      const item = payload.item;
      if (item.kind === 'ammo') {
        if (zone !== 'soldier') {
          return {
            roster,
            changed: false,
            error: 'Ammunition goes straight onto a soldier, not into hands, pack or armour.',
          };
        }
        return changeAmmo(roster, soldierIndex, item.id, 1);
      }
      if (item.kind === 'armor') {
        if (zone === 'armor' || zone === 'soldier') return addArmor(roster, soldierIndex, item.id);
        return {
          roster,
          changed: false,
          error: 'Armour goes in an armour slot or onto a soldier, not into hands or pack.',
        };
      }
      if (zone === 'armor') {
        return { roster, changed: false, error: 'Only armour goes in the armour slots.' };
      }
      const placement: Placement = zone === 'held' ? 'held' : zone === 'stowed' ? 'stowed' : 'auto';
      return item.kind === 'weapon'
        ? addItem(roster, soldierIndex, { kind: 'weapon', id: item.id }, placement)
        : addItem(roster, soldierIndex, { kind: 'tool', id: item.id }, placement);
    }

    if (zone === 'armor') {
      return { roster, changed: false, error: 'Items move between hands, pack and soldiers only.' };
    }
    const placement: Placement = zone === 'held' ? 'held' : zone === 'stowed' ? 'stowed' : 'auto';
    return moveItem(
      roster,
      payload.soldierIndex,
      payload.from,
      payload.itemIndex,
      soldierIndex,
      placement,
    );
  }

  function previewMessage(
    edit: RosterEdit,
    payload: DragPayload,
    soldierIndex: number,
  ): Feedback | null {
    if (!edit.changed) {
      return edit.error ? customFeedback('error', edit.error) : null;
    }
    const soldier = roster.soldiers[soldierIndex];
    if (!soldier) return null;
    if (payload.type === 'shop' && payload.item.kind === 'ammo') {
      const cost = pickCost(payload.item);
      return customFeedback(
        'info',
        `${pickName(payload.item)} → ${soldier.name} · ${cost === 0 ? 'free' : coinLabel(cost)}`,
      );
    }
    const destination =
      edit.placed === 'held' ? 'hands' : edit.placed === 'stowed' ? 'pack' : 'armour';
    if (payload.type === 'shop') {
      const cost = pickCost(payload.item);
      return customFeedback(
        'info',
        `${pickName(payload.item)} → ${soldier.name}'s ${destination} · ${coinLabel(cost)}`,
      );
    }
    return customFeedback(
      'info',
      `Move ${movedItem(payload)} → ${soldier.name}'s ${destination} · no cost`,
    );
  }

  function previewFor(
    payload: DragPayload,
    soldierIndex: number,
    zone: DropZone,
  ): Feedback | null {
    return previewMessage(viewEdit(payload, soldierIndex, zone), payload, soldierIndex);
  }

  function statusInfo(): Feedback {
    if (preview) return preview;
    if (feedback) return feedback;
    if (selected) {
      const where =
        selected.kind === 'ammo'
          ? "click a soldier's figure, drag it onto a soldier, or press 1–4."
          : 'click a highlighted slot, drag it onto a soldier, or press 1–4.';
      return customFeedback('info', `Placing ${pickName(selected)} — ${where}`);
    }
    return customFeedback(
      'info',
      'Choose gear from the armory, then click a highlighted slot or drag it onto a soldier.',
    );
  }

  function statusHtml(): string {
    const info = statusInfo();
    return `<span class="muster-status-text ${info.tone === 'error' ? 'is-error' : ''}">${escapeHtml(info.text)}</span>`;
  }

  function updateStatus(force = false): void {
    const html = statusHtml();
    if (!force && html === lastStatusHtml) return;
    lastStatusHtml = html;
    const status = root.querySelector<HTMLElement>('#muster-status');
    if (status) status.innerHTML = html;
  }

  function setPreviewFromZone(zone: HTMLElement): void {
    const soldierIndex = numberFromDataset(zone, 'soldier');
    const drop = zone.dataset.drop as DropZone | undefined;
    const payload: DragPayload | null = dragPayload
      ? dragPayload
      : selected
        ? { type: 'shop', item: selected }
        : null;
    if (soldierIndex === null || !drop || !payload) {
      if (preview !== null) {
        preview = null;
        updateStatus();
      }
      return;
    }
    const next = previewFor(payload, soldierIndex, drop);
    if (next?.text === preview?.text && next?.tone === preview?.tone) return;
    preview = next;
    updateStatus();
  }

  function clearPreview(): void {
    if (preview === null) return;
    preview = null;
    updateStatus();
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                            */
  /* ------------------------------------------------------------------ */

  function focusKeyOfActive(): string | undefined {
    const active = document.activeElement;
    return active instanceof HTMLElement ? active.dataset.focusKey : undefined;
  }

  function focusByKey(key: string): boolean {
    const nodes = [...root.querySelectorAll<HTMLElement>('[data-focus-key]')];
    const target = nodes.find((node) => node.dataset.focusKey === key);
    if (!target) return false;
    if ('disabled' in target && (target as HTMLButtonElement).disabled) return false;
    target.focus();
    return true;
  }

  function render(focusKey?: string): void {
    const restore = focusKey ?? focusKeyOfActive();
    preview = null;
    hoveredDetail = null;
    if (stage === 'deploy') {
      const entering = deployment.element.hidden;
      dragPayload = null;
      root.classList.remove('is-dragging');
      musterStageEl.hidden = true;
      musterStageEl.innerHTML = '';
      deployment.element.hidden = false;
      if (entering) root.scrollTop = 0;
      lastStatusHtml = '';
      renderDeployment();
      options.onChange?.(roster);
      return;
    }
    const leavingDeploy = !deployment.element.hidden;
    deployment.element.hidden = true;
    musterStageEl.hidden = false;
    if (leavingDeploy) root.scrollTop = 0;
    if (
      selected &&
      (pickStock(roster, selected) <= 0 || pickCost(selected) > coinsLeft(roster))
    ) {
      selected = null;
    }
    musterStageEl.innerHTML = shellHtml();
    root.classList.toggle('is-dragging', dragPayload !== null);
    lastStatusHtml = '';
    updateStatus(true);
    if (restore && !focusByKey(restore)) focusByKey(`tab-${tab}`);
    options.onChange?.(roster);
  }

  function renderDeployment(): void {
    const validation = validateRoster(roster, player);
    const check = checkDeployment(roster, player);
    deployment.render({
      player,
      roster,
      check,
      canStart: validation.valid && check.valid,
      rosterError: validation.valid ? null : (validation.errors[0] ?? 'This roster is not ready.'),
    });
  }

  function handleDeploymentPlace(soldierIndex: number, tile: TileId): void {
    const edit = deploySoldier(roster, soldierIndex, tile, player);
    if (!edit.changed) return;
    roster = edit.roster;
    markEdited();
    feedback = null;
    render();
  }

  function handleDeploymentUnplace(soldierIndex: number): void {
    const edit = undeploySoldier(roster, soldierIndex);
    if (!edit.changed) return;
    roster = edit.roster;
    markEdited();
    feedback = null;
    render();
  }

  function eligibilityFor(soldierIndex: number): Record<DropZone, boolean> {
    const keys: DropZone[] = ['soldier', 'held', 'stowed', 'armor'];
    if (selected === null) return { soldier: false, held: false, stowed: false, armor: false };
    const result = {} as Record<DropZone, boolean>;
    for (const zone of keys) result[zone] = viewEdit({ type: 'shop', item: selected }, soldierIndex, zone).changed;
    return result;
  }

  function zoneA11y(zone: DropZone, eligible: boolean, soldierIndex: number): string {
    if (!eligible || selected === null) return '';
    const soldier = roster.soldiers[soldierIndex];
    if (!soldier) return '';
    const label = pickName(selected);
    const where =
      zone === 'soldier'
        ? `on ${soldier.name}`
        : zone === 'armor'
          ? `in ${soldier.name}'s armour slots`
          : zone === 'held'
            ? `in ${soldier.name}'s hands`
            : `in ${soldier.name}'s pack`;
    return `role="button" tabindex="0" data-focus-key="zone-${soldierIndex}-${zone}" aria-label="${escapeHtml(`Place ${label} ${where}`)}"`;
  }

  function zoneClasses(base: string, eligible: boolean): string {
    return `${base} drop-zone${eligible ? ' is-eligible' : ''}`;
  }

  function chipHtml(
    soldierIndex: number,
    soldier: MusterSoldier,
    zone: CarryZone,
    itemIndex: number,
  ): string {
    const items = zone === 'held' ? soldier.held : soldier.stowed;
    const item = items[itemIndex];
    if (!item) return '';
    const label = itemName(item);
    const damageBadges =
      item.kind === 'weapon' ? weaponDamageBadgesHtml(item.id, { compact: true }) : '';
    const mine = `soldier-${soldierIndex}-${zone}-${itemIndex}`;
    const wantZone: CarryZone = zone === 'held' ? 'stowed' : 'held';
    const toggle = moveItem(roster, soldierIndex, zone, itemIndex, soldierIndex, wantZone);
    const actionLabel =
      zone === 'held'
        ? `Move ${label} to ${soldier.name}'s pack`
        : `Move ${label} to ${soldier.name}'s hands`;
    const toggleDisabled = !toggle.changed;
    const toggleTitle = toggle.changed ? actionLabel : toggle.error ?? actionLabel;

    return `<span class="muster-chip" draggable="true" data-drag-kind="move" data-soldier="${soldierIndex}" data-zone="${zone}" data-item-index="${itemIndex}">
      <span class="chip-glyph" aria-hidden="true">${gearGlyphSvg(item)}</span>
      ${damageBadges}
      <span class="chip-name">${escapeHtml(label)}</span>
      <button type="button" class="chip-btn chip-move" data-action="toggle-item" data-soldier="${soldierIndex}" data-zone="${zone}" data-index="${itemIndex}" data-focus-key="${mine}-toggle" aria-label="${escapeHtml(actionLabel)}" title="${escapeHtml(toggleTitle)}" ${toggleDisabled ? 'disabled' : ''}>${zone === 'held' ? '↓' : '↑'}</button>
      <button type="button" class="chip-btn chip-remove" data-action="remove-item" data-soldier="${soldierIndex}" data-zone="${zone}" data-index="${itemIndex}" data-focus-key="${mine}-remove" aria-label="${escapeHtml(`Remove ${label} from ${soldier.name}`)}" title="Remove — refunds coins and stock">×</button>
    </span>`;
  }

  function armorChipHtml(soldierIndex: number, soldier: MusterSoldier, layer: ArmorId): string {
    const label = armorName(layer);
    return `<span class="armor-chip" data-armor="${layer}">
      <span class="armor-chip-glyph" aria-hidden="true">${armorGlyphSvg(layer)}</span>
      <span class="armor-chip-name">${escapeHtml(label)}</span>
      <button type="button" class="chip-btn chip-remove" data-action="remove-armor" data-soldier="${soldierIndex}" data-armor="${layer}" data-focus-key="armor-remove-${soldierIndex}-${layer}" aria-label="${escapeHtml(`Remove ${label} from ${soldier.name}`)}" title="Remove — refunds coins and stock">×</button>
    </span>`;
  }

  function ammoControlHtml(
    soldierIndex: number,
    soldier: MusterSoldier,
    type: 'arrow' | 'bullet',
  ): string {
    const bundle = type === 'arrow' ? ARROW_BUNDLE_SIZE : BULLET_BUNDLE_SIZE;
    const label = type === 'arrow' ? 'Arrows' : 'Bullets';
    const count = type === 'arrow' ? soldier.arrows : soldier.bullets;
    const less = changeAmmo(roster, soldierIndex, type, -1);
    const more = changeAmmo(roster, soldierIndex, type, 1);
    const unit = type === 'arrow' ? 'arrow' : 'bullet';
    const costNote = type === 'arrow' ? '1 coin' : 'free';
    const minusTitle = less.changed ? `Remove ${bundle} ${label.toLowerCase()}` : less.error ?? '';
    const plusTitle = more.changed
      ? `Add ${bundle} ${label.toLowerCase()} (${costNote})`
      : more.error ?? '';

    return `<div class="ammo-control" role="group" aria-label="${escapeHtml(`${soldier.name} ${label.toLowerCase()}`)}">
      <span class="ammo-name">${label}</span>
      <button type="button" class="ammo-step" data-action="ammo" data-soldier="${soldierIndex}" data-ammo="${type}" data-delta="-1" data-focus-key="ammo-${soldierIndex}-${type}-minus" aria-label="${escapeHtml(`Remove ${bundle} ${unit}s from ${soldier.name}`)}" title="${escapeHtml(minusTitle)}" ${less.changed ? '' : 'disabled'}>−</button>
      <span class="ammo-value" aria-label="${escapeHtml(`${soldier.name} has ${count} ${label.toLowerCase()}`)}">${count}</span>
      <button type="button" class="ammo-step" data-action="ammo" data-soldier="${soldierIndex}" data-ammo="${type}" data-delta="1" data-focus-key="ammo-${soldierIndex}-${type}-plus" aria-label="${escapeHtml(`Add ${bundle} ${unit}s to ${soldier.name}`)}" title="${escapeHtml(plusTitle)}" ${more.changed ? '' : 'disabled'}>+</button>
    </div>`;
  }

  function stanceSectionHtml(
    soldierIndex: number,
    soldier: MusterSoldier,
  ): string {
    const stance = musterStanceFor(soldier);
    const mode = stance.mode;
    const options = stanceOptionsFor(soldier, mode);
    const optionByKey = new Map(
      options.map((option) => [musterPreferenceKey(option.preference), option]),
    );
    const included = stancePreferences(stance);
    const includedKeys = new Set(included.map(musterPreferenceKey));
    const remaining = options.filter(
      (option) => !includedKeys.has(musterPreferenceKey(option.preference)),
    );
    const name = escapeHtml(soldier.name.trim() || `soldier ${soldierIndex + 1}`);
    const rows = included.map((preference) => {
      const option = optionByKey.get(musterPreferenceKey(preference));
      return {
        label: option?.label.replace(/ \(stowed\)$/, '') ?? 'Unavailable preference',
        stowed: option !== undefined && !option.held,
        glyph: musterPreferenceGlyph(preference),
      };
    });
    const controls = renderReactionControlsHtml({
      mode,
      rows,
      remainingLabels: remaining.map((option) => option.label),
      extraData: ` data-soldier="${soldierIndex}"`,
      actions: { mode: 'stance-mode', move: 'stance-move', remove: 'stance-remove' },
      focusKeys: {
        mode: (candidate) => `stance-mode-${soldierIndex}-${candidate}`,
        move: (direction, index) => `stance-move-${direction}-${soldierIndex}-${index}`,
        remove: (index) => `stance-remove-${soldierIndex}-${index}`,
        add: `stance-add-${soldierIndex}`,
      },
      selectRole: 'stance-add',
      modeGroupLabel: `Reaction stance mode for ${soldier.name.trim() || `soldier ${soldierIndex + 1}`}`,
    });

    return `<section class="slot-group stance-group" data-stance="${soldierIndex}" aria-label="${name}'s reaction stance">
      <div class="slot-heading"><span>Reaction stance</span><span>${REACTION_MODE_LABELS[mode]}</span></div>
      <section class="reaction-card reaction-card--${mode} muster-reaction-card" aria-label="Reaction for ${name}">
        ${controls}
      </section>
    </section>`;
  }

  function cardHtml(soldierIndex: number): string {
    const soldier = roster.soldiers[soldierIndex];
    if (!soldier) return '';
    const stats = soldierStats(soldier);
    const eligible = eligibilityFor(soldierIndex);
    const name = escapeHtml(soldier.name);
    const labelName = escapeHtml(soldier.name.trim() || `soldier ${soldierIndex + 1}`);

    const carried = [...soldier.held, ...soldier.stowed];
    const hasBow = carried.some((item) => item.kind === 'weapon' && item.id === 'longbow');
    const hasSling = carried.some((item) => item.kind === 'weapon' && item.id === 'sling');
    const showArrows = hasBow || soldier.arrows > 0;
    const showBullets = hasSling || soldier.bullets > 0;
    const ammoHtml =
      showArrows || showBullets
        ? `<div class="soldier-ammo">
            ${showArrows ? ammoControlHtml(soldierIndex, soldier, 'arrow') : ''}
            ${showBullets ? ammoControlHtml(soldierIndex, soldier, 'bullet') : ''}
          </div>`
        : '';

    const heldChips = soldier.held
      .map((_, index) => chipHtml(soldierIndex, soldier, 'held', index))
      .join('');
    const heldEmpty =
      soldier.held.length === 0
        ? `<span class="slot-empty">Weapons &amp; tools go here</span>`
        : '';
    const stowedChips = soldier.stowed
      .map((_, index) => chipHtml(soldierIndex, soldier, 'stowed', index))
      .join('');
    const armorSlots = ARMOR_ORDER.map((layer) =>
      soldier.armor.includes(layer)
        ? armorChipHtml(soldierIndex, soldier, layer)
        : `<span class="armor-slot armor-slot--empty"><span class="armor-plus" aria-hidden="true">+</span>${escapeHtml(armorName(layer))}</span>`,
    ).join('');

    const figureLabel = eligible.soldier && selected
      ? `Equip ${pickName(selected)} on ${soldier.name}`
      : 'Soldier figure';

    return `<article class="muster-card" data-soldier-index="${soldierIndex}" aria-label="${labelName}'s kit">
      <header class="soldier-head">
        <span class="soldier-index" aria-hidden="true">${soldierIndex + 1}</span>
        <label class="soldier-name-field">
          <span class="sr-only">Name for soldier ${soldierIndex + 1}</span>
          <input class="soldier-name" data-name="${soldierIndex}" data-focus-key="name-${soldierIndex}" type="text" maxlength="${MAX_NAME_LENGTH}" value="${name}" autocomplete="off" spellcheck="false" />
        </label>
        <span class="soldier-cost" title="Coins spent on this soldier">${stats.cost} coin${stats.cost === 1 ? '' : 's'}</span>
      </header>

      <div class="soldier-body">
        <div class="${zoneClasses('soldier-figure', eligible.soldier)}" data-drop="soldier" data-soldier="${soldierIndex}" aria-label="${escapeHtml(figureLabel)}" ${zoneA11y('soldier', eligible.soldier, soldierIndex)}>
          ${renderMusterFigureSvg(soldier.armor, soldier.held)}
        </div>
        <div class="soldier-slots">
          <section class="slot-group">
            <div class="slot-heading"><span>In hand</span><span>${stats.handsUsed}/2 hands</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--hands', eligible.held)}" data-drop="held" data-soldier="${soldierIndex}" ${zoneA11y('held', eligible.held, soldierIndex)}>
              ${heldChips}${heldEmpty}
            </div>
          </section>
          <section class="slot-group">
            <div class="slot-heading"><span>Pack</span><span>${stats.carried}/${MAX_CARRIED_ITEMS} items</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--pack', eligible.stowed)}" data-drop="stowed" data-soldier="${soldierIndex}" ${zoneA11y('stowed', eligible.stowed, soldierIndex)}>
              ${stowedChips}
            </div>
          </section>
          <section class="slot-group">
            <div class="slot-heading"><span>Armour</span><span>${soldier.armor.length}/3 layers</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--armor', eligible.armor)}" data-drop="armor" data-soldier="${soldierIndex}" ${zoneA11y('armor', eligible.armor, soldierIndex)}>
              ${armorSlots}
            </div>
          </section>
          ${stanceSectionHtml(soldierIndex, soldier)}
        </div>
      </div>

      <div class="soldier-lower">
        ${ammoHtml}
        <div class="soldier-stats" aria-label="${labelName} loadout summary">
          <span title="Total carried weight; 20 lb / 60 lb / 120 lb raise encumbrance"><b>${stats.weight}</b> lb</span>
          <span title="Movement speed from encumbrance level ${stats.encumbrance}">Speed <b>${stats.speed}</b></span>
          <span title="Chance a d4 Dodge succeeds">Dodge <b>${stats.dodgePercent}%</b></span>
        </div>
      </div>
    </article>`;
  }

  function armoryItemHtml(pick: ArmoryPick, coins: number): string {
    const remaining = pickStock(roster, pick);
    const cost = pickCost(pick);
    const available = remaining > 0 && cost <= coins;
    const isSelected = selected !== null && samePick(selected, pick);
    const label = pickName(pick);
    const shortfall = cost - coins;
    const stockText =
      remaining <= 0
        ? 'Sold out'
        : shortfall > 0
          ? `${coinLabel(shortfall)} short`
          : pick.kind === 'ammo'
            ? `${bundleLabel(remaining)} left`
            : `${remaining} left`;
    const meta = pickMeta(pick);
    const glyph = pick.kind === 'ammo' ? ammoGlyphSvg(pick.id) : shopGlyphSvg(pick);
    const damageBadges =
      pick.kind === 'weapon' ? weaponDamageBadgesHtml(pick.id) : '';
    const disabledAttr = available ? '' : `disabled aria-disabled="true"`;

    return `<button type="button" class="armory-item${isSelected ? ' is-selected' : ''}${available ? '' : ' is-unavailable'}" data-action="select-item" data-kind="${pick.kind}" data-id="${pick.id}" data-focus-key="armory-${pick.kind}-${pick.id}" draggable="${available}" aria-pressed="${isSelected}" ${disabledAttr}>
      <span class="armory-item-glyph" data-kind="${pick.kind}" aria-hidden="true">${glyph}</span>
      <span class="armory-item-copy">
        <span class="armory-item-top"><span class="armory-item-title"><strong>${escapeHtml(label)}</strong>${damageBadges}</span><span class="armory-stock${available ? '' : ' is-out'}">${escapeHtml(stockText)}</span></span>
        <span class="armory-item-meta">${escapeHtml(meta)}</span>
      </span>
    </button>`;
  }

  function armoryListHtml(coins: number): string {
    if (tab === 'ammo') return AMMO_BUNDLES.map((item) => armoryItemHtml(item, coins)).join('');
    return TAB_ITEMS[tab].map((item) => armoryItemHtml(item, coins)).join('');
  }

  function detailHtmlFor(pick: ArmoryPick): string {
    const damageDetail =
      pick.kind === 'weapon' ? weaponDamageDetailHtml(pick.id) : '';
    return `<div class="armory-detail-head">
        <strong>${escapeHtml(pickName(pick))}</strong>
      </div>
      ${damageDetail}
      <p class="armory-detail-text">${escapeHtml(pickDescription(pick))}</p>`;
  }

  function defaultDetailForTab(): ArmoryPick | null {
    if (tab === 'ammo') return AMMO_BUNDLES[0] ?? null;
    return TAB_ITEMS[tab][0] ?? null;
  }

  function armoryDetailHtml(): string {
    const pick = hoveredDetail ?? selected ?? defaultDetailForTab();
    return pick ? detailHtmlFor(pick) : '';
  }

  function updateArmoryDetail(): void {
    const pick = hoveredDetail ?? selected ?? defaultDetailForTab();
    const detail = root.querySelector<HTMLElement>('#armory-detail');
    if (pick && detail) detail.innerHTML = detailHtmlFor(pick);
  }

  function setHoveredDetail(pick: ArmoryPick | null): void {
    if (pick === null ? hoveredDetail === null : hoveredDetail !== null && samePick(hoveredDetail, pick)) {
      return;
    }
    hoveredDetail = pick;
    updateArmoryDetail();
  }

  function armoryHtml(): string {
    const coins = coinsLeft(roster);
    const tabLabel = TABS.find((entry) => entry.id === tab)?.label ?? '';
    const tabs = TABS.map(
      (entry) =>
        `<button type="button" role="tab" id="armory-tab-${entry.id}" class="armory-tab" data-action="tab" data-tab="${entry.id}" data-focus-key="tab-${entry.id}" aria-selected="${entry.id === tab}" aria-controls="armory-panel">${entry.label}</button>`,
    ).join('');

    return `<aside class="muster-armory" aria-label="Armory">
      <header class="armory-head">
        <p class="muster-kicker">Your shop</p>
        <h2 class="armory-title">Armory</h2>
      </header>
      <div class="armory-tabs" role="tablist" aria-label="Armory categories">${tabs}</div>
      <div class="armory-list" id="armory-panel" role="tabpanel" aria-labelledby="armory-tab-${tab}" aria-label="${tabLabel}">
        ${armoryListHtml(coins)}
      </div>
      <div class="armory-detail" id="armory-detail" aria-live="polite">${armoryDetailHtml()}</div>
    </aside>`;
  }

  function shellHtml(): string {
    const spent = rosterCost(roster);
    const coins = MUSTER_BUDGET - spent;
    const validation = validateRoster(roster, player);
    const cards = roster.soldiers.map((_, index) => cardHtml(index)).join('');
    const presets = PRESETS.map((preset) => {
      const isLoaded = preset.id === presetId;
      const label = isLoaded && presetModified ? `${preset.name} (edited)` : preset.name;
      return `<option value="${preset.id}"${isLoaded ? ' selected' : ''} title="${escapeHtml(preset.description)}">${escapeHtml(label)}</option>`;
    }).join('');
    const dirty = JSON.stringify(roster) !== JSON.stringify(blankRoster(player));
    const clearButton = dirty
      ? `<button type="button" class="${buttonClass()}" data-action="clear" data-focus-key="clear" title="Empty all four soldiers and return every item to your shop">Clear</button>`
      : '';
    const firstError = seedError ?? validation.errors[0] ?? '';
    const errorHtml = firstError
      ? `<span class="muster-error-line" role="alert">${escapeHtml(firstError)}</span>`
      : '';
    const seedField = seedEnabled
      ? `<label class="muster-seed-field">
          <span>Seed (optional)</span>
          <input id="muster-seed" type="text" inputmode="numeric" autocomplete="off" placeholder="Random" value="${escapeHtml(seedText)}" data-focus-key="seed"${seedError ? ' aria-invalid="true"' : ''} />
        </label>`
      : '';

    return `<div class="muster-shell">
      <header class="muster-header">
        <div class="muster-heading">
          <p class="muster-kicker">Muster · Player ${player + 1}</p>
          <h1 class="muster-title">Equip your four soldiers</h1>
        </div>
        <div class="muster-tools">
          ${seedField}
          <label class="muster-preset-field">
            <span>Preset</span>
            <select id="muster-preset" data-focus-key="preset">
              <option value="">Choose a preset…</option>
              ${presets}
            </select>
          </label>
          ${clearButton}
          <div class="muster-purse${coins === 0 ? ' is-spent' : ''}" aria-label="${escapeHtml(`${coins} of ${MUSTER_BUDGET} coins left`)}">
            <strong class="purse-value">${coins}</strong>
            <span class="purse-unit">/ ${MUSTER_BUDGET} coins</span>
          </div>
        </div>
      </header>

      <div class="muster-body">
        <section class="muster-cards" aria-label="Your four soldiers">${cards}</section>
        ${armoryHtml()}
      </div>

      <footer class="muster-footer">
        <button type="button" class="${buttonClass()}" data-action="back" data-focus-key="back">← Main menu</button>
        <div class="muster-status" id="muster-status" aria-live="polite"></div>
        <div class="muster-footer-actions">
          ${errorHtml}
          <button type="button" class="${buttonClass({ variant: 'primary' })}" data-action="deploy" data-focus-key="deploy" ${validation.valid ? '' : 'disabled'}>Deploy soldiers →</button>
        </div>
      </footer>
    </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                              */
  /* ------------------------------------------------------------------ */

  function resetDraft(): void {
    stage = 'muster';
    roster = blankRoster(player);
    tab = 'weapons';
    selected = null;
    presetId = null;
    presetModified = false;
    feedback = null;
    preview = null;
    dragPayload = null;
    hoveredDetail = null;
    seedError = null;
    deployment.reset();
    deployment.element.hidden = true;
    musterStageEl.hidden = false;
    root.classList.remove('is-dragging');
  }

  function rememberRoster(next: RosterEdit, successMessage?: string): boolean {
    if (next.changed) {
      roster = next.roster;
      markEdited();
      feedback = successMessage ? customFeedback('info', successMessage) : null;
      return true;
    }
    if (next.error) feedback = customFeedback('error', next.error);
    return false;
  }

  function placeOnZone(soldierIndex: number, zone: DropZone, payload: DragPayload): void {
    const edit = viewEdit(payload, soldierIndex, zone);
    const message = previewMessage(edit, payload, soldierIndex);
    dragPayload = null;
    if (edit.changed) {
      roster = edit.roster;
      markEdited();
      feedback = message;
      if (payload.type === 'shop') selected = null;
    } else if (edit.error) {
      feedback = customFeedback('error', edit.error);
    }
    render();
  }

  function parseSeed(): { readonly seed: number } | { readonly error: string } {
    const raw = seedText.trim();
    if (raw === '') return { seed: randomSeed() };
    if (/^\d+$/.test(raw)) return { seed: Number(raw) >>> 0 };
    return { error: 'Seed must be a non-negative whole number, or left blank.' };
  }

  function parseCurrentSeed(): { readonly ok: true; readonly seed: number | null } | { readonly ok: false } {
    if (!seedEnabled) return { ok: true, seed: null };
    const parsed = parseSeed();
    if ('error' in parsed) {
      seedError = parsed.error;
      feedback = customFeedback('error', parsed.error);
      return { ok: false };
    }
    seedError = null;
    return { ok: true, seed: parsed.seed };
  }

  /** Leave the armory for the board and place all four soldiers. */
  function goToDeploy(): void {
    const validation = validateRoster(roster, player);
    if (!validation.valid) {
      feedback = customFeedback('error', validation.errors[0] ?? 'This roster is not ready.');
      render('deploy');
      return;
    }
    if (!parseCurrentSeed().ok) {
      stage = 'muster';
      render('seed');
      return;
    }
    stage = 'deploy';
    selected = null;
    preview = null;
    feedback = null;
    dragPayload = null;
    hoveredDetail = null;
    deployment.reset();
    root.classList.remove('is-dragging');
    render();
    deployment.focus();
  }

  function backToMuster(): void {
    stage = 'muster';
    deployment.reset();
    render('deploy');
  }

  function handleReady(): void {
    const parsed = parseCurrentSeed();
    if (!parsed.ok) {
      // Defensive: the seed was checked before entering deployment.
      stage = 'muster';
      render('seed');
      return;
    }
    const validation = validateRoster(roster, player);
    const check = checkDeployment(roster, player);
    if (!validation.valid || !check.valid) {
      if (!validation.valid) {
        feedback = customFeedback('error', validation.errors[0] ?? 'This roster is not ready.');
      }
      render();
      return;
    }
    beginBattle(parsed.seed);
  }

  function hideView(): void {
    open = false;
    stage = 'muster';
    root.hidden = true;
    dragPayload = null;
    hoveredDetail = null;
    root.classList.remove('is-dragging');
    preview = null;
    deployment.reset();
    deployment.element.hidden = true;
    musterStageEl.hidden = false;
  }

  function beginBattle(seed: number | null): void {
    const deployed = finalizeRoster(roster, player);
    hideView();
    options.onBegin(deployed, seed);
  }

  function loadPreset(id: PresetId): void {
    const preset = getPreset(id);
    // Every player places their own soldiers, so loading a preset fills kits
    // only and leaves all four soldiers waiting in the deployment tray.
    roster = clearDeployment(rosterFromPreset(id, player));
    presetId = id;
    presetModified = false;
    selected = null;
    feedback = customFeedback('info', `Loaded preset: ${preset.name}. Every soldier can still be edited.`);
    render('preset');
  }

  function handleAction(action: string, element: HTMLElement): void {
    switch (action) {
      case 'tab': {
        const next = element.dataset.tab as ArmoryTab | undefined;
        if (!next || !TABS.some((entry) => entry.id === next) || next === tab) return;
        tab = next;
        selected = null;
        feedback = null;
        render(`tab-${tab}`);
        return;
      }
      case 'select-item': {
        const item = pickFromDataset(element);
        if (!item) return;
        selected = selected !== null && samePick(selected, item) ? null : item;
        feedback = null;
        render(element.dataset.focusKey);
        return;
      }
      case 'clear': {
        roster = blankRoster(player);
        presetId = null;
        presetModified = false;
        selected = null;
        feedback = customFeedback('info', 'Roster cleared to four empty soldiers.');
        render('clear');
        return;
      }
      case 'back': {
        options.onBack();
        return;
      }
      case 'deploy': {
        goToDeploy();
        return;
      }
      case 'remove-item': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const index = numberFromDataset(element, 'index');
        const zone = element.dataset.zone as CarryZone | undefined;
        if (soldierIndex === null || index === null || (zone !== 'held' && zone !== 'stowed')) return;
        rememberRoster(removeItem(roster, soldierIndex, zone, index));
        render();
        return;
      }
      case 'toggle-item': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const index = numberFromDataset(element, 'index');
        const zone = element.dataset.zone as CarryZone | undefined;
        if (soldierIndex === null || index === null || (zone !== 'held' && zone !== 'stowed')) return;
        const to: CarryZone = zone === 'held' ? 'stowed' : 'held';
        const edit = moveItem(roster, soldierIndex, zone, index, soldierIndex, to);
        if (edit.changed) {
          roster = edit.roster;
          markEdited();
          feedback = null;
        } else if (edit.error) {
          feedback = customFeedback('error', edit.error);
        }
        render();
        return;
      }
      case 'remove-armor': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const armor = element.dataset.armor as ArmorId | undefined;
        if (soldierIndex === null || !armor || !ARMOR_ORDER.includes(armor)) return;
        rememberRoster(removeArmor(roster, soldierIndex, armor));
        render();
        return;
      }
      case 'ammo': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const delta = numberFromDataset(element, 'delta');
        const type = element.dataset.ammo;
        if (soldierIndex === null || delta === null || (type !== 'arrow' && type !== 'bullet')) return;
        rememberRoster(changeAmmo(roster, soldierIndex, type, delta));
        render(element.dataset.focusKey);
        return;
      }
      case 'stance-mode': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const mode = element.dataset.mode;
        if (
          soldierIndex === null ||
          (mode !== 'aggressive' && mode !== 'defensive')
        ) {
          return;
        }
        const edit = setMusterStanceMode(roster, soldierIndex, mode);
        if (!edit.changed) return;
        roster = edit.roster;
        markEdited();
        feedback = null;
        render(`stance-mode-${soldierIndex}-${mode}`);
        return;
      }
      case 'stance-move': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const index = numberFromDataset(element, 'index');
        const dir = numberFromDataset(element, 'dir');
        if (soldierIndex === null || index === null || (dir !== -1 && dir !== 1)) return;
        const soldier = roster.soldiers[soldierIndex];
        if (!soldier) return;
        const stance = musterStanceFor(soldier);
        const preferences = [...stancePreferences(stance)];
        const targetIndex = index + dir;
        if (index < 0 || index >= preferences.length) return;
        if (targetIndex < 0 || targetIndex >= preferences.length) return;
        const moved = preferences[index]!;
        preferences[index] = preferences[targetIndex]!;
        preferences[targetIndex] = moved;
        const edit = setMusterStance(
          roster,
          soldierIndex,
          withStancePreferences(stance, preferences),
        );
        if (!edit.changed) return;
        roster = edit.roster;
        markEdited();
        feedback = null;
        const prefix = dir === 1 ? 'move-down' : 'move-up';
        const alternate = dir === 1 ? 'move-up' : 'move-down';
        const sameDirectionEnabled =
          (dir === 1 && targetIndex < preferences.length - 1) ||
          (dir === -1 && targetIndex > 0);
        const focusDir = sameDirectionEnabled ? prefix : alternate;
        render(`stance-${focusDir}-${soldierIndex}-${targetIndex}`);
        return;
      }
      case 'stance-remove': {
        const soldierIndex = numberFromDataset(element, 'soldier');
        const index = numberFromDataset(element, 'index');
        if (soldierIndex === null || index === null) return;
        const soldier = roster.soldiers[soldierIndex];
        if (!soldier) return;
        const stance = musterStanceFor(soldier);
        const preferences = [...stancePreferences(stance)];
        if (index < 0 || index >= preferences.length) return;
        preferences.splice(index, 1);
        const edit = setMusterStance(
          roster,
          soldierIndex,
          withStancePreferences(stance, preferences),
        );
        if (!edit.changed) return;
        roster = edit.roster;
        markEdited();
        feedback = null;
        const focusKey =
          preferences.length === 0
            ? `stance-add-${soldierIndex}`
            : `stance-remove-${soldierIndex}-${Math.min(index, preferences.length - 1)}`;
        render(focusKey);
        return;
      }
      default:
        return;
    }
  }

  function handleDropZoneClick(zone: HTMLElement): void {
    if (!selected) return;
    const chosen = selected;
    const soldierIndex = numberFromDataset(zone, 'soldier');
    const drop = zone.dataset.drop as DropZone | undefined;
    if (soldierIndex === null || !drop) return;
    const edit = viewEdit({ type: 'shop', item: chosen }, soldierIndex, drop);
    if (edit.changed) {
      roster = edit.roster;
      markEdited();
      feedback = previewMessage(edit, { type: 'shop', item: chosen }, soldierIndex);
      selected = null;
      render(`armory-${chosen.kind}-${chosen.id}`);
      return;
    }
    if (edit.error) feedback = customFeedback('error', edit.error);
    render();
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                               */
  /* ------------------------------------------------------------------ */

  root.addEventListener('click', (event) => {
    if (stage !== 'muster') return;
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionElement = target.closest<HTMLElement>('[data-action]');
    if (actionElement && root.contains(actionElement)) {
      if (actionElement.hasAttribute('disabled')) return;
      handleAction(actionElement.dataset.action ?? '', actionElement);
      return;
    }

    if (target.closest('.soldier-name')) return;
    const zone = target.closest<HTMLElement>('[data-drop]');
    if (zone && root.contains(zone)) handleDropZoneClick(zone);
  });

  root.addEventListener('input', (event) => {
    if (stage !== 'muster') return;
    const target = event.target;
    if (target instanceof HTMLInputElement && target.id === 'muster-seed') {
      seedText = target.value;
      if (seedError) {
        seedError = null;
        target.removeAttribute('aria-invalid');
        const actions = root.querySelector<HTMLElement>('.muster-footer-actions');
        const existing = actions?.querySelector<HTMLElement>('.muster-error-line');
        const rosterError = validateRoster(roster, player).errors[0] ?? '';
        if (rosterError) {
          if (existing) existing.textContent = rosterError;
          else actions?.insertAdjacentHTML(
            'afterbegin',
            `<span class="muster-error-line" role="alert">${escapeHtml(rosterError)}</span>`,
          );
        } else {
          existing?.remove();
        }
        feedback = null;
        updateStatus();
      }
      return;
    }
    if (!(target instanceof HTMLInputElement) || !target.classList.contains('soldier-name')) return;
    const index = numberFromDataset(target, 'name');
    if (index === null) return;
    roster = renameSoldier(roster, index, target.value);
    markEdited();
    // The input itself already reflects the typed name; avoid re-rendering and
    // stealing the caret. Cost and stats do not depend on a soldier's name.
    feedback = null;
    updateStatus();
  });

  root.addEventListener('change', (event) => {
    if (stage !== 'muster') return;
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    if (target.dataset.role === 'stance-add') {
      const soldierIndex = numberFromDataset(target, 'soldier');
      if (soldierIndex === null) return;
      const soldier = roster.soldiers[soldierIndex];
      if (!soldier) return;
      const stance = musterStanceFor(soldier);
      const included = stancePreferences(stance);
      const includedKeys = new Set(included.map(musterPreferenceKey));
      const remaining = stanceOptionsFor(soldier, stance.mode).filter(
        (option) => !includedKeys.has(musterPreferenceKey(option.preference)),
      );
      const choice =
        target.value === '' ? undefined : remaining[Number(target.value)];
      if (!choice) return;
      const preferences = [...included, choice.preference];
      const edit = setMusterStance(
        roster,
        soldierIndex,
        withStancePreferences(stance, preferences),
      );
      if (!edit.changed) return;
      roster = edit.roster;
      markEdited();
      feedback = null;
      render(`stance-remove-${soldierIndex}-${preferences.length - 1}`);
      return;
    }
    if (target.id !== 'muster-preset') return;
    const id = target.value;
    if (!id || !PRESETS.some((preset) => preset.id === id)) return;
    loadPreset(id as PresetId);
  });

  root.addEventListener('keydown', (event) => {
    if (stage !== 'muster') return;
    if (event.key === 'Escape') {
      if (selected) {
        event.preventDefault();
        selected = null;
        preview = null;
        feedback = null;
        render('preset');
      }
      return;
    }

    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('input, select, textarea')) return;

    if (event.key === 'Enter' || event.key === ' ') {
      const zone = target.closest<HTMLElement>('[data-drop][tabindex="0"]');
      if (zone && !target.closest('[data-action]')) {
        event.preventDefault();
        handleDropZoneClick(zone);
      }
      return;
    }

    if (selected && !event.ctrlKey && !event.metaKey && !event.altKey && /^[1-4]$/.test(event.key)) {
      event.preventDefault();
      const soldierIndex = Number(event.key) - 1;
      handleDropZoneClickForSoldier(soldierIndex);
    }
  });

  function handleDropZoneClickForSoldier(soldierIndex: number): void {
    if (!selected) return;
    const chosen = selected;
    const payload: DragPayload = { type: 'shop', item: chosen };
    const edit = viewEdit(payload, soldierIndex, 'soldier');
    if (edit.changed) {
      roster = edit.roster;
      markEdited();
      feedback = previewMessage(edit, payload, soldierIndex);
      selected = null;
      render(`armory-${chosen.kind}-${chosen.id}`);
      return;
    }
    if (edit.error) feedback = customFeedback('error', edit.error);
    render();
  }

  root.addEventListener('dragstart', (event) => {
    if (stage !== 'muster') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const dragEvent = event as DragEvent;
    const chip = target.closest<HTMLElement>('.muster-chip[data-drag-kind="move"]');
    if (chip && root.contains(chip)) {
      const soldierIndex = numberFromDataset(chip, 'soldier');
      const itemIndex = numberFromDataset(chip, 'itemIndex');
      const from = chip.dataset.zone as CarryZone | undefined;
      if (soldierIndex === null || itemIndex === null || (from !== 'held' && from !== 'stowed')) return;
      dragPayload = { type: 'move', soldierIndex, from, itemIndex };
      const dataTransfer = dragEvent.dataTransfer;
      if (dataTransfer) {
        dataTransfer.effectAllowed = 'move';
        dataTransfer.setData('text/plain', movedItem(dragPayload));
      }
      root.classList.add('is-dragging');
      return;
    }

    const itemButton = target.closest<HTMLElement>('.armory-item[data-action="select-item"]');
    if (!itemButton || !root.contains(itemButton)) return;
    const item = pickFromDataset(itemButton);
    if (!item) return;
    const probe = viewEdit({ type: 'shop', item }, 0, 'soldier');
    // Do not start a drag for stock or coin failures that no soldier could accept.
    const affordable = pickCost(item) <= coinsLeft(roster) && pickStock(roster, item) > 0;
    if (!affordable && !probe.changed) {
      event.preventDefault();
      return;
    }
    dragPayload = { type: 'shop', item };
    const dataTransfer = dragEvent.dataTransfer;
    if (dataTransfer) {
      dataTransfer.effectAllowed = 'copy';
      dataTransfer.setData('text/plain', pickName(item));
    }
    root.classList.add('is-dragging');
  });

  root.addEventListener('dragover', (event) => {
    if (stage !== 'muster' || !dragPayload) return;
    const target = event.target;
    const zone = target instanceof Element ? target.closest<HTMLElement>('[data-drop]') : null;
    if (!zone || !root.contains(zone)) {
      clearPreview();
      return;
    }
    event.preventDefault();
    const dragEvent = event as DragEvent;
    if (dragEvent.dataTransfer) {
      dragEvent.dataTransfer.dropEffect = dragPayload.type === 'shop' ? 'copy' : 'move';
    }
    setPreviewFromZone(zone);
  });

  root.addEventListener('drop', (event) => {
    if (stage !== 'muster' || !dragPayload) return;
    const target = event.target;
    const zone = target instanceof Element ? target.closest<HTMLElement>('[data-drop]') : null;
    if (!zone || !root.contains(zone)) return;
    event.preventDefault();
    const soldierIndex = numberFromDataset(zone, 'soldier');
    const drop = zone.dataset.drop as DropZone | undefined;
    if (soldierIndex === null || !drop) return;
    placeOnZone(soldierIndex, drop, dragPayload);
  });

  root.addEventListener('dragend', () => {
    if (stage !== 'muster') return;
    dragPayload = null;
    root.classList.remove('is-dragging');
    clearPreview();
  });

  root.addEventListener('pointerover', (event) => {
    if (stage !== 'muster') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (dragPayload) return;

    // Hover or keyboard focus previews any armory item's description, including
    // items the shop cannot currently sell.
    const itemButton = target.closest<HTMLElement>('.armory-item[data-action="select-item"]');
    if (itemButton) setHoveredDetail(pickFromDataset(itemButton));
    else if (!target.closest('.armory-detail')) setHoveredDetail(null);

    const zone = target.closest<HTMLElement>('[data-drop]');
    if (zone && root.contains(zone) && selected) setPreviewFromZone(zone);
    else clearPreview();
  });

  root.addEventListener('pointerleave', () => {
    if (stage !== 'muster') return;
    setHoveredDetail(null);
    if (!dragPayload) clearPreview();
  });

  root.addEventListener('focusin', (event) => {
    if (stage !== 'muster' || dragPayload) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const itemButton = target.closest<HTMLElement>('.armory-item[data-action="select-item"]');
    setHoveredDetail(itemButton ? pickFromDataset(itemButton) : null);
    const zone = target.closest<HTMLElement>('[data-drop][tabindex="0"]');
    if (zone && target === zone && selected) setPreviewFromZone(zone);
    else clearPreview();
  });

  root.addEventListener('focusout', (event) => {
    if (stage !== 'muster') return;
    const next = (event as FocusEvent).relatedTarget;
    if (!(next instanceof Node) || !root.contains(next)) {
      setHoveredDetail(null);
      clearPreview();
    }
  });

  return {
    element: root,
    open: (options: MusterOpenOptions = {}) => {
      player = options.player ?? options.seat ?? 0;
      resetDraft();
      if (options.initialRoster) roster = normalizeDeployment(options.initialRoster, player);
      seedEnabled = options.seed !== undefined;
      seedText = seedEnabled ? String(options.seed) : '';
      open = true;
      root.hidden = false;
      render();
      root.focus({ preventScroll: true });
    },
    hide: hideView,
    isOpen: () => open,
    getRoster: () => roster,
  };
}
