import type {
  Decision,
  GameState,
  MusterRosterData,
  OrderPlan,
  PlayerId,
} from '@arena/engine';
import { canonicalJson } from './canonical';
import { randomToken, sha256Hex, signValue, verifyValue } from './crypto';

export const NET_PROTOCOL_VERSION = 1;
export const RULES_VERSION = 2;

export interface SeatDescriptor {
  /** Canonical public JWK. The matching private key never leaves its browser. */
  readonly publicKey: string;
}

/** Everything both players must agree on before the first commitment. */
export interface MatchDescriptor {
  readonly protocol: typeof NET_PROTOCOL_VERSION;
  readonly rules: typeof RULES_VERSION;
  readonly matchId: string;
  readonly seed: number;
  readonly seats: readonly [SeatDescriptor, SeatDescriptor];
}

export interface DescriptorEnvelope {
  readonly descriptor: MatchDescriptor;
  readonly by: PlayerId;
  readonly signature: string;
}

export function descriptorProblem(descriptor: MatchDescriptor): string | null {
  if (descriptor.protocol !== NET_PROTOCOL_VERSION) {
    return `This link uses protocol ${descriptor.protocol}; this app speaks protocol ${NET_PROTOCOL_VERSION}.`;
  }
  if (descriptor.rules !== RULES_VERSION) {
    return `This match uses rules version ${descriptor.rules}; this app has rules version ${RULES_VERSION}.`;
  }
  if (typeof descriptor.matchId !== 'string' || descriptor.matchId.length < 16) {
    return 'The match identifier is invalid.';
  }
  if (!Number.isInteger(descriptor.seed) || descriptor.seed < 0) {
    return 'The match seed is invalid.';
  }
  if (
    !Array.isArray(descriptor.seats) ||
    descriptor.seats.length !== 2 ||
    descriptor.seats.some((seat) => typeof seat?.publicKey !== 'string' || seat.publicKey.length === 0)
  ) {
    return 'The player keys are invalid.';
  }
  return null;
}

export async function descriptorHash(descriptor: MatchDescriptor): Promise<string> {
  return sha256Hex(canonicalJson(descriptor));
}

export async function signDescriptor(
  descriptor: MatchDescriptor,
  by: PlayerId,
  privateKey: CryptoKey,
): Promise<DescriptorEnvelope> {
  const unsigned = { descriptor, by };
  return { ...unsigned, signature: await signValue(privateKey, unsigned) };
}

export async function verifyDescriptor(
  envelope: DescriptorEnvelope,
  publicKeys: readonly [CryptoKey, CryptoKey],
): Promise<string | null> {
  const problem = descriptorProblem(envelope.descriptor);
  if (problem) return problem;
  if (envelope.by !== 0 && envelope.by !== 1) return 'The match descriptor has an invalid signer.';
  const seatKey = publicKeys[envelope.by];
  if (!(await verifyValue(seatKey, envelope.signature, { descriptor: envelope.descriptor, by: envelope.by }))) {
    return 'The match descriptor signature is invalid.';
  }
  return null;
}

/** Generate the fixed part of a new match descriptor. The guest seat is added on admission. */
export function newMatchId(): Promise<string> {
  return randomToken(12);
}

export type CommitPhase = 'muster' | 'planning';

export interface CommitPreimage {
  readonly domain: 'arena-commit-v1';
  readonly protocol: typeof NET_PROTOCOL_VERSION;
  readonly rules: typeof RULES_VERSION;
  readonly descriptor: string;
  readonly seat: PlayerId;
  readonly phase: CommitPhase;
  readonly round: number;
  readonly payload: unknown;
  readonly salt: string;
}

export function newSalt(): Promise<string> {
  return randomToken(16);
}

export async function commitmentHash(
  descriptor: MatchDescriptor,
  seat: PlayerId,
  phase: CommitPhase,
  round: number,
  payload: unknown,
  salt: string,
): Promise<string> {
  const preimage: CommitPreimage = {
    domain: 'arena-commit-v1',
    protocol: descriptor.protocol,
    rules: descriptor.rules,
    descriptor: await descriptorHash(descriptor),
    seat,
    phase,
    round,
    payload,
    salt,
  };
  return sha256Hex(canonicalJson(preimage));
}

export interface RecordBase {
  readonly protocol: typeof NET_PROTOCOL_VERSION;
  readonly matchId: string;
  readonly author: PlayerId;
  /** Per-author sequence, starting at zero. Every record type consumes one. */
  readonly seq: number;
}

export interface MusterCommitBody extends RecordBase {
  readonly type: 'musterCommit';
  readonly commit: string;
}

export interface MusterRevealBody extends RecordBase {
  readonly type: 'musterReveal';
  readonly roster: MusterRosterData;
  readonly salt: string;
}

export interface PlanCommitBody extends RecordBase {
  readonly type: 'planCommit';
  readonly round: number;
  readonly commit: string;
}

export interface PlanRevealBody extends RecordBase {
  readonly type: 'planReveal';
  readonly round: number;
  readonly plan: OrderPlan;
  readonly salt: string;
}

export interface DecisionBody extends RecordBase {
  readonly type: 'decision';
  readonly round: number;
  /** Zero-based index of this decision in the whole match. */
  readonly index: number;
  /** Digest of the engine state before the decision was applied. */
  readonly before: string;
  readonly decision: Decision;
}

export interface ResignBody extends RecordBase {
  readonly type: 'resign';
  readonly round: number;
}

export type GameRecordBody =
  | MusterCommitBody
  | MusterRevealBody
  | PlanCommitBody
  | PlanRevealBody
  | DecisionBody
  | ResignBody;

export interface SignedRecord {
  readonly body: GameRecordBody;
  readonly signature: string;
}

const RECORD_TYPES = new Set([
  'musterCommit',
  'musterReveal',
  'planCommit',
  'planReveal',
  'decision',
  'resign',
]);

export function recordShapeProblem(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'Record is not an object.';
  const record = value as Partial<SignedRecord>;
  if (typeof record.signature !== 'string') return 'Record has no signature.';
  const body = record.body as Partial<GameRecordBody> | undefined;
  if (!body || typeof body !== 'object') return 'Record has no body.';
  if (!RECORD_TYPES.has(String(body.type))) return 'Record type is unknown.';
  if (body.protocol !== NET_PROTOCOL_VERSION) return 'Record protocol version does not match.';
  if (typeof body.matchId !== 'string') return 'Record has no match identifier.';
  if (body.author !== 0 && body.author !== 1) return 'Record author is invalid.';
  if (!Number.isInteger(body.seq) || (body.seq as number) < 0) return 'Record sequence is invalid.';
  return null;
}

export async function signRecord(
  privateKey: CryptoKey,
  body: GameRecordBody,
): Promise<SignedRecord> {
  return { body, signature: await signValue(privateKey, body) };
}

export async function verifyRecordSignature(
  record: SignedRecord,
  publicKey: CryptoKey,
): Promise<boolean> {
  return verifyValue(publicKey, record.signature, record.body);
}

/** Complete state digest, including the event log and continuation stack. */
export async function stateDigest(state: GameState): Promise<string> {
  return sha256Hex(canonicalJson(state));
}
