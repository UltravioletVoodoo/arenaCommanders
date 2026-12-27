import { describe, expect, it } from 'vitest';
import {
  NET_PROTOCOL_VERSION,
  RULES_VERSION,
  canonicalJson,
  commitmentHash,
  createPlayerIdentity,
  descriptorHash,
  descriptorProblem,
  importPublicKey,
  newMatchId,
  newSalt,
  randomToken,
  recordShapeProblem,
  sha256Hex,
  signDescriptor,
  signRecord,
  signValue,
  stateDigest,
  verifyDescriptor,
  verifyRecordSignature,
  verifyValue,
  type GameRecordBody,
  type MatchDescriptor,
  type RecordBase,
} from '../src';
import { NORTH, SOUTH, START_TILES, createGame } from '@arena/engine';

const r = (protocol: unknown, rules: unknown, matchId: unknown, seed: unknown, seats: unknown) =>
  ({
    protocol,
    rules,
    matchId,
    seed,
    seats,
  }) as unknown as MatchDescriptor;

async function validDescriptor(): Promise<MatchDescriptor> {
  const [a, b] = await Promise.all([createPlayerIdentity(), createPlayerIdentity()]);
  return {
    protocol: NET_PROTOCOL_VERSION,
    rules: RULES_VERSION,
    matchId: await newMatchId(),
    seed: 1,
    seats: [{ publicKey: a.publicKey }, { publicKey: b.publicKey }],
  };
}

function bodyBase(overrides: Record<string, unknown> = {}): RecordBase & Record<string, unknown> {
  return {
    protocol: NET_PROTOCOL_VERSION,
    matchId: 'm'.repeat(24),
    author: 0,
    seq: 0,
    type: 'resign',
    round: 1,
    ...overrides,
  };
}

describe('canonicalJson', () => {
  it('encodes primitives, arrays and objects deterministically', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(true)).toBe('true');
    expect(canonicalJson(false)).toBe('false');
    expect(canonicalJson('a"b')).toBe('"a\\"b"');
    expect(canonicalJson(1.5)).toBe('1.5');
    expect(canonicalJson([1, undefined, 'x'])).toBe('[1,null,"x"]');
    expect(canonicalJson({ b: 1, a: 2, c: undefined })).toBe('{"a":2,"b":1}');
  });

  it('rejects values that cannot be canonicalized', () => {
    expect(() => canonicalJson(Number.NaN)).toThrow(/non-finite/);
    expect(() => canonicalJson(Infinity)).toThrow(/non-finite/);
    expect(() => canonicalJson(undefined)).toThrow(/Cannot canonicalize/);
    expect(() => canonicalJson(() => undefined)).toThrow(/Cannot canonicalize/);
    expect(() => canonicalJson(Symbol('x'))).toThrow(/Cannot canonicalize/);
  });
});

describe('crypto helpers', () => {
  it('hashes, signs, verifies, and rejects malformed signatures', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await randomToken(8)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect((await newSalt()).length).toBeGreaterThan(10);
    expect((await newMatchId()).length).toBeGreaterThanOrEqual(16);

    const identity = await createPlayerIdentity();
    const value = { hello: 'world', n: 2 };
    const signature = await signValue(identity.privateKey, value);
    expect(await verifyValue(identity.privateKey, signature, value)).toBe(false);
    const publicKey = await importPublicKey(identity.publicKey);
    expect(await verifyValue(publicKey, signature, value)).toBe(true);
    expect(await verifyValue(publicKey, signature, { hello: 'other' })).toBe(false);
    expect(await verifyValue(publicKey, 'not base64!', value)).toBe(false);
  });
});

describe('descriptor validation', () => {
  it('accepts a valid descriptor and reports every invalid field', async () => {
    const valid = await validDescriptor();
    expect(descriptorProblem(valid)).toBeNull();
    expect(descriptorProblem(r(2, RULES_VERSION, valid.matchId, 1, valid.seats))).toMatch(/protocol/);
    expect(descriptorProblem(r(1, RULES_VERSION + 1, valid.matchId, 1, valid.seats))).toMatch(/rules version/);
    expect(descriptorProblem(r(1, RULES_VERSION, 123, 1, valid.seats))).toMatch(/identifier/);
    expect(descriptorProblem(r(1, RULES_VERSION, 'short', 1, valid.seats))).toMatch(/identifier/);
    expect(descriptorProblem(r(1, RULES_VERSION, valid.matchId, 1.5, valid.seats))).toMatch(/seed/);
    expect(descriptorProblem(r(1, RULES_VERSION, valid.matchId, -1, valid.seats))).toMatch(/seed/);
    expect(descriptorProblem(r(1, RULES_VERSION, valid.matchId, 1, 'seats'))).toMatch(/keys/);
    expect(descriptorProblem(r(1, RULES_VERSION, valid.matchId, 1, [valid.seats[0]]))).toMatch(/keys/);
    expect(
      descriptorProblem(r(1, RULES_VERSION, valid.matchId, 1, [valid.seats[0], { publicKey: '' }])),
    ).toMatch(/keys/);
    expect(
      descriptorProblem(r(1, RULES_VERSION, valid.matchId, 1, [valid.seats[0], null])),
    ).toMatch(/keys/);
  });

  it('verifies descriptor signatures and rejects bad signers', async () => {
    const identity = await createPlayerIdentity();
    const other = await createPlayerIdentity();
    const descriptor = await validDescriptor();
    const [key0, key1] = await Promise.all([
      importPublicKey(identity.publicKey),
      importPublicKey(other.publicKey),
    ]);
    const envelope = await signDescriptor(descriptor, 0, identity.privateKey);
    expect(await verifyDescriptor(envelope, [key0, key0])).toBeNull();
    expect(await verifyDescriptor({ ...envelope, by: 2 as 0 | 1 }, [key0, key1])).toMatch(/signer/);
    expect(await verifyDescriptor(envelope, [key1, key1])).toMatch(/signature/);
    expect(
      await verifyDescriptor(
        {
          ...envelope,
          descriptor: { ...descriptor, rules: (RULES_VERSION + 1) as typeof RULES_VERSION },
        },
        [key0, key1],
      ),
    ).toMatch(/rules version/);
    expect(await descriptorHash(descriptor)).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await commitmentHash(descriptor, 0, 'muster', 0, { soldiers: [] }, 'salt'),
    ).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('record shape validation', () => {
  it('rejects every malformed record shape', () => {
    expect(recordShapeProblem(null)).toMatch(/not an object/);
    expect(recordShapeProblem('record')).toMatch(/not an object/);
    expect(recordShapeProblem({})).toMatch(/no signature/);
    expect(recordShapeProblem({ signature: 's' })).toMatch(/no body/);
    expect(recordShapeProblem({ signature: 's', body: null })).toMatch(/no body/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ type: 'bogus' }) })).toMatch(/unknown/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ protocol: 2 }) })).toMatch(/protocol/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ matchId: 5 }) })).toMatch(/match identifier/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ author: 2 }) })).toMatch(/author/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ seq: -1 }) })).toMatch(/sequence/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase({ seq: 1.5 }) })).toMatch(/sequence/);
    expect(recordShapeProblem({ signature: 's', body: bodyBase() })).toBeNull();
  });

  it('signs and verifies records and hashes game state', async () => {
    const identity = await createPlayerIdentity();
    const other = await createPlayerIdentity();
    const body = bodyBase() as unknown as GameRecordBody;
    const record = await signRecord(identity.privateKey, body);
    const publicKey = await importPublicKey(identity.publicKey);
    const otherKey = await importPublicKey(other.publicKey);
    expect(await verifyRecordSignature(record, publicKey)).toBe(true);
    expect(await verifyRecordSignature(record, otherKey)).toBe(false);
    expect(recordShapeProblem(record)).toBeNull();

    const state = createGame(
      [
        {
          soldiers: START_TILES[0]!.map((tile) => ({
            tile,
            facing: SOUTH,
            held: [],
            stowed: [],
            armor: [],
          })),
        },
        {
          soldiers: START_TILES[1]!.map((tile) => ({
            tile,
            facing: NORTH,
            held: [],
            stowed: [],
            armor: [],
          })),
        },
      ],
      1,
    );
    expect(await stateDigest(state)).toMatch(/^[0-9a-f]{64}$/);
  });
});
