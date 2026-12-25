import { canonicalJson } from './canonical';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export async function randomToken(bytes = 16): Promise<string> {
  const random = new Uint8Array(bytes);
  crypto.getRandomValues(random);
  return toBase64Url(random);
}

/** A local player's signing identity. The private key is never exported. */
export interface PlayerIdentity {
  readonly publicKey: string;
  readonly publicJwk: JsonWebKey;
  readonly privateKey: CryptoKey;
}

export async function createPlayerIdentity(): Promise<PlayerIdentity> {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicKey = canonicalJson(publicJwk);
  // Re-import the private key as non-extractable. IndexedDB can still store
  // the CryptoKey object itself for same-browser resume.
  const privateKey = await crypto.subtle.importKey('jwk', privateJwk, 'Ed25519', false, ['sign']);
  return { publicKey, publicJwk, privateKey };
}

export async function importPublicKey(publicKey: string): Promise<CryptoKey> {
  const jwk = JSON.parse(publicKey) as JsonWebKey;
  return crypto.subtle.importKey('jwk', jwk, 'Ed25519', true, ['verify']);
}

async function signBytes(privateKey: CryptoKey, text: string): Promise<string> {
  const signature = await crypto.subtle.sign('Ed25519', privateKey, encoder.encode(text));
  return toBase64Url(new Uint8Array(signature));
}

async function verifyBytes(publicKey: CryptoKey, signature: string, text: string): Promise<boolean> {
  try {
    return await crypto.subtle.verify(
      'Ed25519',
      publicKey,
      fromBase64Url(signature),
      encoder.encode(text),
    );
  } catch {
    return false;
  }
}

/** Sign a JSON value over its canonical encoding. */
export async function signValue(privateKey: CryptoKey, value: unknown): Promise<string> {
  return signBytes(privateKey, canonicalJson(value));
}

export async function verifyValue(
  publicKey: CryptoKey,
  signature: string,
  value: unknown,
): Promise<boolean> {
  return verifyBytes(publicKey, signature, canonicalJson(value));
}

export { decoder };
