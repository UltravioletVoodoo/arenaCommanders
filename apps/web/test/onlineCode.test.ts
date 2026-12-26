import { afterEach, describe, expect, it } from 'vitest';
import {
  formatRoomCode,
  roomCodeFromLocation,
  roomLink,
  setRoomLocation,
} from '../src/online/code';

describe('online room links and locations', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
  });

  it('formats partial or empty codes without separators', () => {
    expect(formatRoomCode('')).toBe('');
    expect(formatRoomCode('ABC')).toBe('ABC');
    expect(formatRoomCode('ABCDEFGHJKMNPQRSTVWX')).toBe('ABCDE-FGHJK-MNPQR-STVWX');
  });

  it('extracts room codes from fragments in any position', () => {
    history.replaceState(null, '', '/play#x=1&room=abcde-fghjk-mnpqr-stvwx');
    expect(roomCodeFromLocation()).toBe('ABCDE-FGHJK-MNPQR-STVWX');
    expect(roomCodeFromLocation('#other=1&room=abcde-fghjk-mnpqr-stvwx')).toBe(
      'ABCDE-FGHJK-MNPQR-STVWX',
    );
    expect(roomCodeFromLocation('#room=abcde-fghjk-mnpqr-stvwx')).toBe(
      'ABCDE-FGHJK-MNPQR-STVWX',
    );
  });

  it('builds room links and replaces the location fragment', () => {
    history.replaceState(null, '', '/play?x=1#old');
    expect(roomLink('abcde-fghjk-mnpqr-stvwx')).toBe(
      `${location.origin}/play?x=1#room=ABCDE-FGHJK-MNPQR-STVWX`,
    );
    setRoomLocation('abcde-fghjk-mnpqr-stvwx');
    expect(location.hash).toBe('#room=ABCDE-FGHJK-MNPQR-STVWX');
    setRoomLocation(null);
    expect(location.hash).toBe('');
    expect(location.pathname).toBe('/play');
    expect(location.search).toBe('?x=1');
  });
});
