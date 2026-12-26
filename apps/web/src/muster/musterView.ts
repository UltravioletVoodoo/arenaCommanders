import {
  ARMOR_ORDER,
  TOOL_IDS,
  WEAPON_IDS,
  type ArmorId,
  type PlayerId,
  type ToolId,
  type WeaponId,
} from '@arena/engine';
import { escapeHtml } from '../match/html';
import { PRESETS, getPreset, type PresetId } from '../match/presets';
import { randomSeed } from '../match/session';
import { renderMusterFigureSvg } from '../tokens/render';
import {
  AMMO_NOTES,
  shopItemDescription,
  shopItemFacts,
  shopItemMeta,
} from './catalog';
import {
  ammoGlyphSvg,
  armorGlyphSvg,
  gearGlyphSvg,
  shopGlyphSvg,
} from './musterIcons';
import {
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
  coinsLeft,
  finalizeRoster,
  itemName,
  moveItem,
  remainingStock,
  removeArmor,
  removeItem,
  renameSoldier,
  rosterCost,
  rosterFromPreset,
  shopItemCost,
  shopItemName,
  soldierStats,
  stockRemaining,
  validateRoster,
  type CarryZone,
  type MusterRoster,
  type MusterSoldier,
  type Placement,
  type RosterEdit,
  type ShopItem,
} from './roster';
import './muster.css';

export interface MusterViewOptions {
  /** Called when the general confirms deployment with a valid roster. */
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
type FeedbackTone = 'info' | 'error';

interface Feedback {
  readonly tone: FeedbackTone;
  readonly text: string;
}

type DragPayload =
  | { readonly type: 'shop'; readonly item: ShopItem }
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

function sameShopItem(a: ShopItem, b: ShopItem): boolean {
  return a.kind === b.kind && a.id === b.id;
}

function shopItemFromDataset(element: HTMLElement | null): ShopItem | null {
  if (!element) return null;
  const kind = element.dataset.kind;
  const id = element.dataset.id;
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

function bundleLabel(count: number): string {
  return `${count} bundle${count === 1 ? '' : 's'}`;
}

function customFeedback(tone: FeedbackTone, text: string): Feedback {
  return { tone, text };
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
  let roster: MusterRoster = blankRoster(player);
  let tab: ArmoryTab = 'weapons';
  let selected: ShopItem | null = null;
  let feedback: Feedback | null = null;
  let preview: Feedback | null = null;
  let confirming = false;
  let confirmWarnings: readonly string[] = [];
  let dragPayload: DragPayload | null = null;
  let hoveredDetail: ShopItem | null = null;
  let lastStatusHtml = '';
  let seedEnabled = false;
  let seedText = '';
  let seedError: string | null = null;
  let pendingBattleSeed: number | null = null;

  /* ------------------------------------------------------------------ */
  /* Preview and status                                                   */
  /* ------------------------------------------------------------------ */

  function movedItem(payload: Extract<DragPayload, { type: 'move' }>): string {
    const soldier = roster.soldiers[payload.soldierIndex];
    const items = soldier ? (payload.from === 'held' ? soldier.held : soldier.stowed) : [];
    const item = items[payload.itemIndex];
    return item ? itemName(item) : 'Item';
  }

  function viewEdit(
    payload: DragPayload,
    soldierIndex: number,
    zone: DropZone,
  ): RosterEdit {
    if (payload.type === 'shop') {
      const item = payload.item;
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
    const destination =
      edit.placed === 'held' ? 'hands' : edit.placed === 'stowed' ? 'pack' : 'armour';
    if (payload.type === 'shop') {
      const cost = shopItemCost(payload.item);
      return customFeedback(
        'info',
        `${shopItemName(payload.item)} → ${soldier.name}'s ${destination} · ${coinLabel(cost)}`,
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
      return customFeedback(
        'info',
        `Placing ${shopItemName(selected)} — click a highlighted slot, drag it onto a soldier, or press 1–4.`,
      );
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
    if (
      selected &&
      (stockRemaining(roster, selected) <= 0 || shopItemCost(selected) > coinsLeft(roster))
    ) {
      selected = null;
    }
    root.innerHTML = shellHtml();
    root.classList.toggle('is-dragging', dragPayload !== null);
    lastStatusHtml = '';
    updateStatus(true);
    if (restore && !focusByKey(restore)) focusByKey(`tab-${tab}`);
    options.onChange?.(roster);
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
    const label = shopItemName(selected);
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

  function cardHtml(soldierIndex: number): string {
    const soldier = roster.soldiers[soldierIndex];
    if (!soldier) return '';
    const stats = soldierStats(soldier);
    const eligible = eligibilityFor(soldierIndex);
    const name = escapeHtml(soldier.name);
    const labelName = escapeHtml(soldier.name.trim() || `soldier ${soldierIndex + 1}`);
    const handSpace = 2 - stats.handsUsed;
    const packSpace = MAX_CARRIED_ITEMS - stats.carried;

    const heldChips = soldier.held
      .map((_, index) => chipHtml(soldierIndex, soldier, 'held', index))
      .join('');
    const heldEmpty =
      soldier.held.length === 0
        ? `<span class="slot-empty">Weapons &amp; tools go here</span>`
        : '';
    const handFree =
      handSpace > 0 && soldier.held.length > 0
        ? `<span class="slot-empty slot-empty--hint">${handSpace} hand${handSpace === 1 ? '' : 's'} free</span>`
        : '';
    const stowedChips = soldier.stowed
      .map((_, index) => chipHtml(soldierIndex, soldier, 'stowed', index))
      .join('');
    const packHint =
      packSpace > 0
        ? `<span class="slot-empty slot-empty--hint">${packSpace} item slot${packSpace === 1 ? '' : 's'} free</span>`
        : '';
    const armorSlots = ARMOR_ORDER.map((layer) =>
      soldier.armor.includes(layer)
        ? armorChipHtml(soldierIndex, soldier, layer)
        : `<span class="armor-slot armor-slot--empty"><span class="armor-plus" aria-hidden="true">+</span>${escapeHtml(armorName(layer))}</span>`,
    ).join('');

    const figureLabel = eligible.soldier && selected
      ? `Equip ${shopItemName(selected)} on ${soldier.name}`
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
          <span class="figure-caption">${soldier.armor.length === 0 ? 'Unarmoured' : `${soldier.armor.length} armour layer${soldier.armor.length === 1 ? '' : 's'}`}</span>
        </div>
        <div class="soldier-slots">
          <section class="slot-group">
            <div class="slot-heading"><span>In hand</span><span>${stats.handsUsed}/2 hands</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--hands', eligible.held)}" data-drop="held" data-soldier="${soldierIndex}" ${zoneA11y('held', eligible.held, soldierIndex)}>
              ${heldChips}${heldEmpty}${handFree}
            </div>
          </section>
          <section class="slot-group">
            <div class="slot-heading"><span>Pack</span><span>${stats.carried}/${MAX_CARRIED_ITEMS} items</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--pack', eligible.stowed)}" data-drop="stowed" data-soldier="${soldierIndex}" ${zoneA11y('stowed', eligible.stowed, soldierIndex)}>
              ${stowedChips}${packHint}
            </div>
          </section>
          <section class="slot-group">
            <div class="slot-heading"><span>Armour</span><span>${soldier.armor.length}/3 layers</span></div>
            <div class="${zoneClasses('slot-zone slot-zone--armor', eligible.armor)}" data-drop="armor" data-soldier="${soldierIndex}" ${zoneA11y('armor', eligible.armor, soldierIndex)}>
              ${armorSlots}
            </div>
          </section>
        </div>
      </div>

      <div class="soldier-lower">
        <div class="soldier-ammo">
          ${ammoControlHtml(soldierIndex, soldier, 'arrow')}
          ${ammoControlHtml(soldierIndex, soldier, 'bullet')}
        </div>
        <div class="soldier-stats" aria-label="${labelName} loadout summary">
          <span title="Total carried weight; 20 lb / 60 lb / 120 lb raise encumbrance"><b>${stats.weight}</b> lb</span>
          <span title="Movement speed from encumbrance level ${stats.encumbrance}">Speed <b>${stats.speed}</b></span>
          <span title="Chance a d4 Dodge succeeds">Dodge <b>${stats.dodgePercent}%</b></span>
        </div>
      </div>
    </article>`;
  }

  function armoryItemHtml(item: ShopItem, coins: number): string {
    const remaining = stockRemaining(roster, item);
    const cost = shopItemCost(item);
    const available = remaining > 0 && cost <= coins;
    const isSelected = selected !== null && sameShopItem(selected, item);
    const label = shopItemName(item);
    const shortfall = cost - coins;
    const stockText =
      remaining <= 0
        ? 'Sold out'
        : shortfall > 0
          ? `${coinLabel(shortfall)} short`
          : `${remaining} left`;
    const title = `${label} — ${shopItemFacts(item)}. ${shopItemDescription(item)}`;
    const meta = `${coinLabel(cost)} · ${shopItemMeta(item)}`;
    const disabledAttr = available
      ? ''
      : `disabled aria-disabled="true"`;

    return `<button type="button" class="armory-item${isSelected ? ' is-selected' : ''}${available ? '' : ' is-unavailable'}" data-action="select-item" data-kind="${item.kind}" data-id="${item.id}" data-focus-key="armory-${item.kind}-${item.id}" draggable="${available}" aria-pressed="${isSelected}" ${disabledAttr} title="${escapeHtml(title)}">
      <span class="armory-item-glyph" data-kind="${item.kind}" aria-hidden="true">${shopGlyphSvg(item)}</span>
      <span class="armory-item-copy">
        <span class="armory-item-top"><strong>${escapeHtml(label)}</strong><span class="armory-stock${available ? '' : ' is-out'}">${escapeHtml(stockText)}</span></span>
        <span class="armory-item-meta">${escapeHtml(meta)}</span>
      </span>
    </button>`;
  }

  function ammoPanelHtml(): string {
    const remaining = remainingStock(roster);
    const card = (
      type: 'arrow' | 'bullet',
      label: string,
      left: string,
      note: string,
    ): string => `<div class="ammo-shop-card">
      <div class="ammo-shop-head">
        <span class="ammo-shop-glyph" aria-hidden="true">${ammoGlyphSvg(type)}</span>
        <div><strong>${label}</strong><span>${escapeHtml(left)}</span></div>
      </div>
      <p>${escapeHtml(note)}</p>
    </div>`;
    return `${card('arrow', 'Arrows', `${bundleLabel(remaining.arrowBundles)} of 2 left`, AMMO_NOTES.arrow)}
      ${card('bullet', 'Bullets', `${bundleLabel(remaining.bulletBundles)} of 1 left`, AMMO_NOTES.bullet)}
      <p class="ammo-panel-note">Use the − / + buttons on a soldier card to issue or return whole bundles.</p>`;
  }

  function armoryListHtml(coins: number): string {
    if (tab === 'ammo') return ammoPanelHtml();
    return TAB_ITEMS[tab].map((item) => armoryItemHtml(item, coins)).join('');
  }

  function detailHtmlFor(item: ShopItem): string {
    return `<div class="armory-detail-head">
        <strong>${escapeHtml(shopItemName(item))}</strong>
        <span>${escapeHtml(shopItemFacts(item))}</span>
      </div>
      <p class="armory-detail-text">${escapeHtml(shopItemDescription(item))}</p>`;
  }

  function armoryDetailHtml(): string {
    if (tab === 'ammo') {
      return `<p class="armory-detail-kicker">Ammunition</p>
        <p class="armory-detail-text">Arrows are bought in bundles of 10 for 1 coin. Bullets come as one free bundle of 10. Both weigh on the soldier who carries them.</p>`;
    }
    const item = hoveredDetail ?? selected ?? TAB_ITEMS[tab][0];
    return item ? detailHtmlFor(item) : '';
  }

  function updateArmoryDetail(): void {
    if (tab === 'ammo') return;
    const item = hoveredDetail ?? selected ?? TAB_ITEMS[tab][0];
    const detail = root.querySelector<HTMLElement>('#armory-detail');
    if (item && detail) detail.innerHTML = detailHtmlFor(item);
  }

  function setHoveredDetail(item: ShopItem | null): void {
    if (item === null ? hoveredDetail === null : hoveredDetail !== null && sameShopItem(hoveredDetail, item)) {
      return;
    }
    hoveredDetail = item;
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
        <div>
          <p class="muster-kicker">Your shop</p>
          <h2 class="armory-title">Armory</h2>
        </div>
        <p class="armory-cap">Your own stock. The enemy general cannot see it.</p>
      </header>
      <div class="armory-tabs" role="tablist" aria-label="Armory categories">${tabs}</div>
      <div class="armory-list" id="armory-panel" role="tabpanel" aria-labelledby="armory-tab-${tab}" aria-label="${tabLabel}">
        ${armoryListHtml(coins)}
      </div>
      <div class="armory-detail" id="armory-detail" aria-live="polite">${armoryDetailHtml()}</div>
    </aside>`;
  }

  function confirmationHtml(): string {
    if (!confirming) return '';
    const many = confirmWarnings.length !== 1;
    const items = confirmWarnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('');
    return `<div class="muster-confirm-backdrop">
      <section class="muster-confirm" role="alertdialog" aria-modal="true" aria-labelledby="muster-confirm-title" aria-describedby="muster-confirm-desc">
        <p class="muster-kicker">Before battle</p>
        <h2 class="muster-confirm-title" id="muster-confirm-title">${many ? `${confirmWarnings.length} things to note` : 'One thing to note'}</h2>
        <p class="muster-confirm-desc" id="muster-confirm-desc">You can still go back to change the roster. Once the battle begins, unspent coins are lost and kit cannot be changed.</p>
        <ul class="muster-confirm-list">${items}</ul>
        <div class="muster-confirm-actions">
          <button type="button" class="muster-btn" data-action="confirm-cancel" data-focus-key="confirm-cancel">Keep editing</button>
          <button type="button" class="muster-btn muster-btn--primary" data-action="confirm-begin" data-focus-key="confirm-begin">Begin battle anyway</button>
        </div>
      </section>
    </div>`;
  }

  function shellHtml(): string {
    const spent = rosterCost(roster);
    const coins = MUSTER_BUDGET - spent;
    const validation = validateRoster(roster, player);
    const cards = roster.soldiers.map((_, index) => cardHtml(index)).join('');
    const presets = PRESETS.map(
      (preset) => `<option value="${preset.id}">${escapeHtml(preset.name)}</option>`,
    ).join('');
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
          <p class="muster-kicker">Muster · Player 1</p>
          <h1 class="muster-title">Equip your four soldiers</h1>
          <p class="muster-sub">Spend up to 50 coins from your own shop. Hands, pack, armour and weight all matter in the arena.</p>
        </div>
        <div class="muster-tools">
          ${seedField}
          <label class="muster-preset-field">
            <span>Start from a preset</span>
            <select id="muster-preset" data-focus-key="preset">
              <option value="">Choose a preset…</option>
              ${presets}
            </select>
          </label>
          <button type="button" class="muster-btn" data-action="clear" data-focus-key="clear" title="Empty all four soldiers and return every item to your shop">Clear to blank</button>
          <div class="muster-purse${coins === 0 ? ' is-spent' : ''}" aria-label="${escapeHtml(`${coins} of ${MUSTER_BUDGET} coins left`)}">
            <span class="purse-label">Purse</span>
            <strong class="purse-value">${coins}</strong>
            <span class="purse-unit">/ ${MUSTER_BUDGET} coins left</span>
          </div>
        </div>
      </header>

      <div class="muster-body">
        <section class="muster-cards" aria-label="Your four soldiers">${cards}</section>
        ${armoryHtml()}
      </div>

      <footer class="muster-footer">
        <button type="button" class="muster-btn" data-action="back" data-focus-key="back">← Main menu</button>
        <div class="muster-status" id="muster-status" aria-live="polite"></div>
        <div class="muster-footer-actions">
          ${errorHtml}
          <button type="button" class="muster-btn muster-btn--primary" data-action="ready" data-focus-key="ready" ${validation.valid ? '' : 'disabled'}>Ready for battle</button>
        </div>
      </footer>
      ${confirmationHtml()}
    </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                              */
  /* ------------------------------------------------------------------ */

  function resetDraft(): void {
    roster = blankRoster(player);
    tab = 'weapons';
    selected = null;
    feedback = null;
    preview = null;
    confirming = false;
    confirmWarnings = [];
    dragPayload = null;
    hoveredDetail = null;
    seedError = null;
    pendingBattleSeed = null;
  }

  function rememberRoster(next: RosterEdit, successMessage?: string): boolean {
    if (next.changed) {
      roster = next.roster;
      feedback = successMessage ? customFeedback('info', successMessage) : null;
      confirming = false;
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
      feedback = message;
      confirming = false;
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

  function handleReady(): void {
    let seed: number | null = null;
    if (seedEnabled) {
      const parsed = parseSeed();
      if ('error' in parsed) {
        seedError = parsed.error;
        feedback = customFeedback('error', parsed.error);
        render('seed');
        return;
      }
      seedError = null;
      seed = parsed.seed;
    }
    const validation = validateRoster(roster, player);
    if (!validation.valid) {
      feedback = customFeedback('error', validation.errors[0] ?? 'This roster is not ready.');
      render('ready');
      return;
    }
    if (validation.warnings.length > 0) {
      pendingBattleSeed = seed;
      confirmWarnings = [...validation.warnings];
      confirming = true;
      render('confirm-cancel');
      return;
    }
    beginBattle(seed);
  }

  function hideView(): void {
    open = false;
    root.hidden = true;
    dragPayload = null;
    hoveredDetail = null;
    root.classList.remove('is-dragging');
    preview = null;
  }

  function beginBattle(seed: number | null): void {
    confirming = false;
    confirmWarnings = [];
    pendingBattleSeed = null;
    const deployed = finalizeRoster(roster, player);
    hideView();
    options.onBegin(deployed, seed);
  }

  function loadPreset(id: PresetId): void {
    const preset = getPreset(id);
    roster = rosterFromPreset(id, player);
    selected = null;
    confirming = false;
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
        confirming = false;
        render(`tab-${tab}`);
        return;
      }
      case 'select-item': {
        const item = shopItemFromDataset(element);
        if (!item) return;
        selected = selected !== null && sameShopItem(selected, item) ? null : item;
        feedback = null;
        confirming = false;
        render(element.dataset.focusKey);
        return;
      }
      case 'clear': {
        roster = blankRoster(player);
        selected = null;
        confirming = false;
        feedback = customFeedback('info', 'Roster cleared to four empty soldiers.');
        render('clear');
        return;
      }
      case 'back': {
        options.onBack();
        return;
      }
      case 'ready': {
        handleReady();
        return;
      }
      case 'confirm-cancel': {
        confirming = false;
        confirmWarnings = [];
        pendingBattleSeed = null;
        render('ready');
        return;
      }
      case 'confirm-begin': {
        beginBattle(pendingBattleSeed);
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
      feedback = previewMessage(edit, { type: 'shop', item: chosen }, soldierIndex);
      selected = null;
      confirming = false;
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
    // The input itself already reflects the typed name; avoid re-rendering and
    // stealing the caret. Cost and stats do not depend on a soldier's name.
    feedback = null;
    confirming = false;
    updateStatus();
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || target.id !== 'muster-preset') return;
    const id = target.value;
    if (!id || !PRESETS.some((preset) => preset.id === id)) return;
    loadPreset(id as PresetId);
  });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (confirming) {
        event.preventDefault();
        confirming = false;
        confirmWarnings = [];
        render('ready');
        return;
      }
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
      feedback = previewMessage(edit, payload, soldierIndex);
      selected = null;
      confirming = false;
      render(`armory-${chosen.kind}-${chosen.id}`);
      return;
    }
    if (edit.error) feedback = customFeedback('error', edit.error);
    render();
  }

  root.addEventListener('dragstart', (event) => {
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
    const item = shopItemFromDataset(itemButton);
    if (!item) return;
    const probe = viewEdit({ type: 'shop', item }, 0, 'soldier');
    // Do not start a drag for stock or coin failures that no soldier could accept.
    const affordable = shopItemCost(item) <= coinsLeft(roster) && stockRemaining(roster, item) > 0;
    if (!affordable && !probe.changed) {
      event.preventDefault();
      return;
    }
    dragPayload = { type: 'shop', item };
    const dataTransfer = dragEvent.dataTransfer;
    if (dataTransfer) {
      dataTransfer.effectAllowed = 'copy';
      dataTransfer.setData('text/plain', shopItemName(item));
    }
    root.classList.add('is-dragging');
  });

  root.addEventListener('dragover', (event) => {
    if (!dragPayload) return;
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
    if (!dragPayload) return;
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
    dragPayload = null;
    root.classList.remove('is-dragging');
    clearPreview();
  });

  root.addEventListener('pointerover', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (dragPayload) return;

    // Hover or keyboard focus previews any armory item's description, including
    // items the shop cannot currently sell.
    const itemButton = target.closest<HTMLElement>('.armory-item[data-action="select-item"]');
    if (itemButton) setHoveredDetail(shopItemFromDataset(itemButton));
    else if (!target.closest('.armory-detail')) setHoveredDetail(null);

    const zone = target.closest<HTMLElement>('[data-drop]');
    if (zone && root.contains(zone) && selected) setPreviewFromZone(zone);
    else clearPreview();
  });

  root.addEventListener('pointerleave', () => {
    setHoveredDetail(null);
    if (!dragPayload) clearPreview();
  });

  root.addEventListener('focusin', (event) => {
    if (dragPayload) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const itemButton = target.closest<HTMLElement>('.armory-item[data-action="select-item"]');
    setHoveredDetail(itemButton ? shopItemFromDataset(itemButton) : null);
    const zone = target.closest<HTMLElement>('[data-drop][tabindex="0"]');
    if (zone && target === zone && selected) setPreviewFromZone(zone);
    else clearPreview();
  });

  root.addEventListener('focusout', (event) => {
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
      if (options.initialRoster) roster = options.initialRoster;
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
