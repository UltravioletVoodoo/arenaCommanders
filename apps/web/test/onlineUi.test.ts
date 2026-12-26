import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatRoomCode,
  generateRoomCode,
  normalizeRoomCode,
  roomCodeFromLocation,
  validRoomCode,
} from '../src/online/code';
import { createOnlineView } from '../src/online/onlineView';

describe('online room codes', () => {
  it('generates and validates 100-bit grouped codes', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/);
    expect(validRoomCode(code)).toBe(true);
    expect(validRoomCode(code.replace(/-/g, ' ').toLowerCase())).toBe(true);
    expect(validRoomCode('short')).toBe(false);
  });

  it('normalizes ambiguous letters and extracts room links from the fragment', () => {
    expect(normalizeRoomCode('abcde-fghjk-mnpqr-stvwx')).toBe('ABCDEFGHJKMNPQRSTVWX');
    expect(normalizeRoomCode('O0I1L U')).toBe('00111V');
    expect(formatRoomCode('abcdefghjkmnpqrstvwx')).toBe('ABCDE-FGHJK-MNPQR-STVWX');
    expect(roomCodeFromLocation('#room=abcde-fghjk-mnpqr-stvwx')).toBe('ABCDE-FGHJK-MNPQR-STVWX');
    expect(roomCodeFromLocation('#room=nope')).toBeNull();
    expect(roomCodeFromLocation('#other=1')).toBeNull();
  });
});

describe('online view', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  function setup() {
    const handlers = {
      onLeave: vi.fn(),
    };
    const lobby = document.createElement('div');
    let lobbyVisible = false;
    const view = createOnlineView({
      onLeave: handlers.onLeave,
      lobbyElement: lobby,
      setLobbyVisible: (visible) => {
        lobbyVisible = visible;
      },
    });
    document.body.append(view.element, view.banner, lobby);
    return { view, handlers, lobby, isLobbyVisible: () => lobbyVisible };
  }

  it('renders the host room inline with simple copy and leave controls', () => {
    const { view, handlers, lobby, isLobbyVisible } = setup();
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'host',
      connected: false,
      error: null,
    });
    expect(view.element.hidden).toBe(true);
    expect(isLobbyVisible()).toBe(true);
    expect(lobby.textContent).toContain('ABCDE-FGHJK-MNPQR-STVWX');
    expect(lobby.textContent).toContain('Waiting for your opponent to join');
    expect(lobby.textContent).not.toContain('invitation');
    expect(lobby.querySelector('#online-link')).toBeNull();
    expect(lobby.querySelector('.online-spinner')).not.toBeNull();
    expect([...lobby.querySelectorAll('.online-label')].map((label) => label.textContent)).toEqual([
      'Code',
      'Link',
    ]);
    expect(lobby.querySelector('[data-room-link]')?.textContent).toBe(
      'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
    );
    expect(lobby.querySelector('[data-room-link]')?.getAttribute('title')).toBe(
      'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
    );
    expect(lobby.querySelector('[data-room-link]')?.classList.contains('online-code')).toBe(true);
    expect(lobby.querySelector('[data-room-link]')?.classList.contains('online-link')).toBe(true);
    expect(lobby.querySelector('[data-online-action="copy-code"]')?.textContent).toBe('Copy');
    expect(lobby.querySelector('[data-online-action="copy-link"]')?.textContent).toBe('Copy');
    expect(lobby.querySelector('[data-online-action="copy-code"]')?.classList.contains('ui-btn')).toBe(
      true,
    );
    expect(lobby.querySelector('[data-online-action="admit"]')).toBeNull();
    lobby.querySelector<HTMLButtonElement>('[data-online-action="leave"]')!.click();
    expect(handlers.onLeave).toHaveBeenCalledOnce();
  });

  it('renders guest waiting, muster wait, errors, banners and can hide', () => {
    const { view, lobby, isLobbyVisible } = setup();
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'guest',
      connected: true,
      error: null,
    });
    expect(lobby.textContent).toContain('Connected. Starting the match');
    expect(lobby.querySelector('.online-spinner')).toBeNull();
    expect(lobby.querySelector('[data-online-action="admit"]')).toBeNull();

    view.showMusterWait({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      connected: false,
      opponentCommitted: false,
    });
    expect(isLobbyVisible()).toBe(false);
    expect(view.element.textContent).toContain('Army committed');
    expect(view.element.textContent).toContain('connection dropped');

    view.showMusterWait({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      connected: true,
      opponentCommitted: true,
    });
    expect(view.element.textContent).toContain('Both armies are committed');

    view.showError('Could not connect', 'No relay answered.');
    expect(view.element.textContent).toContain('No relay answered.');

    view.setBanner('Waiting for opponent');
    expect(view.banner.hidden).toBe(false);
    expect(view.banner.textContent).toBe('Waiting for opponent');
    view.setBanner(null);
    expect(view.banner.hidden).toBe(true);

    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'x',
      role: 'host',
      connected: false,
      error: 'Relay rejected the room',
    });
    expect(lobby.textContent).toContain('Relay rejected the room');
    expect(view.element.hidden).toBe(true);

    view.hide();
    expect(view.element.hidden).toBe(true);
    expect(isLobbyVisible()).toBe(false);
    expect(lobby.textContent).toBe('');
    expect(view.element.textContent).toBe('');
  });

  it('copies the link and code through the clipboard and reports failures', async () => {
    const { view, lobby } = setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'host',
      connected: false,
      error: null,
    });
    lobby.querySelector<HTMLButtonElement>('[data-online-action="copy-link"]')!.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX');
    await Promise.resolve();
    expect(lobby.textContent).toContain('Link copied.');
    lobby.querySelector<HTMLButtonElement>('[data-online-action="copy-code"]')!.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('ABCDE-FGHJK-MNPQR-STVWX');
    await Promise.resolve();
    expect(lobby.textContent).toContain('Code copied.');
  });
});
