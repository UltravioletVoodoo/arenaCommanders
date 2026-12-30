import { beforeEach, describe, expect, it, vi } from 'vitest';
import { START_TILES } from '@arena/engine';
import { createMusterView } from '../src/muster/musterView';
import {
  blankRoster,
  clearDeployment,
  rosterFromPreset,
  type MusterRoster,
} from '../src/muster/roster';

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function changeSelect(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function keydown(node: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  node.dispatchEvent(event);
  return event;
}

function typeName(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function pointer(node: Element, type: string, relatedTarget?: Element): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget });
  node.dispatchEvent(event);
}

function dragEvent(type: string, options: { dataTransfer?: Record<string, unknown> } = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: options.dataTransfer ?? {
      effectAllowed: '',
      dropEffect: '',
      setData: vi.fn(),
    },
  });
  return event;
}

function setup() {
  const begins: MusterRoster[] = [];
  const backs: number[] = [];
  const view = createMusterView({
    onBegin: (roster) => begins.push(roster),
    onBack: () => backs.push(1),
  });
  document.body.append(view.element);
  view.open();
  return { view, root: view.element, begins, backs };
}

function card(root: HTMLElement, index: number): HTMLElement {
  const cards = root.querySelectorAll<HTMLElement>('.muster-card');
  const found = cards[index];
  if (!found) throw new Error(`Missing card ${index}`);
  return found;
}

function zone(root: HTMLElement, soldierIndex: number, drop: string): HTMLElement {
  return must<HTMLElement>(card(root, soldierIndex), `[data-drop="${drop}"]`);
}

function armoryItem(root: HTMLElement, kind: string, id: string): HTMLButtonElement {
  return must<HTMLButtonElement>(
    root,
    `.armory-item[data-kind="${kind}"][data-id="${id}"]`,
  );
}

function status(root: HTMLElement): string {
  return must<HTMLElement>(root, '#muster-status').textContent ?? '';
}

function purse(root: HTMLElement): string {
  return must<HTMLElement>(root, '.purse-value').textContent ?? '';
}

function deployButton(root: HTMLElement): HTMLButtonElement {
  return must<HTMLButtonElement>(root, '[data-action="deploy"]');
}

function deployment(root: HTMLElement): HTMLElement {
  return must<HTMLElement>(root, '.deployment-screen');
}

function deploySoldierButton(root: HTMLElement, index: number): HTMLButtonElement {
  return must<HTMLButtonElement>(root, `[data-deploy-soldier="${index}"]`);
}

function deployTile(root: HTMLElement, tile: number): SVGGElement {
  return must<SVGGElement>(root, `.deployment-board .tile[data-tile="${tile}"]`);
}

function recallButton(root: HTMLElement, index: number): HTMLButtonElement {
  return must<HTMLButtonElement>(
    root,
    `[data-deploy-action="recall"][data-soldier="${index}"]`,
  );
}

function startButton(root: HTMLElement): HTMLButtonElement {
  return must<HTMLButtonElement>(root, '[data-deploy-action="start"]');
}

function placeSoldier(root: HTMLElement, index: number, tile: number): void {
  click(deploySoldierButton(root, index));
  click(deployTile(root, tile));
}

function placeAll(root: HTMLElement, player: 0 | 1 = 0): void {
  START_TILES[player]!.forEach((tile, index) => placeSoldier(root, index, tile));
}

function deployAndStart(root: HTMLElement, player: 0 | 1 = 0): void {
  click(deployButton(root));
  placeAll(root, player);
  expect(startButton(root).hasAttribute('disabled')).toBe(false);
  click(startButton(root));
}

function presetSelect(root: HTMLElement): HTMLSelectElement {
  return must<HTMLSelectElement>(root, '#muster-preset');
}

function chipNames(root: HTMLElement, soldierIndex: number, drop: 'held' | 'stowed'): string[] {
  return [...zone(root, soldierIndex, drop).querySelectorAll('.chip-name')].map(
    (chip) => chip.textContent ?? '',
  );
}

describe('muster view: structure and starting state', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('opens on a blank four-soldier roster with a blank-default preset picker and armory', () => {
    const { view, root } = setup();
    expect(view.isOpen()).toBe(true);
    expect(root.hidden).toBe(false);
    expect(document.activeElement).toBe(root);

    expect(root.querySelectorAll('.muster-card')).toHaveLength(4);
    const names = [...root.querySelectorAll<HTMLInputElement>('.soldier-name')];
    expect(names.map((input) => input.value)).toEqual(['Beowulf', 'Odysseus', 'Achilles', 'Leonidas']);
    expect(names.every((input) => input.maxLength === 18)).toBe(true);
    expect(root.querySelectorAll('.soldier-figure svg.figure-svg')).toHaveLength(4);
    expect(root.querySelectorAll('.armor-slot--empty')).toHaveLength(12);
    expect(root.querySelectorAll('.muster-chip')).toHaveLength(0);
    expect(root.querySelectorAll('.ammo-value')).toHaveLength(0);

    expect(purse(root)).toBe('50');
    expect(root.querySelector('.muster-purse')?.textContent).toContain('/ 50 coins');
    expect(root.querySelector('.muster-purse')?.getAttribute('aria-label')).toBe('50 of 50 coins left');
    expect(status(root)).toContain('Choose gear from the armory');
    expect(deployButton(root).hasAttribute('disabled')).toBe(false);
    expect(deployment(root).hidden).toBe(true);
    expect(root.querySelector('[data-action="clear"]')).toBeNull();

    const preset = presetSelect(root);
    expect(preset.value).toBe('');
    expect([...preset.options].map((option) => option.textContent)).toEqual([
      'Choose a preset…',
      'Men-at-Arms',
      'Archers',
      'Duelists',
      'Levy',
    ]);

    expect(root.querySelector('.muster-sub')).toBeNull();
    expect(root.querySelector('.armory-cap')).toBeNull();
    expect(root.querySelectorAll('.armory-item')).toHaveLength(8);
    expect(root.querySelectorAll('.armory-tab')).toHaveLength(4);
    expect(must(root, '.armory-detail').textContent).toContain(
      'Automatically picks piercing against piercing-vulnerable armour',
    );
    expect(root.querySelector('#muster-seed')).toBeNull();

    view.hide();
    expect(view.isOpen()).toBe(false);
    expect(root.hidden).toBe(true);
  });

  it('shows the editable seed only for single player, left of the preset picker', () => {
    const begins: Array<{ roster: MusterRoster; seed: number | null }> = [];
    const view = createMusterView({
      onBegin: (roster, seed) => begins.push({ roster, seed }),
      onBack: () => {},
    });
    document.body.append(view.element);
    view.open({ seed: 7 });

    const root = view.element;
    const seedInput = must<HTMLInputElement>(root, '#muster-seed');
    expect(seedInput.value).toBe('7');
    const seedField = must<HTMLElement>(root, '.muster-seed-field');
    const presetField = must<HTMLElement>(root, '.muster-preset-field');
    expect(
      seedField.compareDocumentPosition(presetField) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    changeSelect(presetSelect(root), 'archers');
    const invalidSeed = must<HTMLInputElement>(root, '#muster-seed');
    invalidSeed.value = 'not-a-seed';
    invalidSeed.dispatchEvent(new Event('input', { bubbles: true }));
    click(deployButton(root));
    expect(root.querySelector('.muster-error-line')?.textContent).toContain(
      'non-negative whole number',
    );
    expect(deployment(root).hidden).toBe(true);
    expect(begins).toEqual([]);

    const fixedSeed = must<HTMLInputElement>(root, '#muster-seed');
    fixedSeed.value = '42';
    fixedSeed.dispatchEvent(new Event('input', { bubbles: true }));
    deployAndStart(root);
    expect(begins).toHaveLength(1);
    expect(begins[0]?.seed).toBe(42);

    // An empty seed still resolves to a random integer.
    view.open({ seed: 5 });
    changeSelect(presetSelect(root), 'archers');
    const blankSeed = must<HTMLInputElement>(root, '#muster-seed');
    blankSeed.value = '   ';
    blankSeed.dispatchEvent(new Event('input', { bubbles: true }));
    deployAndStart(root);
    expect(begins).toHaveLength(2);
    expect(Number.isInteger(begins[1]?.seed)).toBe(true);
    expect(begins[1]?.seed).toBeGreaterThanOrEqual(0);

    // Online mustering has no seed field.
    view.open({ initialRoster: clearDeployment(rosterFromPreset('archers')) });
    expect(root.querySelector('#muster-seed')).toBeNull();
    deployAndStart(root);
    expect(begins).toHaveLength(3);
    expect(begins[2]?.seed).toBeNull();
  });

  it('drops uncommitted edits and starts blank again on the next open', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    expect(purse(root)).toBe('40');
    typeName(must<HTMLInputElement>(root, '.soldier-name'), 'Rowan');
    expect(view.getRoster().soldiers[0]?.name).toBe('Rowan');

    view.hide();
    view.open();
    expect(view.getRoster()).toEqual(blankRoster());
    expect(purse(root)).toBe('50');
    expect(root.querySelectorAll('.muster-chip')).toHaveLength(0);
    expect(must<HTMLInputElement>(root, '.soldier-name').value).toBe('Beowulf');
  });

  it('reports Back without changing anything and switches armory tabs', () => {
    const { root, backs } = setup();
    click(must(root, '[data-action="back"]'));
    expect(backs).toEqual([1]);

    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    expect(root.querySelectorAll('.armory-item')).toHaveLength(3);
    expect(root.querySelector('.armory-tab[aria-selected="true"]')?.textContent).toBe('Armour');
    expect(must(root, '.armory-detail').textContent).toContain('Padded layer');

    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    expect(root.querySelectorAll('.armory-item')).toHaveLength(2);
    expect(root.querySelector('.armory-item')?.textContent).toContain('Shield');

    click(must(root, '[data-action="tab"][data-tab="ammo"]'));
    expect(root.querySelectorAll('.armory-item')).toHaveLength(2);
    expect(armoryItem(root, 'ammo', 'arrow').textContent).toContain('Arrow bundle');
    expect(armoryItem(root, 'ammo', 'arrow').textContent).toContain('2 bundles left');
    expect(armoryItem(root, 'ammo', 'arrow').textContent).toContain('1 coin');
    expect(armoryItem(root, 'ammo', 'bullet').textContent).toContain('Bullet bundle');
    expect(armoryItem(root, 'ammo', 'bullet').textContent).toContain('1 bundle left');
    expect(armoryItem(root, 'ammo', 'bullet').textContent).toContain('free');
    expect(must(root, '.armory-detail').textContent).toContain('bundles of 10');
    expect(status(root)).toContain('Choose gear from the armory');
  });

  it('shows damage-type icons in the armory, detail panel, and carried chips', () => {
    const { root } = setup();
    const badgeTypes = (selector: string) =>
      [...must(root, selector).querySelectorAll<HTMLElement>('.damage-badge')].map(
        (badge) => badge.dataset.damageType,
      );

    expect(badgeTypes('.armory-item[data-id="longsword"]')).toEqual([
      'slashing',
      'piercing',
    ]);
    expect(badgeTypes('.armory-item[data-id="axe"]')).toEqual(['bludgeoning']);
    expect(badgeTypes('.armory-item[data-id="dagger"]')).toEqual([
      'slashing',
      'piercing',
    ]);
    expect(badgeTypes('.armory-item[data-id="longbow"]')).toEqual([
      'piercing',
      'bludgeoning',
    ]);
    expect(badgeTypes('.armory-item[data-id="warhammer"]')).toEqual(['bludgeoning']);
    expect(badgeTypes('.armory-item[data-id="katana"]')).toEqual(['slashing']);
    expect(badgeTypes('.armory-item[data-id="spear"]')).toEqual(['piercing']);
    expect(badgeTypes('.armory-item[data-id="sling"]')).toEqual(['bludgeoning']);

    const axeItem = armoryItem(root, 'weapon', 'axe');
    const axeBadges = must(
      axeItem,
      '.damage-badges',
    );
    expect(axeBadges.getAttribute('aria-label')).toBe('Damage: Bludgeoning');
    // The bottom detail panel is the shop tooltip; avoid redundant native titles.
    expect(axeBadges.getAttribute('title')).toBeNull();
    expect(axeItem.getAttribute('title')).toBeNull();
    expect(
      must(root, '.armory-item[data-id="longsword"] .damage-badges').getAttribute(
        'aria-label',
      ),
    ).toContain('automatic');

    // The default detail is the longsword: wound badges plus its secondary
    // armour-damage type in the outlined treatment.
    const longswordDetail = must(root, '.armory-detail');
    expect(longswordDetail.querySelector('.damage-detail')?.textContent).toContain(
      'automatic',
    );
    expect(
      longswordDetail.querySelector(
        '.damage-detail-item--secondary .damage-badge[data-damage-type="bludgeoning"]',
      ),
    ).not.toBeNull();

    click(armoryItem(root, 'weapon', 'axe'));
    const axeDetail = must(root, '.armory-detail');
    expect(axeDetail.querySelector('.damage-detail')?.textContent).toContain(
      'Armour damage:',
    );
    expect(
      axeDetail.querySelector(
        '.damage-detail-item--secondary .damage-badge[data-damage-type="slashing"]',
      ),
    ).not.toBeNull();

    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    const chip = must(root, '.muster-chip');
    expect(chip.querySelector('.damage-badges--compact')).not.toBeNull();
    expect(
      [...chip.querySelectorAll<HTMLElement>('.damage-badge')].map(
        (badge) => badge.dataset.damageType,
      ),
    ).toEqual(['slashing', 'piercing']);

    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    expect(root.querySelector('.armory-item .damage-badges')).toBeNull();
  });
});

describe('muster view: placing gear with clicks and keys', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('arms a soldier by selecting an item and clicking a slot', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));

    const item = armoryItem(root, 'weapon', 'longsword');
    expect(item.classList.contains('is-selected')).toBe(true);
    expect(item.getAttribute('aria-pressed')).toBe('true');
    expect(status(root)).toContain('Placing Longsword');
    for (const drop of ['held', 'stowed', 'soldier']) {
      expect(zone(root, 0, drop).classList.contains('is-eligible')).toBe(true);
    }
    expect(zone(root, 0, 'armor').classList.contains('is-eligible')).toBe(false);
    expect(zone(root, 0, 'held').getAttribute('role')).toBe('button');
    expect(zone(root, 0, 'held').getAttribute('tabindex')).toBe('0');

    click(zone(root, 0, 'held'));
    expect(view.getRoster().soldiers[0]?.held).toEqual([{ kind: 'weapon', id: 'longsword' }]);
    expect(purse(root)).toBe('40');
    expect(status(root)).toContain('Longsword → Beowulf\'s hands · 10 coins');
    expect(chipNames(root, 0, 'held')).toEqual(['Longsword']);
    expect(root.querySelector('.armory-item.is-selected')).toBeNull();
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    expect(card(root, 0).textContent).toContain('1/2 hands');
    expect(card(root, 0).textContent).toContain('20 lb');
    // 20 lb reaches encumbrance 1: speed drops to 3 and Dodge to 75%.
    expect(card(root, 0).textContent).toContain('Speed 3');
    expect(card(root, 0).textContent).toContain('Dodge 75%');
    expect(card(root, 0).textContent).toContain('10 coins');

    // A second one-handed item fills the other hand.
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 0, 'held'));
    expect(chipNames(root, 0, 'held')).toEqual(['Longsword', 'Dagger']);
    expect(card(root, 0).textContent).toContain('2/2 hands');
    expect(purse(root)).toBe('39');

    // A third item cannot go in the hands; clicking the hand slot explains why.
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    click(zone(root, 0, 'held'));
    expect(status(root)).toContain('Beowulf needs a free hand to hold Shield.');
    expect(root.querySelector('.armory-item.is-selected')?.textContent).toContain('Shield');
    expect(purse(root)).toBe('39');

    // The pack slot accepts it instead.
    click(zone(root, 0, 'stowed'));
    expect(chipNames(root, 0, 'stowed')).toEqual(['Shield']);
    expect(purse(root)).toBe('37');
    expect(card(root, 0).textContent).toContain('3/3 items');
    expect(status(root)).toContain('Shield → Beowulf\'s pack · 2 coins');
  });

  it('draws held gear on the soldier with the shared layered art', () => {
    const { root } = setup();
    const figure = (): HTMLElement => must<HTMLElement>(card(root, 0), '.soldier-figure');
    const figureLayers = (): (string | null)[] =>
      [...figure().querySelectorAll('[data-layer]')].map((node) => node.getAttribute('data-layer'));
    expect(figureLayers()).toEqual(['base', 'hand-left', 'hand-right']);

    // A lone one-handed weapon fills the right hand.
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    expect(figureLayers()).toEqual(['longsword-right', 'base', 'hand-left']);

    // A second one-handed weapon fills the opposite hand without moving the first.
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 0, 'held'));
    expect(figureLayers()).toEqual(['dagger-left', 'longsword-right', 'base']);

    // Stowing the sword leaves the dagger alone, back in its preferred hand.
    click(
      must<HTMLButtonElement>(
        zone(root, 0, 'held'),
        '[data-action="toggle-item"][data-index="0"]',
      ),
    );
    expect(figureLayers()).toEqual(['dagger-right', 'base', 'hand-left']);

    // The bow artwork includes one grip, so the other hand stays visible.
    click(must(root, '[data-action="clear"]'));
    click(armoryItem(root, 'weapon', 'longbow'));
    click(zone(root, 0, 'soldier'));
    expect(figureLayers()).toEqual(['bow', 'base', 'hand-right']);

    // Tools use the left hand by default, and removing them restores both hands.
    click(must(root, '[data-action="clear"]'));
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'held'));
    expect(figureLayers()).toEqual(['shield-left', 'base', 'hand-right']);
    click(must<HTMLButtonElement>(card(root, 0), '[data-action="remove-item"]'));
    expect(figureLayers()).toEqual(['base', 'hand-left', 'hand-right']);
  });

  it('sends a smart drop into the pack when hands are full but room remains', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 0, 'held'));

    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'soldier'));
    expect(view.getRoster().soldiers[0]?.held).toHaveLength(2);
    expect(view.getRoster().soldiers[0]?.stowed).toEqual([{ kind: 'tool', id: 'shield' }]);
    expect(status(root)).toContain('Shield → Beowulf\'s pack · 2 coins');
  });

  it('places a two-handed weapon in both hands and refuses more gear once three items are carried', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longbow'));
    click(zone(root, 0, 'held'));
    expect(view.getRoster().soldiers[0]?.held).toEqual([{ kind: 'weapon', id: 'longbow' }]);
    expect(card(root, 0).textContent).toContain('2/2 hands');
    expect(card(root, 0).textContent).toContain('0/3 layers');

    click(armoryItem(root, 'weapon', 'dagger'));
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    click(zone(root, 0, 'held'));
    expect(status(root)).toContain('Beowulf needs a free hand to hold Dagger.');

    click(zone(root, 0, 'stowed'));
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'stowed'));
    click(must(root, '[data-action="tab"][data-tab="weapons"]'));
    click(armoryItem(root, 'weapon', 'dagger'));
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    expect(zone(root, 0, 'stowed').classList.contains('is-eligible')).toBe(false);
    expect(zone(root, 0, 'soldier').classList.contains('is-eligible')).toBe(false);
    click(zone(root, 0, 'soldier'));
    expect(status(root)).toContain('Beowulf already carries 3 items.');
    expect(view.getRoster().soldiers[0]?.stowed).toHaveLength(2);
  });

  it('stows and draws items, and removes them with refunds', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 0, 'held'));

    // Stow the sword using the down-arrow on its chip.
    click(must(root, '[data-action="toggle-item"][data-zone="held"][data-index="0"]'));
    expect(chipNames(root, 0, 'held')).toEqual(['Dagger']);
    expect(chipNames(root, 0, 'stowed')).toEqual(['Longsword']);
    expect(purse(root)).toBe('39');
    expect(status(root)).not.toContain('Longsword →');

    // With one hand free, the stowed sword can be drawn again.
    const draw = must<HTMLButtonElement>(
      card(root, 0),
      '[data-action="toggle-item"][data-zone="stowed"][data-index="0"]',
    );
    expect(draw.hasAttribute('disabled')).toBe(false);
    click(draw);
    expect(chipNames(root, 0, 'held')).toEqual(['Dagger', 'Longsword']);

    // A stowed two-handed weapon cannot be drawn into occupied hands.
    click(armoryItem(root, 'weapon', 'longbow'));
    click(zone(root, 1, 'stowed'));
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 1, 'held'));
    const bowDraw = must<HTMLButtonElement>(
      card(root, 1),
      '[data-action="toggle-item"][data-zone="stowed"][data-index="0"]',
    );
    expect(bowDraw.hasAttribute('disabled')).toBe(true);
    expect(bowDraw.getAttribute('title')).toContain('both hands free');

    // The remaining Longsword sits in the second hand slot after the redraw.
    click(must(card(root, 0), '[data-action="remove-item"][data-zone="held"][data-index="1"]'));
    expect(chipNames(root, 0, 'held')).toEqual(['Dagger']);
    expect(purse(root)).toBe('43');
    expect(view.getRoster().soldiers[0]?.stowed).toEqual([]);
  });

  it('supports number shortcuts, Enter/Space placement and Escape cancellation', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    keydown(root, '1');
    expect(view.getRoster().soldiers[0]?.held).toEqual([{ kind: 'weapon', id: 'longsword' }]);

    click(armoryItem(root, 'weapon', 'dagger'));
    keydown(root, '2');
    expect(view.getRoster().soldiers[1]?.held).toEqual([{ kind: 'weapon', id: 'dagger' }]);

    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    click(armoryItem(root, 'armor', 'gambeson'));
    const armorZone = zone(root, 2, 'armor');
    const space = new KeyboardEvent('keydown', {
      key: ' ',
      bubbles: true,
      cancelable: true,
    });
    armorZone.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    expect(view.getRoster().soldiers[2]?.armor).toEqual(['gambeson']);

    click(armoryItem(root, 'armor', 'chainmail'));
    expect(root.querySelector('.armory-item.is-selected')?.textContent).toContain('Chainmail');
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    zone(root, 3, 'armor').dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(view.getRoster().soldiers[3]?.armor).toEqual(['chainmail']);

    click(armoryItem(root, 'armor', 'fullPlate'));
    expect(root.querySelector('.armory-item.is-selected')?.textContent).toContain('Full Plate');
    keydown(root, 'Escape');
    expect(root.querySelector('.armory-item.is-selected')).toBeNull();
    expect(view.getRoster().soldiers[0]?.armor).toEqual([]);
  });

  it('previews item details on armory hover, including unavailable items', () => {
    const { root } = setup();
    changeSelect(presetSelect(root), 'archers'); // purse is empty, so everything is unavailable
    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    const detail = must(root, '.armory-detail');
    expect(detail.textContent).toContain('Padded layer');

    const plate = armoryItem(root, 'armor', 'fullPlate');
    expect(plate.hasAttribute('disabled')).toBe(true);
    expect(plate.textContent).toContain('20 coins');
    pointer(plate.querySelector('strong')!, 'pointerover');
    expect(detail.textContent).toContain('Heavy plate');
    expect(detail.textContent).not.toContain('20 coins');

    // Moving into the detail panel keeps the hovered description; moving away restores the default.
    pointer(detail, 'pointerover');
    expect(detail.textContent).toContain('Heavy plate');
    pointer(card(root, 0).querySelector('.soldier-head')!, 'pointerover');
    expect(detail.textContent).toContain('Padded layer');
  });

  it('updates the roster while typing names without stealing focus or triggering shortcuts', () => {
    const { view, root } = setup();
    const input = must<HTMLInputElement>(root, '.soldier-name');
    input.focus();
    typeName(input, 'Rowan');

    expect(view.getRoster().soldiers[0]?.name).toBe('Rowan');
    expect(must<HTMLInputElement>(root, '.soldier-name')).toBe(input);
    expect(document.activeElement).toBe(input);

    // Number keys belong to the input while it has focus. Clicking an armory
    // item repaints the cards, so re-query the input before typing again.
    click(armoryItem(root, 'weapon', 'longsword'));
    const freshInput = must<HTMLInputElement>(root, '.soldier-name');
    freshInput.focus();
    keydown(freshInput, '1');
    expect(view.getRoster().soldiers[0]?.held).toEqual([]);
    expect(view.getRoster().soldiers[0]?.name).toBe('Rowan');

    typeName(freshInput, 'Rowan Vale');
    expect(view.getRoster().soldiers[0]?.name).toBe('Rowan Vale');
    expect(root.querySelectorAll('.muster-chip')).toHaveLength(0);
  });

  it('previews placement on pointer hover and focus, and clears it on leaving', () => {
    const { root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    pointer(zone(root, 0, 'stowed'), 'pointerover');
    expect(status(root)).toContain('Longsword → Beowulf\'s pack · 10 coins');

    pointer(card(root, 0).querySelector('.soldier-head')!, 'pointerover');
    expect(status(root)).toContain('Placing Longsword');

    // Keyboard focus on an eligible zone shows the same preview.
    zone(root, 0, 'held').focus();
    expect(status(root)).toContain('Longsword → Beowulf\'s hands · 10 coins');

    // An error is previewed as clearly as a successful placement.
    click(zone(root, 0, 'held'));
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'held'));
    click(must(root, '[data-action="tab"][data-tab="weapons"]'));
    click(armoryItem(root, 'weapon', 'axe'));
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    pointer(zone(root, 0, 'held'), 'pointerover');
    expect(status(root)).toContain('Beowulf needs a free hand to hold Axe.');
    pointer(root, 'pointerleave');
    expect(status(root)).toContain('Placing Axe');
  });
});

describe('muster view: armour, ammunition and stats', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('wears and removes armour layers, and shows their weight on the card', () => {
    const { view, root } = setup();
    click(must(root, '[data-action="tab"][data-tab="armor"]'));

    click(armoryItem(root, 'armor', 'fullPlate'));
    expect(armoryItem(root, 'armor', 'fullPlate').classList.contains('is-selected')).toBe(true);
    expect(zone(root, 0, 'armor').classList.contains('is-eligible')).toBe(true);
    expect(zone(root, 0, 'held').classList.contains('is-eligible')).toBe(false);
    click(zone(root, 0, 'armor'));
    expect(view.getRoster().soldiers[0]?.armor).toEqual(['fullPlate']);
    expect(purse(root)).toBe('30');
    expect(card(root, 0).textContent).toContain('1/3 layers');
    expect(card(root, 0).textContent).toContain('100 lb');
    expect(card(root, 0).textContent).toContain('Speed 2');
    expect(card(root, 0).textContent).toContain('Dodge 50%');
    expect(card(root, 0).querySelectorAll('.armor-chip')).toHaveLength(1);
    expect(card(root, 0).querySelectorAll('.armor-slot--empty')).toHaveLength(2);
    const figureLayers = (): (string | null)[] =>
      [...card(root, 0).querySelectorAll('.soldier-figure [data-layer]')].map((node) =>
        node.getAttribute('data-layer'),
      );
    expect(figureLayers()).toEqual(['base', 'plate', 'hand-left', 'hand-right']);

    // The same layer cannot be worn twice by one soldier.
    click(armoryItem(root, 'armor', 'fullPlate'));
    click(zone(root, 0, 'armor'));
    expect(status(root)).toContain('Beowulf is already wearing Full Plate.');
    expect(purse(root)).toBe('30');

    // Armour does not go into hand or pack slots.
    click(armoryItem(root, 'armor', 'gambeson'));
    click(zone(root, 0, 'held'));
    expect(status(root)).toContain('Armour goes in an armour slot');
    expect(view.getRoster().soldiers[0]?.held).toEqual([]);

    click(zone(root, 0, 'armor'));
    expect(view.getRoster().soldiers[0]?.armor).toEqual(['gambeson', 'fullPlate']);
    expect(card(root, 0).textContent).toContain('2/3 layers');
    expect(purse(root)).toBe('25');
    expect(figureLayers()).toEqual(['base', 'gambeson', 'plate', 'hand-left', 'hand-right']);

    click(must(card(root, 0), '[data-action="remove-armor"][data-armor="fullPlate"]'));
    expect(view.getRoster().soldiers[0]?.armor).toEqual(['gambeson']);
    expect(purse(root)).toBe('45');
    expect(figureLayers()).toEqual(['base', 'gambeson', 'hand-left', 'hand-right']);
  });

  it('issues and returns ammunition in bundles with coin, stock and weight effects', () => {
    const { view, root } = setup();
    // Steppers only appear once the soldier carries something that uses them.
    expect(card(root, 0).querySelectorAll('.ammo-control')).toHaveLength(0);
    click(armoryItem(root, 'weapon', 'longbow'));
    click(zone(root, 0, 'held'));
    expect(purse(root)).toBe('45');
    expect(card(root, 0).querySelectorAll('.ammo-control')).toHaveLength(1);
    expect(card(root, 0).querySelector('[data-action="ammo"][data-ammo="bullet"]')).toBeNull();

    const arrowPlus = () =>
      must<HTMLButtonElement>(card(root, 0), '[data-action="ammo"][data-ammo="arrow"][data-delta="1"]');
    const arrowMinus = () =>
      must<HTMLButtonElement>(card(root, 0), '[data-action="ammo"][data-ammo="arrow"][data-delta="-1"]');
    const bulletPlus = () =>
      must<HTMLButtonElement>(card(root, 0), '[data-action="ammo"][data-ammo="bullet"][data-delta="1"]');

    expect(arrowMinus().hasAttribute('disabled')).toBe(true);
    click(arrowPlus());
    expect(view.getRoster().soldiers[0]?.arrows).toBe(10);
    expect(purse(root)).toBe('44');
    expect(arrowMinus().hasAttribute('disabled')).toBe(false);
    expect(card(root, 0).textContent).toContain('20 lb');

    click(arrowPlus());
    expect(view.getRoster().soldiers[0]?.arrows).toBe(20);
    expect(purse(root)).toBe('43');
    expect(arrowPlus().hasAttribute('disabled')).toBe(true);
    expect(arrowPlus().getAttribute('title')).toContain('No more arrow bundles');

    click(arrowMinus());
    expect(view.getRoster().soldiers[0]?.arrows).toBe(10);
    expect(purse(root)).toBe('44');

    // A Sling adds the bullet stepper; bullets are free, one heavy bundle.
    click(armoryItem(root, 'weapon', 'sling'));
    click(zone(root, 0, 'stowed'));
    expect(purse(root)).toBe('43');
    expect(card(root, 0).querySelectorAll('.ammo-control')).toHaveLength(2);
    click(bulletPlus());
    expect(view.getRoster().soldiers[0]?.bullets).toBe(10);
    expect(purse(root)).toBe('43');
    // Longbow 10 + arrows 10 + Sling 5 + bullets 50 = 75 lb: Speed 2, Dodge 50%.
    expect(card(root, 0).textContent).toContain('75 lb');
    expect(card(root, 0).textContent).toContain('Speed 2');
    expect(card(root, 0).textContent).toContain('Dodge 50%');
    expect(bulletPlus().hasAttribute('disabled')).toBe(true);
    click(must(card(root, 0), '[data-action="ammo"][data-ammo="bullet"][data-delta="-1"]'));
    expect(view.getRoster().soldiers[0]?.bullets).toBe(0);
  });

  it('sells ammunition bundles from the armory onto a soldier figure', () => {
    const { view, root } = setup();
    click(must(root, '[data-action="tab"][data-tab="ammo"]'));
    click(armoryItem(root, 'ammo', 'arrow'));
    expect(root.querySelector('.armory-item.is-selected')?.getAttribute('data-id')).toBe('arrow');
    expect(status(root)).toContain('Placing Arrow bundle');
    for (const drop of ['held', 'stowed', 'armor']) {
      expect(zone(root, 0, drop).classList.contains('is-eligible')).toBe(false);
    }
    expect(zone(root, 0, 'soldier').classList.contains('is-eligible')).toBe(true);

    pointer(zone(root, 1, 'soldier'), 'pointerover');
    expect(status(root)).toContain('Arrow bundle → Odysseus · 1 coin');
    click(zone(root, 1, 'soldier'));
    expect(view.getRoster().soldiers[1]?.arrows).toBe(10);
    expect(view.getRoster().soldiers[1]?.held).toEqual([]);
    expect(purse(root)).toBe('49');
    expect(card(root, 1).querySelectorAll('.ammo-control')).toHaveLength(1);
    expect(must(card(root, 1), '.ammo-value').textContent).toBe('10');
    expect(armoryItem(root, 'ammo', 'arrow').textContent).toContain('1 bundle left');

    click(armoryItem(root, 'ammo', 'bullet'));
    keydown(root, '3');
    expect(view.getRoster().soldiers[2]?.bullets).toBe(10);
    expect(purse(root)).toBe('49');
    expect(card(root, 2).querySelectorAll('.ammo-control')).toHaveLength(1);
    expect(armoryItem(root, 'ammo', 'bullet').textContent).toContain('Sold out');
  });

  it('disables unaffordable items and clears a selection that becomes unaffordable', () => {
    const { root } = setup();
    // Purse 5, with a Longbow in hand so the arrow stepper is available:
    // Longbow (5) + four Longswords (40).
    click(armoryItem(root, 'weapon', 'longbow'));
    click(zone(root, 0, 'held'));
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'stowed'));
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'stowed'));
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 1, 'held'));
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 1, 'held'));
    expect(purse(root)).toBe('5');

    // Select a 5-coin Longbow, then spend the last coin on an arrow bundle
    // from the soldier card. The bow is no longer affordable and is deselected.
    click(armoryItem(root, 'weapon', 'longbow'));
    expect(root.querySelector('.armory-item.is-selected')?.textContent).toContain('Longbow');
    click(must(card(root, 0), '[data-action="ammo"][data-ammo="arrow"][data-delta="1"]'));
    expect(purse(root)).toBe('4');
    expect(root.querySelector('.armory-item.is-selected')).toBeNull();
    expect(status(root)).not.toContain('Placing Longbow');
    const bow = armoryItem(root, 'weapon', 'longbow');
    expect(bow.hasAttribute('disabled')).toBe(true);
    expect(bow.textContent).toContain('1 coin short');

    // Spend the remaining four coins on two shields; every item becomes unavailable.
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 2, 'held'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 3, 'held'));
    expect(purse(root)).toBe('0');

    click(must(root, '[data-action="tab"][data-tab="weapons"]'));
    const sword = armoryItem(root, 'weapon', 'longsword');
    const dagger = armoryItem(root, 'weapon', 'dagger');
    expect(sword.hasAttribute('disabled')).toBe(true);
    expect(sword.textContent).toContain('Sold out');
    expect(dagger.hasAttribute('disabled')).toBe(true);
    expect(dagger.textContent).toContain('1 coin short');
    expect(root.querySelectorAll('.armory-item:not(.is-unavailable)')).toHaveLength(0);
  });
});

describe('muster view: deployment stage', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('requires all four soldiers on starting tiles before starting the battle', () => {
    const { view, root, begins } = setup();
    click(deployButton(root));
    expect(deployment(root).hidden).toBe(false);
    expect(must<HTMLElement>(root, '.muster-stage').hidden).toBe(true);
    expect(root.querySelector('.muster-card')).toBeNull();
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
    expect(must(root, '[data-deploy-progress]').textContent).toBe('0 of 4 placed');
    expect(must(root, '#deployment-status').textContent).toContain('0 of 4 placed');
    expect(root.querySelectorAll('.deployment-soldier')).toHaveLength(4);
    expect(root.querySelectorAll('.deployment-board .tile.is-activation-target')).toHaveLength(4);
    expect(root.querySelectorAll('.deployment-board .token')).toHaveLength(0);

    const zone = START_TILES[0]!;
    placeSoldier(root, 1, zone[2]!);
    expect(must(root, '[data-deploy-progress]').textContent).toBe('1 of 4 placed');
    expect(view.getRoster().soldiers[1]?.tile).toBe(zone[2]);
    expect(root.querySelectorAll('.deployment-board .token')).toHaveLength(1);
    expect(startButton(root).hasAttribute('disabled')).toBe(true);

    placeSoldier(root, 0, zone[0]!);
    placeSoldier(root, 2, zone[1]!);
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
    placeSoldier(root, 3, zone[3]!);
    expect(must(root, '[data-deploy-progress]').textContent).toBe('4 of 4 placed');
    expect(startButton(root).hasAttribute('disabled')).toBe(false);
    expect(begins).toHaveLength(0);

    click(startButton(root));
    expect(begins).toHaveLength(1);
    expect(begins[0]?.soldiers.map((soldier) => soldier.tile)).toEqual([
      zone[0],
      zone[2],
      zone[1],
      zone[3],
    ]);
    expect(view.isOpen()).toBe(false);
  });

  it('supports dragging soldiers from the tray onto a starting tile', () => {
    const { view, root } = setup();
    click(deployButton(root));
    const zone = START_TILES[0]!;
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    const soldier = deploySoldierButton(root, 2);
    soldier.dispatchEvent(dragEvent('dragstart', { dataTransfer }));
    expect(deployment(root).classList.contains('is-dragging-soldier')).toBe(true);
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'Achilles');

    const tile = deployTile(root, zone[1]!);
    const over = dragEvent('dragover', { dataTransfer });
    tile.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(tile.classList.contains('is-deploy-hover')).toBe(true);

    tile.dispatchEvent(dragEvent('drop', { dataTransfer }));
    expect(deployment(root).classList.contains('is-dragging-soldier')).toBe(false);
    expect(view.getRoster().soldiers[2]?.tile).toBe(zone[1]);
    expect(root.querySelectorAll('.deployment-board .token')).toHaveLength(1);
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
  });

  it('swaps soldiers by clicking two tiles and recalls one back to the tray', () => {
    const { view, root, begins } = setup();
    click(deployButton(root));
    placeAll(root);
    const zone = START_TILES[0]!;

    // Clicking an occupied tile selects its soldier; clicking another swaps them.
    click(deployTile(root, zone[0]!));
    expect(root.querySelector('.deployment-soldier.is-selected')?.getAttribute('data-deploy-soldier')).toBe('0');
    click(deployTile(root, zone[3]!));
    expect(view.getRoster().soldiers[0]?.tile).toBe(zone[3]);
    expect(view.getRoster().soldiers[3]?.tile).toBe(zone[0]);
    expect(startButton(root).hasAttribute('disabled')).toBe(false);

    // Selecting a tray soldier and clicking an occupied tile bumps that occupant.
    click(recallButton(root, 0));
    expect(view.getRoster().soldiers[0]?.tile).toBeNull();
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
    placeSoldier(root, 0, zone[3]!);
    // Tile zone[3] is now empty after the recall, so soldier 0 simply moves there.
    expect(view.getRoster().soldiers[0]?.tile).toBe(zone[3]);
    expect(startButton(root).hasAttribute('disabled')).toBe(false);

    click(recallButton(root, 1));
    placeSoldier(root, 1, zone[3]!);
    expect(view.getRoster().soldiers[1]?.tile).toBe(zone[3]);
    expect(view.getRoster().soldiers[0]?.tile).toBeNull();
    expect(startButton(root).hasAttribute('disabled')).toBe(true);

    // Clicking the selected tray soldier again clears the selection; clicking
    // an empty zone tile without a selection does nothing.
    click(deploySoldierButton(root, 0));
    expect(root.querySelector('.deployment-soldier.is-selected')?.getAttribute('data-deploy-soldier')).toBe('0');
    click(deployTile(root, zone[2]!));
    // Soldier 2 was on zone[2], so soldier 0 bumps soldier 2 to the tray.
    expect(view.getRoster().soldiers[0]?.tile).toBe(zone[2]);
    expect(view.getRoster().soldiers[2]?.tile).toBeNull();
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
    placeSoldier(root, 2, zone[1]!);
    expect(startButton(root).hasAttribute('disabled')).toBe(false);
    expect(begins).toHaveLength(0);
  });

  it('returns to the armory with placements preserved and supports the Player 2 seat', () => {
    const { view, root } = setup();
    click(deployButton(root));
    const zone = START_TILES[0]!;
    placeSoldier(root, 0, zone[2]!);
    click(must(root, '[data-deploy-action="back"]'));
    expect(deployment(root).hidden).toBe(true);
    expect(must<HTMLElement>(root, '.muster-stage').hidden).toBe(false);
    expect(root.querySelectorAll('.muster-card')).toHaveLength(4);
    expect(view.getRoster().soldiers[0]?.tile).toBe(zone[2]);

    click(deployButton(root));
    expect(deploySoldierButton(root, 0).getAttribute('aria-pressed')).toBe('false');
    expect(must(root, '[data-deploy-progress]').textContent).toBe('1 of 4 placed');
    expect(view.getRoster().soldiers[0]?.tile).toBe(zone[2]);

    // The seat's own zone is highlighted; the other seat's zone is not.
    const p1Only = START_TILES[0]!.filter((tile) => !START_TILES[1]!.includes(tile));
    expect(root.querySelectorAll('.deployment-board .tile.is-activation-target')).toHaveLength(4);
    for (const tile of START_TILES[1]!) {
      expect(deployTile(root, tile).classList.contains('is-activation-target')).toBe(false);
    }
    expect(p1Only.length).toBeGreaterThan(0);

    view.open({ player: 1 });
    click(deployButton(root));
    placeAll(root, 1);
    expect(startButton(root).hasAttribute('disabled')).toBe(false);
    expect(view.getRoster().soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[1]!]);
  });
});

describe('muster view: presets, drag and drop, and deployment', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('loads a preset, lets every soldier be edited, and clears back to blank', () => {
    const { view, root, begins } = setup();
    changeSelect(presetSelect(root), 'archers');
    expect(view.getRoster()).toEqual(clearDeployment(rosterFromPreset('archers')));
    expect(presetSelect(root).value).toBe('archers');
    expect(purse(root)).toBe('0');
    expect(status(root)).toContain('Loaded preset: Archers');
    expect(chipNames(root, 0, 'held')).toEqual(['Longbow']);
    expect(chipNames(root, 0, 'stowed')).toEqual(['Dagger']);
    expect(root.querySelectorAll('.ammo-value')[0]?.textContent).toBe('10');
    expect(card(root, 0).textContent).toContain('1/3 layers');
    expect(must(root, '[data-action="clear"]')).toBeTruthy();

    // Edit a loaded preset: remove an armour layer to free coins and stock.
    click(must(card(root, 0), '[data-action="remove-armor"][data-armor="gambeson"]'));
    expect(purse(root)).toBe('5');
    expect(view.getRoster().soldiers[0]?.armor).toEqual([]);
    expect(presetSelect(root).value).toBe('archers');
    expect(presetSelect(root).selectedOptions[0]?.textContent).toBe('Archers (edited)');

    // A 50-coin, fully kitted preset still requires every soldier to be placed.
    changeSelect(presetSelect(root), 'archers');
    click(deployButton(root));
    expect(deployment(root).hidden).toBe(false);
    expect(startButton(root).hasAttribute('disabled')).toBe(true);
    placeAll(root);
    expect(startButton(root).hasAttribute('disabled')).toBe(false);
    click(startButton(root));
    expect(begins).toHaveLength(1);
    expect(begins[0]).toEqual(rosterFromPreset('archers'));

    // Re-open blank, load, then clear.
    view.open();
    changeSelect(presetSelect(root), 'levy');
    expect(purse(root)).toBe('17');
    changeSelect(presetSelect(root), '');
    expect(view.getRoster()).toEqual(clearDeployment(rosterFromPreset('levy')));
    click(must(root, '[data-action="clear"]'));
    expect(view.getRoster()).toEqual(blankRoster());
    expect(purse(root)).toBe('50');
    expect(status(root)).toContain('Roster cleared to four empty soldiers.');
    expect(root.querySelector('[data-action="clear"]')).toBeNull();
    expect(begins).toHaveLength(1);
  });

  it('deploys immediately with soft warnings and trims or restores names', () => {
    const { view, root, begins } = setup();

    // The default roster has soft warnings, but deploying starts the battle at once.
    deployAndStart(root);
    expect(begins).toHaveLength(1);
    expect(begins[0]?.soldiers.map((soldier) => soldier.tile)).toEqual([...START_TILES[0]!]);
    expect(view.isOpen()).toBe(false);
    expect(root.hidden).toBe(true);

    // Whitespace and blank names are normalised on deployment.
    view.open();
    const inputs = [...root.querySelectorAll<HTMLInputElement>('.soldier-name')];
    typeName(inputs[0]!, '  Rowan  ');
    typeName(inputs[1]!, '   ');
    deployAndStart(root);
    expect(begins).toHaveLength(2);
    expect(begins[1]?.soldiers[0]?.name).toBe('Rowan');
    expect(begins[1]?.soldiers[1]?.name).toBe('Odysseus');
    // Deploying closes the muster view; the host app then presents the match.
    expect(view.isOpen()).toBe(false);
    expect(root.hidden).toBe(true);
  });

  it('drag-and-drops gear from the shop onto a soldier and moves it between soldiers', () => {
    const { view, root } = setup();
    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    const dagger = armoryItem(root, 'weapon', 'dagger');

    dagger.dispatchEvent(dragEvent('dragstart', { dataTransfer }));
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'Dagger');
    expect(root.classList.contains('is-dragging')).toBe(true);

    const pack = zone(root, 2, 'stowed');
    const over = dragEvent('dragover', { dataTransfer });
    pack.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(status(root)).toContain('Dagger → Achilles\'s pack · 1 coin');

    pack.dispatchEvent(dragEvent('drop', { dataTransfer }));
    expect(view.getRoster().soldiers[2]?.stowed).toEqual([{ kind: 'weapon', id: 'dagger' }]);
    expect(view.getRoster().soldiers[2]?.held).toEqual([]);
    expect(purse(root)).toBe('49');
    expect(root.classList.contains('is-dragging')).toBe(false);
    expect(status(root)).toContain('Dagger → Achilles\'s pack · 1 coin');

    // Drag the stowed dagger onto another soldier's hands.
    const chip = must<HTMLElement>(zone(root, 2, 'stowed'), '.muster-chip');
    const moveTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    chip.dispatchEvent(dragEvent('dragstart', { dataTransfer: moveTransfer }));
    expect(moveTransfer.setData).toHaveBeenCalledWith('text/plain', 'Dagger');
    const hands = zone(root, 3, 'held');
    hands.dispatchEvent(dragEvent('dragover', { dataTransfer: moveTransfer }));
    expect(status(root)).toContain('Move Dagger → Leonidas\'s hands · no cost');
    hands.dispatchEvent(dragEvent('drop', { dataTransfer: moveTransfer }));
    expect(view.getRoster().soldiers[2]?.stowed).toEqual([]);
    expect(view.getRoster().soldiers[3]?.held).toEqual([{ kind: 'weapon', id: 'dagger' }]);
    expect(purse(root)).toBe('49');

    // Dragging an item exits cleanly and drops on non-zones are ignored.
    const sword = armoryItem(root, 'weapon', 'longsword');
    sword.dispatchEvent(dragEvent('dragstart', { dataTransfer }));
    root.querySelector('.muster-header')!.dispatchEvent(dragEvent('dragover', { dataTransfer }));
    root.querySelector('.muster-header')!.dispatchEvent(dragEvent('drop', { dataTransfer }));
    sword.dispatchEvent(dragEvent('dragend'));
    expect(root.classList.contains('is-dragging')).toBe(false);
    expect(view.getRoster().soldiers[0]?.held).toEqual([]);
    expect(purse(root)).toBe('49');

    // Armour dragged onto hands reports an error, and armour on the soldier works.
    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    const armorTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    const gown = armoryItem(root, 'armor', 'gambeson');
    gown.dispatchEvent(dragEvent('dragstart', { dataTransfer: armorTransfer }));
    zone(root, 0, 'held').dispatchEvent(dragEvent('drop', { dataTransfer: armorTransfer }));
    expect(view.getRoster().soldiers[0]?.held).toEqual([]);
    expect(status(root)).toContain('Armour goes in an armour slot');

    // The failed drop repainted the armory, so pick up the fresh Gambeson button.
    const freshGown = armoryItem(root, 'armor', 'gambeson');
    freshGown.dispatchEvent(dragEvent('dragstart', { dataTransfer: armorTransfer }));
    zone(root, 0, 'soldier').dispatchEvent(dragEvent('drop', { dataTransfer: armorTransfer }));
    expect(view.getRoster().soldiers[0]?.armor).toEqual(['gambeson']);
    expect(purse(root)).toBe('44');
  });

  it('does not start a drag for gear the shop cannot sell, and reports invalid drops', () => {
    const { root } = setup();
    // Empty the purse so every item is unavailable.
    for (let i = 0; i < 3; i += 1) {
      click(armoryItem(root, 'weapon', 'longsword'));
      click(zone(root, 0, 'stowed'));
    }
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 1, 'held'));
    click(must(root, '[data-action="tab"][data-tab="armor"]'));
    click(armoryItem(root, 'armor', 'chainmail'));
    click(zone(root, 2, 'armor'));
    click(must(root, '[data-action="tab"][data-tab="weapons"]'));

    const disabled = armoryItem(root, 'weapon', 'longsword');
    expect(disabled.hasAttribute('disabled')).toBe(true);
    const transfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    const start = dragEvent('dragstart', { dataTransfer: transfer });
    disabled.dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
    expect(root.classList.contains('is-dragging')).toBe(false);

    // A drop without a drag and a drop outside a zone are ignored.
    zone(root, 0, 'held').dispatchEvent(dragEvent('drop', { dataTransfer: transfer }));
    expect(root.classList.contains('is-dragging')).toBe(false);

    // Moving items is blocked where the destination cannot legally hold them.
    click(must(root, '[data-action="clear"]'));
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'held'));
    click(must(root, '[data-action="tab"][data-tab="weapons"]'));
    click(armoryItem(root, 'weapon', 'axe'));
    click(zone(root, 0, 'stowed'));
    // Build a full target on soldier 1.
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 1, 'held'));
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 1, 'held'));
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 1, 'stowed'));

    const filled = must<HTMLElement>(zone(root, 0, 'held'), '.muster-chip');
    const moveTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    filled.dispatchEvent(dragEvent('dragstart', { dataTransfer: moveTransfer }));
    // An armour zone refuses moved gear and leaves the item where it was.
    zone(root, 1, 'armor').dispatchEvent(dragEvent('dragover', { dataTransfer: moveTransfer }));
    expect(status(root)).toContain('Items move between hands, pack and soldiers only.');
    zone(root, 1, 'armor').dispatchEvent(dragEvent('drop', { dataTransfer: moveTransfer }));
    expect(status(root)).toContain('Items move between hands, pack and soldiers only.');
    expect(root.querySelector('.muster-chip[data-soldier="0"]')).not.toBeNull();
    expect(root.querySelector('.muster-chip[data-soldier="1"]')).not.toBeNull();

    // Dropping into a full soldier's hands reports capacity rather than losing gear.
    const refilled = must<HTMLElement>(zone(root, 0, 'held'), '.muster-chip');
    refilled.dispatchEvent(dragEvent('dragstart', { dataTransfer: moveTransfer }));
    zone(root, 1, 'held').dispatchEvent(dragEvent('drop', { dataTransfer: moveTransfer }));
    expect(status(root)).toContain('Odysseus already carries 3 items.');
    expect(zone(root, 0, 'held').querySelectorAll('.muster-chip')).toHaveLength(2);
  });

  it('sets and edits reaction stances beneath the armour section', () => {
    const { view, root } = setup();
    click(armoryItem(root, 'weapon', 'longsword'));
    click(zone(root, 0, 'held'));
    click(must(root, '[data-action="tab"][data-tab="gear"]'));
    click(armoryItem(root, 'tool', 'shield'));
    click(zone(root, 0, 'held'));

    const stanceSection = () => must<HTMLElement>(card(root, 0), '.stance-group');
    expect(stanceSection().textContent).toContain('Reaction stance');
    expect(stanceSection().querySelector('.reaction-card.muster-reaction-card')).not.toBeNull();
    expect(
      must<HTMLElement>(stanceSection(), '.reaction-mode-btn.is-active').textContent?.trim(),
    ).toBe('Defensive');
    const labels = () =>
      [...stanceSection().querySelectorAll('.reaction-pref-label')].map(
        (node) => node.textContent ?? '',
      );
    const dodge = 'Dodge (d4 > 1)';
    expect(labels()).toEqual(['Parry with Shield', dodge]);

    // Switch to aggressive: the preference list and shield fallback are retained.
    click(
      must<HTMLElement>(
        stanceSection(),
        '[data-action="stance-mode"][data-mode="aggressive"]',
      ),
    );
    expect(view.getRoster().soldiers[0]?.stance?.mode).toBe('aggressive');
    expect(labels()).toEqual(['Longsword']);

    click(
      must<HTMLElement>(
        stanceSection(),
        '[data-action="stance-mode"][data-mode="defensive"]',
      ),
    );
    expect(labels()).toEqual(['Parry with Shield', dodge]);

    // Reorder the priority list.
    click(
      must<HTMLElement>(
        stanceSection(),
        '[data-focus-key="stance-move-down-0-0"]',
      ),
    );
    expect(view.getRoster().soldiers[0]?.stance?.defenses).toEqual([
      { kind: 'dodge' },
      { kind: 'parry', item: { kind: 'tool', id: 'shield' } },
    ]);
    expect(labels()).toEqual([dodge, 'Parry with Shield']);

    // Add another defence from the remaining options.
    const addSelect = must<HTMLSelectElement>(stanceSection(), '.reaction-add');
    changeSelect(addSelect, '0');
    expect(view.getRoster().soldiers[0]?.stance?.defenses).toEqual([
      { kind: 'dodge' },
      { kind: 'parry', item: { kind: 'tool', id: 'shield' } },
      { kind: 'parry', item: { kind: 'weapon', id: 'longsword' } },
    ]);
    expect(labels()).toEqual([dodge, 'Parry with Shield', 'Parry with Longsword']);

    // Remove the top preference; focus moves to the new top row.
    click(
      must<HTMLElement>(
        stanceSection(),
        '[data-focus-key="stance-remove-0-0"]',
      ),
    );
    expect(labels()).toEqual(['Parry with Shield', 'Parry with Longsword']);
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe(
      'stance-remove-0-0',
    );
  });

  it('handles drops onto the soldier figure as smart placement and cleans up dragend', () => {
    const { view, root } = setup();
    const bow = armoryItem(root, 'weapon', 'longbow');
    const transfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    bow.dispatchEvent(dragEvent('dragstart', { dataTransfer: transfer }));
    const figure = zone(root, 0, 'soldier');
    const over = dragEvent('dragover', { dataTransfer: transfer });
    figure.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe('copy');
    expect(status(root)).toContain('Longbow → Beowulf\'s hands · 5 coins');
    figure.dispatchEvent(dragEvent('drop', { dataTransfer: transfer }));
    expect(view.getRoster().soldiers[0]?.held).toEqual([{ kind: 'weapon', id: 'longbow' }]);
    expect(purse(root)).toBe('45');

    // Drag a chip to the pack using the figure (auto placement prefers hands, falls back).
    click(armoryItem(root, 'weapon', 'dagger'));
    click(zone(root, 0, 'stowed'));
    const chip = must<HTMLElement>(zone(root, 0, 'stowed'), '.muster-chip');
    const moveTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
    chip.dispatchEvent(dragEvent('dragstart', { dataTransfer: moveTransfer }));
    const pack = zone(root, 0, 'stowed');
    pack.dispatchEvent(dragEvent('dragover', { dataTransfer: moveTransfer }));
    pack.dispatchEvent(dragEvent('drop', { dataTransfer: moveTransfer }));
    // The bow occupies both hands, so auto placement leaves the dagger in the pack.
    expect(view.getRoster().soldiers[0]?.held).toEqual([{ kind: 'weapon', id: 'longbow' }]);
    expect(view.getRoster().soldiers[0]?.stowed).toEqual([{ kind: 'weapon', id: 'dagger' }]);

    // Dropping in place is a harmless no-op, and dragend always clears the state.
    const chipAgain = must<HTMLElement>(zone(root, 0, 'stowed'), '.muster-chip');
    chipAgain.dispatchEvent(dragEvent('dragstart', { dataTransfer: moveTransfer }));
    zone(root, 0, 'stowed').dispatchEvent(dragEvent('drop', { dataTransfer: moveTransfer }));
    chipAgain.dispatchEvent(dragEvent('dragend'));
    expect(root.classList.contains('is-dragging')).toBe(false);
    expect(view.getRoster().soldiers[0]?.stowed).toHaveLength(1);
  });
});
