const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 20;

/** Crockford-style base32 room secret: 20 characters = 100 bits. */
export function generateRoomCode(): string {
  const random = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(random);
  let raw = '';
  for (const byte of random) raw += ALPHABET[byte % ALPHABET.length];
  return formatRoomCode(raw);
}

/** Uppercase, strip separators and map visually ambiguous letters. */
export function normalizeRoomCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
}

export function formatRoomCode(value: string): string {
  const raw = normalizeRoomCode(value);
  return raw.match(/.{1,5}/g)?.join('-') ?? raw;
}

export function validRoomCode(value: string): boolean {
  const raw = normalizeRoomCode(value);
  return raw.length === CODE_LENGTH && [...raw].every((char) => ALPHABET.includes(char));
}

export function roomCodeFromLocation(hash = location.hash): string | null {
  const match = /(?:^#|&)room=([^&]+)/.exec(hash);
  if (!match) return null;
  const code = match[1]!;
  return validRoomCode(code) ? formatRoomCode(code) : null;
}

export function roomLink(code: string): string {
  const url = new URL(location.href);
  url.hash = `room=${formatRoomCode(code)}`;
  return url.toString();
}

export function setRoomLocation(code: string | null): void {
  if (code === null) {
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(null, '', url.toString());
  } else {
    history.replaceState(null, '', roomLink(code));
  }
}
