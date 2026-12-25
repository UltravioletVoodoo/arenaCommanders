import type { PlayerId } from '@arena/engine';
import {
  OnlineMatch,
  createPlayerIdentity,
  descriptorProblem,
  importPublicKey,
  randomToken,
  signDescriptor,
  verifyDescriptor,
  type DescriptorEnvelope,
  type MatchDescriptor,
  type OnlineMatchSave,
  type PlayerIdentity,
  type SignedRecord,
} from '@arena/net';
import type { RoomTransport } from './transport';

export type RoomRole = 'host' | 'guest';

export interface WireHello {
  readonly kind: 'hello';
  readonly v: 1;
  readonly publicKey: string;
  readonly role: RoomRole;
}

export interface WireAdmit {
  readonly kind: 'admit';
  readonly v: 1;
  readonly envelope: DescriptorEnvelope;
}

export interface WireRecords {
  readonly kind: 'records';
  readonly v: 1;
  readonly records: readonly SignedRecord[];
}

export interface WireDeny {
  readonly kind: 'deny';
  readonly v: 1;
  readonly reason: string;
}

export interface WireRematch {
  readonly kind: 'rematch';
  readonly v: 1;
  readonly envelope: DescriptorEnvelope;
}

export type WireMessage = WireHello | WireAdmit | WireRecords | WireDeny | WireRematch;

export interface OnlineRoomSave {
  readonly code: string;
  readonly role: RoomRole;
  readonly identity: PlayerIdentity;
  readonly descriptor: MatchDescriptor;
  readonly envelope: DescriptorEnvelope;
  readonly match: OnlineMatchSave;
}

export interface OnlineRoomOptions {
  readonly code: string;
  readonly role: RoomRole;
  readonly identity: PlayerIdentity;
  readonly transport: RoomTransport;
  /** Restore an existing match instead of waiting for admission. */
  readonly saved?: OnlineRoomSave;
  readonly onChange?: () => void;
  readonly onError?: (message: string) => void;
  readonly randomSeed?: () => number;
}

function isWire(value: unknown): value is WireMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as { kind?: unknown; v?: unknown };
  return (
    message.v === 1 &&
    (message.kind === 'hello' ||
      message.kind === 'admit' ||
      message.kind === 'records' ||
      message.kind === 'deny' ||
      message.kind === 'rematch')
  );
}

/**
 * Room/lobby orchestration on top of a byte-free transport. It owns admission,
 * descriptor signing, record fan-out and connection presence. Game rules stay
 * entirely inside OnlineMatch.
 */
export class OnlineRoom {
  readonly code: string;
  readonly role: RoomRole;
  readonly identity: PlayerIdentity;
  private readonly transport: RoomTransport;
  private readonly onChange: () => void;
  private readonly onError: (message: string) => void;
  private readonly randomSeed: () => number;

  private descriptorValue: MatchDescriptor | null = null;
  private envelopeValue: DescriptorEnvelope | null = null;
  private matchValue: OnlineMatch | null = null;
  private expectedHostKey: string | null = null;
  private pendingGuestKey: string | null = null;
  private connectedPeers = new Set<string>();
  private started = false;
  private left = false;
  private errorMessage: string | null = null;
  private inboundQueue: Promise<void> = Promise.resolve();
  private unsubscribers: Array<() => void> = [];

  private constructor(options: OnlineRoomOptions) {
    this.code = options.code;
    this.role = options.role;
    this.identity = options.identity;
    this.transport = options.transport;
    this.onChange = options.onChange ?? (() => {});
    this.onError = options.onError ?? (() => {});
    this.randomSeed =
      options.randomSeed ??
      (() => {
        const value = new Uint32Array(1);
        crypto.getRandomValues(value);
        return value[0]!;
      });
    this.descriptorValue = options.saved?.descriptor ?? null;
    this.envelopeValue = options.saved?.envelope ?? null;
    if (this.role === 'guest') {
      this.expectedHostKey = this.descriptorValue?.seats[0].publicKey ?? null;
    }
  }

  static async create(options: OnlineRoomOptions): Promise<OnlineRoom> {
    const room = new OnlineRoom(options);
    if (options.saved) {
      room.descriptorValue = options.saved.descriptor;
      room.envelopeValue = options.saved.envelope;
      await room.createMatch(options.saved.match);
    }
    return room;
  }

  get descriptor(): MatchDescriptor | null {
    return this.descriptorValue;
  }

  get match(): OnlineMatch | null {
    return this.matchValue;
  }

  get connected(): boolean {
    return this.connectedPeers.size > 0;
  }

  get pendingGuest(): string | null {
    return this.pendingGuestKey;
  }

  get error(): string | null {
    return this.errorMessage;
  }

  get seat(): PlayerId | null {
    if (!this.descriptorValue) return null;
    return this.descriptorValue.seats[1].publicKey === this.identity.publicKey ? 1 : 0;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.unsubscribers.push(
      this.transport.onPeerJoin((peerId) => {
        this.connectedPeers.add(peerId);
        this.errorMessage = null;
        void this.sendHello();
        this.notify();
      }),
      this.transport.onPeerLeave((peerId) => {
        this.connectedPeers.delete(peerId);
        this.notify();
      }),
      this.transport.onMessage((message) => {
        this.inboundQueue = this.inboundQueue
          .then(() => this.handleMessage(message))
          .catch((error: unknown) => {
            this.fail(error instanceof Error ? error.message : String(error));
          });
      }),
      this.transport.onError((message) => this.fail(message)),
    );
    try {
      await this.transport.join();
    } catch (error) {
      this.fail(
        error instanceof Error
          ? `Could not reach a public signaling network: ${error.message}`
          : 'Could not reach a public signaling network.',
      );
    }
  }

  /** Host admits the waiting guest and creates the signed match descriptor. */
  async admitGuest(): Promise<void> {
    if (this.role !== 'host' || !this.pendingGuestKey) return;
    if (this.descriptorValue) return;
    const guestKey = this.pendingGuestKey;
    const descriptor: MatchDescriptor = {
      protocol: 1,
      rules: 1,
      matchId: await randomToken(12),
      seed: this.randomSeed(),
      seats: [{ publicKey: this.identity.publicKey }, { publicKey: guestKey }],
    };
    const envelope = await signDescriptor(descriptor, 0, this.identity.privateKey);
    this.pendingGuestKey = null;
    this.descriptorValue = descriptor;
    this.envelopeValue = envelope;
    this.errorMessage = null;
    await this.createMatch();
    await this.send({ kind: 'admit', v: 1, envelope });
    await this.sendRecords();
    this.notify();
  }

  rejectGuest(): void {
    if (this.pendingGuestKey) {
      this.pendingGuestKey = null;
      void this.send({ kind: 'deny', v: 1, reason: 'The host declined this request.' });
      this.notify();
    }
  }

  get canStartRematch(): boolean {
    const match = this.matchValue;
    if (!match || !this.descriptorValue) return false;
    return match.phase === 'finished' || match.resignedBy !== null;
  }

  /** Host offers a fresh match with the same seats, keys and fresh randomness. */
  async startRematch(): Promise<void> {
    if (this.role !== 'host' || !this.canStartRematch) return;
    const previous = this.descriptorValue!;
    const descriptor: MatchDescriptor = {
      protocol: 1,
      rules: 1,
      matchId: await randomToken(12),
      seed: this.randomSeed(),
      seats: previous.seats,
    };
    const by = this.seat ?? 0;
    const envelope = await signDescriptor(descriptor, by, this.identity.privateKey);
    this.descriptorValue = descriptor;
    this.envelopeValue = envelope;
    this.errorMessage = null;
    await this.createMatch();
    await this.send({ kind: 'rematch', v: 1, envelope });
    this.notify();
  }

  save(): OnlineRoomSave | null {
    if (!this.descriptorValue || !this.envelopeValue || !this.matchValue) return null;
    return {
      code: this.code,
      role: this.role,
      identity: this.identity,
      descriptor: this.descriptorValue,
      envelope: this.envelopeValue,
      match: this.matchValue.save(),
    };
  }

  async leave(): Promise<void> {
    this.left = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    try {
      await this.transport.leave();
    } catch {
      // Leaving a room is best-effort; local cleanup has already happened.
    }
    this.connectedPeers.clear();
    this.notify();
  }

  private async createMatch(save?: OnlineMatchSave): Promise<void> {
    if (!this.descriptorValue) return;
    const seat = this.seat;
    if (seat === null) return;
    const descriptor = this.descriptorValue;
    const previous = this.matchValue;
    const match = await OnlineMatch.create({
      descriptor,
      seat,
      identity: this.identity,
      onOutbound: (record) => {
        void this.send({ kind: 'records', v: 1, records: [record] });
      },
      onChange: () => this.notify(),
    });
    this.matchValue = match;
    if (save) await match.restore(save);
    void previous;
    this.notify();
  }

  private notify(): void {
    this.onChange();
  }

  private fail(message: string): void {
    if (this.errorMessage) return;
    this.errorMessage = message;
    if (!this.left) this.onError(message);
    this.notify();
  }

  private async sendHello(): Promise<void> {
    await this.send({ kind: 'hello', v: 1, publicKey: this.identity.publicKey, role: this.role });
  }

  private async send(message: WireMessage): Promise<void> {
    if (this.left) return;
    try {
      await this.transport.send(message);
    } catch {
      // Records are durable in the log and will be re-sent by sync on reconnect.
    }
  }

  private async sendRecords(): Promise<void> {
    const records = this.matchValue?.records ?? [];
    if (records.length === 0) return;
    await this.send({ kind: 'records', v: 1, records });
  }

  private async handleMessage(raw: unknown): Promise<void> {
    if (!isWire(raw)) return;
    const message = raw;

    if (message.kind === 'hello') {
      await this.handleHello(message);
      return;
    }
    if (message.kind === 'deny') {
      this.fail(typeof message.reason === 'string' ? message.reason : 'The other player declined the connection.');
      return;
    }
    if (message.kind === 'admit') {
      await this.handleAdmit(message.envelope);
      return;
    }
    if (message.kind === 'rematch') {
      await this.handleRematch(message.envelope);
      return;
    }
    if (message.kind === 'records') {
      if (!this.matchValue || !Array.isArray(message.records)) return;
      await this.matchValue.receiveMany(message.records);
      this.notify();
    }
  }

  private async handleHello(message: WireHello): Promise<void> {
    if (message.publicKey === this.identity.publicKey) return;

    if (this.role === 'guest') {
      if (message.role !== 'host') return;
      if (this.expectedHostKey && this.expectedHostKey !== message.publicKey) {
        await this.send({ kind: 'deny', v: 1, reason: 'A different host key answered this room.' });
        return;
      }
      this.expectedHostKey = message.publicKey;
      if (this.descriptorValue) {
        // Resume: only announce our log once the host has introduced itself.
        await this.sendRecords();
      }
      return;
    }

    // Host side.
    if (this.descriptorValue) {
      const guestKey = this.descriptorValue.seats[1].publicKey;
      if (message.publicKey !== guestKey) {
        await this.send({ kind: 'deny', v: 1, reason: 'This room already has two players.' });
        return;
      }
      if (this.envelopeValue) await this.send({ kind: 'admit', v: 1, envelope: this.envelopeValue });
      await this.sendRecords();
      this.notify();
      return;
    }

    this.pendingGuestKey = message.publicKey;
    this.notify();
  }

  private async handleRematch(envelope: DescriptorEnvelope): Promise<void> {
    if (!envelope || typeof envelope !== 'object' || !envelope.descriptor) return;
    const current = this.descriptorValue;
    if (!current || !this.canStartRematch) return;
    const problem = descriptorProblem(envelope.descriptor);
    if (problem) {
      this.fail(problem);
      return;
    }
    const next = envelope.descriptor;
    if (
      next.seats[0].publicKey !== current.seats[0].publicKey ||
      next.seats[1].publicKey !== current.seats[1].publicKey
    ) {
      this.fail('A rematch must keep the same two player keys.');
      return;
    }
    if (next.matchId === current.matchId) return;
    let key0: CryptoKey;
    let key1: CryptoKey;
    try {
      [key0, key1] = await Promise.all([
        importPublicKey(next.seats[0].publicKey),
        importPublicKey(next.seats[1].publicKey),
      ]);
    } catch {
      this.fail('The rematch descriptor contains an invalid player key.');
      return;
    }
    const invalid = await verifyDescriptor(envelope, [key0, key1]);
    if (invalid) {
      this.fail(invalid);
      return;
    }
    this.descriptorValue = next;
    this.envelopeValue = envelope;
    this.errorMessage = null;
    await this.createMatch();
    this.notify();
  }

  private async handleAdmit(envelope: DescriptorEnvelope): Promise<void> {
    if (this.role !== 'guest') return;
    if (!envelope || typeof envelope !== 'object' || !envelope.descriptor) return;
    const problem = descriptorProblem(envelope.descriptor);
    if (problem) {
      this.fail(problem);
      return;
    }
    if (envelope.descriptor.seats[1].publicKey !== this.identity.publicKey) {
      this.fail('The host admitted a different player key.');
      return;
    }
    if (
      this.expectedHostKey &&
      envelope.descriptor.seats[0].publicKey !== this.expectedHostKey
    ) {
      this.fail('The admission came from a different host key than the one that greeted this room.');
      return;
    }
    this.expectedHostKey = envelope.descriptor.seats[0].publicKey;
    let key0: CryptoKey;
    let key1: CryptoKey;
    try {
      [key0, key1] = await Promise.all([
        crypto.subtle.importKey(
          'jwk',
          JSON.parse(envelope.descriptor.seats[0].publicKey) as JsonWebKey,
          'Ed25519',
          true,
          ['verify'],
        ),
        crypto.subtle.importKey('jwk', this.identity.publicJwk, 'Ed25519', true, ['verify']),
      ]);
    } catch {
      this.fail('The host sent an invalid signing key.');
      return;
    }
    const invalid = await verifyDescriptor(envelope, [key0, key1]);
    if (invalid) {
      this.fail(invalid);
      return;
    }
    if (this.descriptorValue) {
      if (this.descriptorValue.matchId !== envelope.descriptor.matchId) {
        this.fail('The host sent a conflicting match descriptor.');
      }
      return;
    }
    this.descriptorValue = envelope.descriptor;
    this.envelopeValue = envelope;
    this.errorMessage = null;
    await this.createMatch();
    await this.sendRecords();
    this.notify();
  }
}
