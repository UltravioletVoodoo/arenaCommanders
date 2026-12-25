import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMainMenu } from '../src/menu/mainMenu';
import type { MatchConfig } from '../src/match/session';
import type { TokenVariant } from '../src/tokens/model';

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

const INITIAL: MatchConfig = { p1Preset: 'men-at-arms', p2Preset: 'archers', seed: 7 };

function setup() {
  const starts: MatchConfig[] = [];
  const variants: TokenVariant[] = [];
  const menu = createMainMenu({
    initialConfig: INITIAL,
    tokenVariant: 'medallion',
    onStartMatch: (config) => starts.push(config),
    onTokenVariantChange: (variant) => variants.push(variant),
  });
  document.body.append(menu.element);
  return { menu, starts, variants };
}

describe('main menu', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('starts hidden and shows the title and three home options', () => {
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
    expect(menu.element.textContent).toContain('Settings');
  });

  it('navigates to the 1P scenario picker and starts a validated match', () => {
    const { menu, starts } = setup();
    menu.show();

    click(must(menu.element, '[data-menu-action="1p"]'));
    expect(menu.getScreen()).toBe('1p');

    const form = must<HTMLFormElement>(menu.element, '.scenario-form');
    const p1 = must<HTMLSelectElement>(menu.element, '#scenario-p1');
    const p2 = must<HTMLSelectElement>(menu.element, '#scenario-p2');
    const seed = must<HTMLInputElement>(menu.element, '#scenario-seed');
    const error = must<HTMLParagraphElement>(menu.element, '.scenario-error');

    expect(p1.value).toBe('men-at-arms');
    expect(p2.value).toBe('archers');
    expect(seed.value).toBe('7');

    seed.value = 'abc';
    submit(form);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('non-negative whole number');
    expect(starts).toEqual([]);

    seed.value = '12';
    p1.value = 'not-an-army';
    submit(form);
    expect(error.textContent).toContain('Choose an army');
    expect(starts).toEqual([]);

    p1.value = 'levy';
    p2.value = 'duelists';
    seed.value = '42';
    submit(form);
    expect(error.hidden).toBe(true);
    expect(starts).toEqual([{ p1Preset: 'levy', p2Preset: 'duelists', seed: 42 }]);

    seed.value = '   ';
    submit(form);
    expect(starts).toHaveLength(2);
    expect(Number.isInteger(starts[1]!.seed)).toBe(true);

    click(must(menu.element, '[data-menu-action="back"]'));
    expect(menu.getScreen()).toBe('home');
  });

  it('shows the 2P placeholder and returns home', () => {
    const { menu } = setup();
    menu.show();
    click(must(menu.element, '[data-menu-action="2p"]'));
    expect(menu.getScreen()).toBe('2p');
    expect(menu.element.textContent).toContain(
      'Peer-to-peer multiplayer has not yet been implemented.',
    );
    click(must(menu.element, '[data-menu-action="back"]'));
    expect(menu.getScreen()).toBe('home');
  });

  it('hosts token settings and reports variant changes', () => {
    const { menu, variants } = setup();
    menu.show();
    click(must(menu.element, '[data-menu-action="settings"]'));
    expect(menu.getScreen()).toBe('settings');

    const buttons = [...menu.element.querySelectorAll<HTMLButtonElement>('.token-option')];
    expect(buttons).toHaveLength(3);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);

    click(buttons[1]!);
    expect(variants).toEqual(['crest']);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);

    click(buttons[1]!);
    expect(variants).toEqual(['crest']);
    menu.setTokenVariant('miniature');
    expect(buttons[2]!.getAttribute('aria-pressed')).toBe('true');

    menu.setConfig({ p1Preset: 'duelists', p2Preset: 'levy', seed: 99 });
    expect(must<HTMLSelectElement>(menu.element, '#scenario-p1').value).toBe('duelists');
    expect(must<HTMLSelectElement>(menu.element, '#scenario-p2').value).toBe('levy');
    expect(must<HTMLInputElement>(menu.element, '#scenario-seed').value).toBe('99');
  });

  it('hides and cleans up', () => {
    const { menu } = setup();
    menu.show('settings');
    expect(menu.getScreen()).toBe('settings');
    menu.hide();
    expect(menu.isOpen()).toBe(false);
    expect(menu.getScreen()).toBeNull();
    menu.destroy();
    expect(document.body.contains(menu.element)).toBe(false);
  });
});
