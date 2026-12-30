import { DAMAGE_TYPES, type GameState, type PlayerId, type SoldierState } from '@arena/engine';
import { statusMarks, statusSnapshot, type ConditionView } from '../soldiers/status';
import { EQUIPMENT_GLYPHS, type EquipmentGlyphId } from '../tokens/glyphs';
import { soldierLetter } from '../tokens/model';
import { weaponDamageBadgesHtml } from '../ui/damageBadges';
import {
  DAMAGE_TYPE_LABELS,
  buildInspectorView,
  type ArmorSummaryView,
  type EquipmentItemView,
  type InspectorView,
  type OrderView,
} from './viewModel';
import './inspector.css';

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

function renderGlyph(glyphId: EquipmentGlyphId): string {
  return `<span class="item-glyph" aria-hidden="true"><svg viewBox="-10 -10 20 20" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${EQUIPMENT_GLYPHS[glyphId]}</g></svg></span>`;
}

function renderDurability(item: EquipmentItemView): string {
  if (item.hp === null || item.maxHp === null) {
    return `<span class="item-durability item-indestructible">Indestructible</span>`;
  }
  const pips: string[] = [];
  for (let i = 0; i < item.maxHp; i += 1) {
    pips.push(`<i class="hp-pip${i < item.hp ? ' is-filled' : ''}"></i>`);
  }
  return `<span class="item-durability" title="Durability ${item.hp} of ${item.maxHp}">
    <span class="hp-pips" aria-hidden="true">${pips.join('')}</span>
    <span class="durability-text">${escapeHtml(item.durabilityLabel)}</span>
  </span>`;
}

function renderItem(item: EquipmentItemView): string {
  const props =
    item.properties.length > 0
      ? `<div class="item-props">${item.properties
          .map((property) => `<span class="prop-chip">${escapeHtml(property)}</span>`)
          .join('')}</div>`
      : '';
  const damageBadges =
    item.weaponId === null ? '' : weaponDamageBadgesHtml(item.weaponId);
  return `<li class="item-row">
    ${renderGlyph(item.glyphId)}
    <div class="item-main">
      <div class="item-head">
        <span class="item-name-row"><span class="item-name">${escapeHtml(item.name)}</span>${damageBadges}</span>
        ${renderDurability(item)}
      </div>
      <p class="item-meta">${escapeHtml(item.meta)}</p>
      ${props}
    </div>
  </li>`;
}

function renderItemList(items: readonly EquipmentItemView[], emptyText: string): string {
  if (items.length === 0) return `<p class="empty-line">${escapeHtml(emptyText)}</p>`;
  return `<ul class="item-list">${items.map(renderItem).join('')}</ul>`;
}

function renderArmor(armor: ArmorSummaryView): string {
  if (armor.layers.length === 0) {
    return `<p class="empty-line">Unarmoured</p>`;
  }
  const totals = DAMAGE_TYPES.map(
    (type) =>
      `<span class="prot-item"><span class="prot-label">${DAMAGE_TYPE_LABELS[type]}</span><span class="prot-value">${armor.totalProtection[type]}</span></span>`,
  ).join('');
  const vuln = armor.vulnerableTo
    ? `<p class="armor-vuln">Outermost layer vulnerable to <strong>${DAMAGE_TYPE_LABELS[armor.vulnerableTo]}</strong></p>`
    : '';
  const layers = armor.layers
    .map((layer) => {
      const pips = Array.from(
        { length: layer.grade },
        (_, i) => `<i class="dmg-pip${i < layer.damage ? ' is-filled' : ''}"></i>`,
      ).join('');
      const prots = DAMAGE_TYPES.map(
        (type) => `${DAMAGE_TYPE_LABELS[type]} ${layer.protection[type]}`,
      ).join(' · ');
      return `<li class="armor-row${layer.outer ? ' is-outer' : ''}">
        <div class="armor-head">
          <span class="armor-name">${escapeHtml(layer.name)}</span>
          ${layer.outer ? '<span class="armor-tag">outer</span>' : ''}
          <span class="armor-damage" title="Damage ${layer.damage} of ${layer.grade}">
            <span class="dmg-pips" aria-hidden="true">${pips}</span>
            <span class="armor-damage-text">${layer.damage}/${layer.grade} damage</span>
          </span>
        </div>
        <p class="armor-prot">${prots}</p>
      </li>`;
    })
    .join('');

  return `<div class="armor-total">
      <span class="armor-total-label">Total protection</span>
      <span class="armor-total-values">${totals}</span>
    </div>
    <ul class="armor-list">${layers}</ul>
    ${vuln}`;
}

function renderConditions(conditions: readonly ConditionView[]): string {
  if (conditions.length === 0) return `<p class="empty-line">No active conditions</p>`;
  return `<div class="condition-chips">${conditions
    .map(
      (condition) => `<span class="condition-chip tone-${condition.tone}">
        <span class="condition-label">${escapeHtml(condition.label)}</span>
        ${condition.detail ? `<span class="condition-detail">${escapeHtml(condition.detail)}</span>` : ''}
      </span>`,
    )
    .join('')}</div>`;
}

function renderWounds(wounds: InspectorView['wounds']): string {
  if (
    wounds.groups.length === 0 &&
    wounds.tracks.every((track) => track.count === 0)
  ) {
    return `<p class="empty-line">Unhurt</p>`;
  }

  const tracks = wounds.tracks
    .map((track) => {
      const boxes = Array.from(
        { length: track.limit },
        (_, i) => `<i class="wound-box${i < track.count ? ' is-filled' : ''}"></i>`,
      ).join('');
      return `<div class="wound-track severity-${track.severity}" role="img" aria-label="${track.label} wounds: ${track.count} of ${track.limit}">
        <span class="wound-track-label">${track.label}</span>
        <span class="wound-boxes" aria-hidden="true">${boxes}</span>
        <span class="wound-track-count">${track.count} / ${track.limit}</span>
      </div>`;
    })
    .join('');

  const groups =
    wounds.groups.length === 0
      ? `<p class="empty-line">Unhurt</p>`
      : `<ul class="wound-list">${wounds.groups
          .map(
            (group) => `<li class="wound-row severity-${group.severity}">
          <span class="wound-sev-dot" aria-hidden="true"></span>
          <div class="wound-body">
            <div class="wound-head">
              <span class="wound-name">${escapeHtml(group.name)}</span>
              ${group.count > 1 ? `<span class="wound-count">×${group.count}</span>` : ''}
              <span class="wound-sev">${group.severity}</span>
            </div>
            <p class="wound-effect">${escapeHtml(group.effect)}</p>
            ${group.note ? `<p class="wound-note">${escapeHtml(group.note)}</p>` : ''}
          </div>
        </li>`,
          )
          .join('')}</ul>`;

  return `<div class="wound-tracks">${tracks}</div>${groups}`;
}

function renderDerived(view: InspectorView): string {
  return `<dl class="stat-grid">${view.derived
    .map(
      (stat) => `<div class="stat stat-${stat.key}">
        <dt>${escapeHtml(stat.label)}</dt>
        <dd>${escapeHtml(stat.value)}</dd>
        ${stat.detail ? `<span class="stat-detail">${escapeHtml(stat.detail)}</span>` : ''}
      </div>`,
    )
    .join('')}</dl>`;
}

function renderOrders(orders: readonly OrderView[]): string {
  return `<ol class="order-list">${orders
    .map(
      (order) => `<li>
        <span class="order-index">${order.index + 1}</span>
        <span class="order-label">${escapeHtml(order.label)}</span>
      </li>`,
    )
    .join('')}</ol>`;
}

function renderCard(view: InspectorView): string {
  const id = view.identity;
  const stateLabel = !id.alive
    ? 'Fallen'
    : id.woundState === 'grave'
      ? 'Near death'
      : id.woundState === 'wounded'
        ? 'Wounded'
        : 'Unhurt';
  const stateClass = !id.alive
    ? 'is-dead'
    : id.woundState === 'grave'
      ? 'is-grave'
      : id.woundState === 'wounded'
        ? 'is-wounded'
        : 'is-healthy';

  const ammo = view.equipment.ammo
    .map(
      (entry) =>
        `<span class="ammo-item${entry.count === 0 ? ' is-empty' : ''}"><span class="ammo-name">${escapeHtml(entry.name)}</span><span class="ammo-count">${entry.count}</span></span>`,
    )
    .join('');
  const hasAmmo = view.equipment.ammo.some((entry) => entry.count > 0);
  const ammoGroup = hasAmmo
    ? `<div class="equip-group">
        <h4 class="equip-heading">Ammunition</h4>
        <div class="ammo-list">${ammo}</div>
      </div>`
    : '';

  const ordersSection =
    view.orders !== null
      ? `<section class="card-section"><h3 class="section-title">Orders</h3>${renderOrders(view.orders)}</section>`
      : '';

  return `<article class="soldier-card owner-p${id.owner + 1}" aria-label="${escapeHtml(id.name)} details">
    <header class="card-head">
      <span class="card-letter" aria-hidden="true">${escapeHtml(id.letter)}</span>
      <div class="card-id">
        <h2 class="card-name">${escapeHtml(id.name)}</h2>
        <p class="card-sub">${escapeHtml(id.subtitle)}</p>
      </div>
      <span class="card-state ${stateClass}">${stateLabel}</span>
    </header>

    <section class="card-section">
      <h3 class="section-title">Conditions</h3>
      ${renderConditions(view.conditions)}
    </section>

    <section class="card-section">
      <h3 class="section-title">Wounds</h3>
      ${renderWounds(view.wounds)}
    </section>

    <section class="card-section">
      <h3 class="section-title">Equipment</h3>
      <div class="equip-group">
        <h4 class="equip-heading">Held</h4>
        ${renderItemList(view.equipment.held, 'Unarmed')}
      </div>
      <div class="equip-group">
        <h4 class="equip-heading">Stowed</h4>
        ${renderItemList(view.equipment.stowed, 'Nothing stowed')}
      </div>
      <div class="equip-group">
        <h4 class="equip-heading">Armour</h4>
        ${renderArmor(view.equipment.armor)}
      </div>
      ${ammoGroup}
    </section>

    <section class="card-section">
      <h3 class="section-title">At a glance</h3>
      ${renderDerived(view)}
    </section>

    ${ordersSection}
  </article>`;
}

/* ------------------------------------------------------------------ */
/* Public panel                                                        */
/* ------------------------------------------------------------------ */

export interface InspectorPanelOptions {
  readonly state: GameState;
  readonly viewer: PlayerId;
  readonly selectedId?: string | null;
  readonly open?: boolean;
  readonly onSelectSoldier?: (soldier: SoldierState) => void;
  readonly onOpenChange?: (open: boolean) => void;
}

export interface InspectorPanel {
  readonly element: HTMLElement;
  setState(state: GameState): void;
  setViewer(viewer: PlayerId): void;
  setSelectedId(id: string | null): void;
  getSelectedId(): string | null;
  setOpen(open: boolean): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createInspectorPanel(
  mount: HTMLElement,
  options: InspectorPanelOptions,
): InspectorPanel {
  let state = options.state;
  let viewer = options.viewer;
  let selectedId: string | null = options.selectedId ?? null;
  let open = options.open ?? true;

  const root = document.createElement('aside');
  root.className = 'inspector';
  root.id = 'inspector';
  root.setAttribute('aria-label', 'Soldier inspector');
  root.innerHTML = `
    <header class="inspector-head">
      <div class="inspector-heading">
        <p class="inspector-kicker">Soldier details</p>
        <h2 class="inspector-title">Inspector</h2>
      </div>
      <button type="button" class="inspector-close" aria-label="Close inspector" title="Close inspector">
        <span aria-hidden="true">×</span>
      </button>
    </header>
    <nav class="roster" aria-label="Soldiers"></nav>
    <div class="inspector-body" tabindex="-1"></div>
  `;
  mount.append(root);

  const closeButton = root.querySelector<HTMLButtonElement>('.inspector-close')!;
  const rosterEl = root.querySelector<HTMLElement>('.roster')!;
  const bodyEl = root.querySelector<HTMLElement>('.inspector-body')!;

  const findSoldier = (id: string | null): SoldierState | undefined =>
    id === null ? undefined : state.soldiers.find((soldier) => soldier.id === id);

  const renderRoster = (): void => {
    rosterEl.innerHTML = ([0, 1] as const)
      .map((player) => {
        const soldiers = state.soldiers
          .filter((soldier) => soldier.owner === player)
          .sort((a, b) => a.index - b.index);
        const chips = soldiers
          .map((soldier) => {
            const snapshot = statusSnapshot(soldier);
            const marks = statusMarks(snapshot);
            const selected = soldier.id === selectedId;
            const classes = ['roster-chip', `owner-p${player + 1}`];
            if (selected) classes.push('is-selected');
            if (!soldier.alive) classes.push('is-dead');
            else if (snapshot.woundState === 'grave') classes.push('is-grave');
            else if (snapshot.woundState === 'wounded') classes.push('is-wounded');

            const letter = soldierLetter(soldier.index);
            const statusText = marks.length > 0 ? marks.map((mark) => mark.label).join(', ') : 'Unhurt';
            const label = `Player ${player + 1} soldier ${letter}, ${soldier.name}, ${statusText}`;
            const dots = marks
              .map(
                (mark) =>
                  `<i class="roster-mark mark--${mark.kind}" title="${escapeHtml(mark.label)}"></i>`,
              )
              .join('');
            return `<button type="button" class="${classes.join(' ')}" data-soldier-id="${escapeHtml(soldier.id)}" aria-pressed="${selected}" aria-label="${escapeHtml(label)}" title="${escapeHtml(`${soldier.name} — ${statusText}`)}">
              <span class="roster-letter">${escapeHtml(letter)}</span>
              <span class="roster-dots" aria-hidden="true">${dots}</span>
            </button>`;
          })
          .join('');
        return `<section class="roster-side roster-p${player + 1}" aria-label="Player ${player + 1}">
          <h3 class="roster-heading"><i aria-hidden="true"></i>Player ${player + 1}</h3>
          <div class="roster-chips">${chips}</div>
        </section>`;
      })
      .join('');
  };

  const renderBody = (): void => {
    const soldier = findSoldier(selectedId);
    if (!soldier) {
      bodyEl.innerHTML = `<div class="inspector-empty">
        <p class="inspector-empty-title">No soldier selected</p>
        <p>Select a soldier on the board or from the roster to inspect their wounds, conditions and kit.</p>
      </div>`;
      return;
    }
    const view = buildInspectorView(state, soldier, viewer);
    bodyEl.innerHTML = renderCard(view);
  };

  const renderAll = (): void => {
    renderRoster();
    renderBody();
  };

  const setOpen = (next: boolean, notify = true): void => {
    const changed = open !== next;
    open = next;
    root.hidden = !open;
    root.dataset.open = String(open);
    if (changed && notify) options.onOpenChange?.(open);
  };

  closeButton.addEventListener('click', () => setOpen(false));

  rosterEl.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('[data-soldier-id]');
    if (!button) return;
    const soldier = findSoldier(button.dataset.soldierId ?? null);
    if (soldier) options.onSelectSoldier?.(soldier);
  });

  renderAll();
  setOpen(open, false);

  return {
    element: root,
    setState: (next) => {
      state = next;
      renderAll();
    },
    setViewer: (next) => {
      viewer = next;
      renderBody();
    },
    setSelectedId: (id) => {
      if (selectedId === id) return;
      selectedId = id;
      renderRoster();
      renderBody();
      bodyEl.scrollTop = 0;
    },
    getSelectedId: () => selectedId,
    setOpen: (next) => setOpen(next),
    isOpen: () => open,
    destroy: () => {
      root.remove();
    },
  };
}
