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
  const singles: number[] = [];
  const creates: number[] = [];
  const joins: string[] = [];
  const rulebooks: number[] = [];
  const menu = createMainMenu({
    onPlaySinglePlayer: () => singles.push(1),
    onCreateOnline: () => creates.push(1),
    onJoinOnline: (code) => joins.push(code),
    onOpenRulebook: () => rulebooks.push(1),
  });
  document.body.append(menu.element);
  return { menu, singles, creates, joins, rulebooks };
}

describe('main menu', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('starts hidden and shows the title and home options', () => {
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
    expect(menu.element.textContent).toContain('Rulebook');
    expect(menu.element.querySelectorAll('.menu-option')).toHaveLength(3);
    expect(menu.element.querySelector('[data-menu-action="settings"]')).toBeNull();
    expect(menu.element.textContent).not.toContain('Settings');
    expect(menu.element.textContent).not.toContain('Token appearance');
  });

  it('opens the rulebook from the home options', () => {
    const { menu, rulebooks } = setup();
    menu.show();
    click(must(menu.element, '[data-menu-action="rulebook"]'));
    expect(rulebooks).toEqual([1]);
  });

  it('starts single player directly without an intermediate seed screen', () => {
    const { menu, singles } = setup();
    menu.show();

    click(must(menu.element, '[data-menu-action="1p"]'));
    expect(singles).toEqual([1]);
    expect(menu.element.querySelector('[data-screen="1p"]')).toBeNull();
    expect(menu.element.querySelector('#scenario-seed')).toBeNull();
    expect(menu.element.textContent).not.toContain('Muster your army');
  });

  it('creates an online room and validates a room code before joining', () => {
    const { menu, creates, joins } = setup();
    menu.show();
    click(must(menu.element, '[data-menu-action="2p"]'));
    expect(menu.getScreen()).toBe('2p');
    expect(menu.element.textContent).not.toContain('No account or game server');
    expect(menu.element.textContent).not.toContain('WebRTC');
    expect(menu.element.textContent).toContain('Create Room');
    expect(menu.element.textContent).toContain('Join Room');
    expect(must(menu.element, '[data-menu-action="create-online"]').classList.contains('ui-btn')).toBe(
      true,
    );
    expect(must(menu.element, '.online-join-form button[type="submit"]').classList.contains('ui-btn')).toBe(
      true,
    );
    expect(must(menu.element, '[data-online-back] button').classList.contains('ui-btn')).toBe(true);

    const entry = must<HTMLElement>(menu.element, '[data-online-entry]');
    const back = must<HTMLElement>(menu.element, '[data-online-back]');
    menu.setOnlineRoomVisible(true);
    expect(entry.hidden).toBe(true);
    expect(menu.onlineRoom.hidden).toBe(false);
    expect(back.hidden).toBe(true);
    menu.onlineRoom.textContent = 'room details';
    menu.setOnlineRoomVisible(false);
    expect(entry.hidden).toBe(false);
    expect(menu.onlineRoom.hidden).toBe(true);
    expect(menu.onlineRoom.textContent).toBe('');
    expect(back.hidden).toBe(false);

    click(must(menu.element, '[data-menu-action="create-online"]'));
    expect(creates).toEqual([1]);

    const form = must<HTMLFormElement>(menu.element, '.online-join-form');
    const code = must<HTMLInputElement>(menu.element, '#online-code');
    const error = must<HTMLParagraphElement>(menu.element, '.online-code-error');
    code.value = 'short';
    submit(form);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('full room code');
    expect(joins).toEqual([]);

    code.value = 'abcde-fghjk-mnpqr-stvwx';
    submit(form);
    expect(error.hidden).toBe(true);
    expect(joins).toEqual(['ABCDE-FGHJK-MNPQR-STVWX']);

    click(must(menu.element, '[data-menu-action="back"]'));
    expect(menu.getScreen()).toBe('home');
  });

  it('only has home and multiplayer screens', () => {
    const { menu } = setup();
    menu.show();
    expect(menu.element.querySelector('[data-screen="1p"]')).toBeNull();
    expect(menu.element.querySelector('[data-screen="settings"]')).toBeNull();
    expect(menu.element.textContent).not.toContain('Muster your army');
  });

  it('hides and cleans up', () => {
    const { menu } = setup();
    menu.show('2p');
    expect(menu.getScreen()).toBe('2p');
    menu.hide();
    expect(menu.isOpen()).toBe(false);
    expect(menu.getScreen()).toBeNull();
    menu.destroy();
    expect(document.body.contains(menu.element)).toBe(false);
  });
});
