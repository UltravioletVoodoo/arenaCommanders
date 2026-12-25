import { beforeEach, describe, expect, it } from 'vitest';
import { createMainMenu } from '../src/menu/mainMenu';

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function submit(form: HTMLFormElement): void {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

function setup() {
  const starts: number[] = [];
  const menu = createMainMenu({
    initialSeed: 7,
    onStartMatch: (seed) => starts.push(seed),
  });
  document.body.append(menu.element);
  return { menu, starts };
}

describe('main menu', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('starts hidden and shows the title and two home options', () => {
    const { menu } = setup();
    expect(menu.isOpen()).toBe(false);
    expect(menu.getScreen()).toBeNull();
    expect(menu.element.hidden).toBe(true);

    menu.show();
    expect(menu.isOpen()).toBe(true);
    expect(menu.getScreen()).toBe('home');
    expect(menu.element.hidden).toBe(false);
    expect(menu.element.textContent).toContain('Arena Commanders');
    expect(menu.element.textContent).toContain('1P');
    expect(menu.element.textContent).toContain('2P');
    expect(menu.element.querySelectorAll('.menu-option')).toHaveLength(2);
    expect(menu.element.querySelector('[data-menu-action="settings"]')).toBeNull();
    expect(menu.element.textContent).not.toContain('Settings');
    expect(menu.element.textContent).not.toContain('Token appearance');
  });

  it('navigates to the 1P seed picker and opens mustering with a validated seed', () => {
    const { menu, starts } = setup();
    menu.show();

    click(must(menu.element, '[data-menu-action="1p"]'));
    expect(menu.getScreen()).toBe('1p');
    expect(menu.element.querySelector('#scenario-p1')).toBeNull();
    expect(menu.element.querySelector('#scenario-p2')).toBeNull();
    expect(menu.element.textContent).toContain('Muster your army');

    const form = must<HTMLFormElement>(menu.element, '.scenario-form');
    const seed = must<HTMLInputElement>(menu.element, '#scenario-seed');
    const error = must<HTMLParagraphElement>(menu.element, '.scenario-error');
    expect(seed.value).toBe('7');

    seed.value = 'abc';
    submit(form);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('non-negative whole number');
    expect(starts).toEqual([]);

    seed.value = '   ';
    submit(form);
    expect(error.hidden).toBe(true);
    expect(starts).toHaveLength(1);
    expect(Number.isInteger(starts[0])).toBe(true);
    expect(starts[0]).toBeGreaterThanOrEqual(0);

    seed.value = '42';
    submit(form);
    expect(starts).toEqual([starts[0], 42]);

    click(must(menu.element, '[data-menu-action="back"]'));
    expect(menu.getScreen()).toBe('home');
  });

  it('explains that online 2P is a later iteration and returns home', () => {
    const { menu } = setup();
    menu.show();
    click(must(menu.element, '[data-menu-action="2p"]'));
    expect(menu.getScreen()).toBe('2p');
    expect(menu.element.textContent).toContain('Online multiplayer is planned for a later iteration.');
    click(must(menu.element, '[data-menu-action="back"]'));
    expect(menu.getScreen()).toBe('home');
  });

  it('updates the seed and forgets any removed screen', () => {
    const { menu } = setup();
    menu.show();
    menu.setSeed(99);
    expect(must<HTMLInputElement>(menu.element, '#scenario-seed').value).toBe('99');
    expect(menu.element.querySelector('[data-screen="settings"]')).toBeNull();
  });

  it('hides and cleans up', () => {
    const { menu } = setup();
    menu.show('1p');
    expect(menu.getScreen()).toBe('1p');
    menu.hide();
    expect(menu.isOpen()).toBe(false);
    expect(menu.getScreen()).toBeNull();
    menu.destroy();
    expect(document.body.contains(menu.element)).toBe(false);
  });
});
