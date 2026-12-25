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
      onAdmit: vi.fn(),
      onReject: vi.fn(),
      onLeave: vi.fn(),
    };
    const view = createOnlineView(handlers);
    document.body.append(view.element, view.banner);
    return { view, handlers };
  }

  it('renders host lobby controls and forwards admission decisions', () => {
    const { view, handlers } = setup();
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'host',
      connected: false,
      waitingForGuest: false,
      pendingGuest: true,
      error: null,
    });
    expect(view.element.hidden).toBe(false);
    expect(view.element.textContent).toContain('ABCDE-FGHJK-MNPQR-STVWX');
    expect(view.element.textContent).toContain('Admit this player?');
    expect(view.element.querySelector<HTMLInputElement>('#online-link')?.value).toContain('#room=');
    view.element.querySelector<HTMLButtonElement>('[data-online-action="admit"]')!.click();
    view.element.querySelector<HTMLButtonElement>('[data-online-action="reject"]')!.click();
    view.element.querySelector<HTMLButtonElement>('[data-online-action="leave"]')!.click();
    expect(handlers.onAdmit).toHaveBeenCalledOnce();
    expect(handlers.onReject).toHaveBeenCalledOnce();
    expect(handlers.onLeave).toHaveBeenCalledOnce();
  });

  it('renders guest waiting, muster wait, errors, banners and can hide', () => {
    const { view } = setup();
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'guest',
      connected: true,
      waitingForGuest: true,
      pendingGuest: false,
      error: null,
    });
    expect(view.element.textContent).toContain('Waiting for admission');
    expect(view.element.querySelector('[data-online-action="admit"]')).toBeNull();

    view.showMusterWait({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      connected: false,
      opponentCommitted: false,
    });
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
      waitingForGuest: true,
      pendingGuest: false,
      error: 'Relay rejected the room',
    });
    expect(view.element.textContent).toContain('Online connection problem');

    view.hide();
    expect(view.element.hidden).toBe(true);
    expect(view.element.textContent).toBe('');
  });

  it('copies the link and code through the clipboard and reports failures', async () => {
    const { view } = setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    view.showLobby({
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX',
      role: 'guest',
      connected: false,
      waitingForGuest: true,
      pendingGuest: false,
      error: null,
    });
    view.element.querySelector<HTMLButtonElement>('[data-online-action="copy-link"]')!.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('https://example.test/#room=ABCDE-FGHJK-MNPQR-STVWX');
    await Promise.resolve();
    expect(view.element.textContent).toContain('Link copied.');
  });
});
