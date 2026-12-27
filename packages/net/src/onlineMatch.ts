import {
  createGame,
  currentPrompt,
  decide,
  lockPlan,
  run,
  setOrders,
  validateMusterRoster,
  musterRosterToSetup,
  withEventObserver,
  type Decision,
  type GameEvent,
  type GameState,
  type MusterRosterData,
  type OrderPlan,
  type PlayerId,
  type Prompt,
} from '@arena/engine';
import {
  NET_PROTOCOL_VERSION,
  commitmentHash,
  newSalt,
  recordShapeProblem,
  signRecord,
  stateDigest,
  verifyRecordSignature,
  type DecisionBody,
  type GameRecordBody,
  type MatchDescriptor,
  type SignedRecord,
} from './protocol';
import { importPublicKey, type PlayerIdentity } from './crypto';

export type OnlinePhase = 'muster' | 'planning' | 'execution' | 'finished' | 'blocked';

export interface MatchFrame {
  readonly event: GameEvent;
  readonly eventIndex: number;
  readonly state: GameState;
}

export interface OnlineMatchSecrets {
  readonly muster?: { readonly roster: MusterRosterData; readonly salt: string };
  readonly plan?: { readonly round: number; readonly plan: OrderPlan; readonly salt: string };
}

export interface OnlineMatchSave {
  readonly records: readonly SignedRecord[];
  readonly secrets: OnlineMatchSecrets;
}

export interface OnlineMatchOptions {
  readonly descriptor: MatchDescriptor;
  readonly seat: PlayerId;
  readonly identity: PlayerIdentity;
  readonly onOutbound?: (record: SignedRecord) => void;
  readonly onChange?: () => void;
}

interface PendingMusterReveal {
  readonly roster: MusterRosterData;
  readonly salt: string;
}

interface PendingPlanReveal {
  readonly plan: OrderPlan;
  readonly salt: string;
}

interface StashedDecision {
  readonly body: DecisionBody;
  readonly signature: string;
  readonly applied: boolean;
}

function presentationSnapshot(state: GameState): GameState {
  const clone = structuredClone(state);
  clone.events = [];
  clone.stack = [];
  clone.pending = null;
  return clone;
}

function emptySeatRecord<T>(): [T | undefined, T | undefined] {
  return [undefined, undefined];
}

/**
 * One browser's view of an online match. Both peers construct this same class
 * from the same descriptor and exchange signed records. It contains no
 * transport, DOM or timer code.
 */
export class OnlineMatch {
  readonly descriptor: MatchDescriptor;
  readonly seat: PlayerId;
  readonly opponent: PlayerId;
  private readonly identity: PlayerIdentity;
  private readonly onOutbound: ((record: SignedRecord) => void) | undefined;
  private readonly onChange: (() => void) | undefined;
  private readonly publicKeys: [CryptoKey, CryptoKey];

  private readonly byAuthor: [SignedRecord[], SignedRecord[]] = [[], []];
  private readonly future: [Map<number, SignedRecord>, Map<number, SignedRecord>] = [new Map(), new Map()];
  private readonly commits: {
    muster: [string | undefined, string | undefined];
    plans: Map<number, [string | undefined, string | undefined]>;
  } = { muster: emptySeatRecord(), plans: new Map() };
  private readonly musterReveals: [PendingMusterReveal | undefined, PendingMusterReveal | undefined] =
    emptySeatRecord();
  private readonly planReveals = new Map<number, [PendingPlanReveal | undefined, PendingPlanReveal | undefined]>();
  private readonly decisions = new Map<number, StashedDecision>();

  private stateValue: GameState | null = null;
  private decisionIndex = 0;
  private frames: MatchFrame[] = [];
  private outbox: SignedRecord[] = [];
  private blockedReason: string | null = null;
  private resignBy: PlayerId | null = null;
  private musterSecret: PendingMusterReveal | undefined;
  private planSecret: { readonly round: number; readonly value: PendingPlanReveal } | undefined;

  private queue: Promise<unknown> = Promise.resolve();

  private constructor(options: OnlineMatchOptions, publicKeys: [CryptoKey, CryptoKey]) {
    this.descriptor = options.descriptor;
    this.seat = options.seat;
    this.opponent = options.seat === 0 ? 1 : 0;
    this.identity = options.identity;
    this.onOutbound = options.onOutbound;
    this.onChange = options.onChange;
    this.publicKeys = publicKeys;
  }

  static async create(options: OnlineMatchOptions): Promise<OnlineMatch> {
    const [key0, key1] = await Promise.all(
      options.descriptor.seats.map((seat) => importPublicKey(seat.publicKey)),
    );
    return new OnlineMatch(options, [key0!, key1!]);
  }

  /** Rebuild from locally persisted records and unrevealed choices. */
  async restore(save: OnlineMatchSave): Promise<void> {
    await this.run(async () => {
      this.musterSecret = save.secrets.muster;
      if (save.secrets.plan) this.planSecret = { round: save.secrets.plan.round, value: save.secrets.plan };
      for (const record of save.records) {
        await this.ingest(record);
      }
      this.frames = [];
      await this.advance();
      this.flushOutbox();
      this.onChange?.();
    });
  }

  get phase(): OnlinePhase {
    if (this.blockedReason) return 'blocked';
    if (this.resignBy !== null) return 'finished';
    if (!this.stateValue) return 'muster';
    if (this.stateValue.phase === 'finished') return 'finished';
    return this.stateValue.phase;
  }

  get blocked(): string | null {
    return this.blockedReason;
  }

  get resignedBy(): PlayerId | null {
    return this.resignBy;
  }

  get state(): GameState | null {
    return this.stateValue;
  }

  get pending(): Prompt | null {
    return this.stateValue ? currentPrompt(this.stateValue) : null;
  }

  get round(): number {
    return this.stateValue?.round ?? 1;
  }

  get records(): readonly SignedRecord[] {
    return [...this.byAuthor[0], ...this.byAuthor[1]];
  }

  get result(): PlayerId | 'draw' | null {
    if (this.resignBy !== null) return this.resignBy === 0 ? 1 : 0;
    return this.stateValue?.winner ?? null;
  }

  commitMuster(roster: MusterRosterData): Promise<void> {
    return this.run(async () => {
      this.assertOpen();
      if (this.stateValue) throw new Error('Muster is already complete');
      if (this.commits.muster[this.seat]) throw new Error('Your roster is already committed');
      const errors = validateMusterRoster(roster, this.seat);
      if (errors.length > 0) throw new Error(errors[0]);
      const salt = await newSalt();
      const commit = await commitmentHash(this.descriptor, this.seat, 'muster', 0, roster, salt);
      this.musterSecret = { roster, salt };
      await this.appendLocal({
        type: 'musterCommit',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        commit,
      });
      await this.advance();
      this.finishOperation();
    });
  }

  commitPlan(plan: OrderPlan): Promise<void> {
    return this.run(async () => {
      this.assertOpen();
      const state = this.requireState();
      if (state.phase !== 'planning') throw new Error('Orders can only be committed during planning');
      const round = state.round;
      if (this.planCommitFor(round)[this.seat]) throw new Error('Your orders are already committed');
      const trial = structuredClone(state);
      setOrders(trial, this.seat, plan);
      const salt = await newSalt();
      const commit = await commitmentHash(this.descriptor, this.seat, 'planning', round, plan, salt);
      this.planSecret = { round, value: { plan, salt } };
      await this.appendLocal({
        type: 'planCommit',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        round,
        commit,
      });
      await this.advance();
      this.finishOperation();
    });
  }

  decide(decision: Decision): Promise<void> {
    return this.run(async () => {
      this.assertOpen();
      const state = this.requireState();
      const prompt = currentPrompt(state);
      if (!prompt || prompt.chooser !== this.seat) {
        throw new Error('There is no prompt waiting for you');
      }
      if (prompt.kind !== decision.kind) throw new Error('Decision does not answer the current prompt');
      const before = await stateDigest(state);
      const index = this.decisionIndex;
      await this.appendLocal({
        type: 'decision',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        round: state.round,
        index,
        before,
        decision,
      });
      await this.advance();
      this.finishOperation();
    });
  }

  resign(): Promise<void> {
    return this.run(async () => {
      if (this.resignBy !== null) return;
      this.assertOpen();
      await this.appendLocal({
        type: 'resign',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        round: this.round,
      });
      await this.advance();
      this.finishOperation();
    });
  }

  /** Accept one signed record from the opponent or from log synchronization. */
  receive(record: SignedRecord): Promise<void> {
    return this.run(async () => {
      if (this.blockedReason) return;
      const added = await this.ingest(record);
      if (!added) return;
      await this.advance();
      this.finishOperation();
    });
  }

  /** Accept a batch, preserving each author's sequence without requiring cross-author order. */
  receiveMany(records: readonly SignedRecord[]): Promise<void> {
    return this.run(async () => {
      if (this.blockedReason) return;
      let added = false;
      for (const record of records) {
        if (await this.ingest(record)) added = true;
      }
      if (!added) return;
      await this.advance();
      this.finishOperation();
    });
  }

  consumeFrames(): MatchFrame[] {
    const taken = this.frames;
    this.frames = [];
    return taken;
  }

  hasMusterCommitted(): boolean {
    return Boolean(this.commits.muster[this.seat]);
  }

  hasMusterRevealed(): boolean {
    return Boolean(this.musterReveals[this.seat]);
  }

  hasPlanCommitted(round = this.round): boolean {
    return Boolean(this.planCommitFor(round)[this.seat]);
  }

  hasOpponentPlanCommitted(round = this.round): boolean {
    return Boolean(this.planCommitFor(round)[this.opponent]);
  }

  hasOpponentMusterCommitted(): boolean {
    return Boolean(this.commits.muster[this.opponent]);
  }

  save(): OnlineMatchSave {
    const secrets: {
      muster?: { roster: MusterRosterData; salt: string };
      plan?: { round: number; plan: OrderPlan; salt: string };
    } = {};
    if (this.musterSecret && !this.musterReveals[this.seat]) {
      secrets.muster = { roster: this.musterSecret.roster, salt: this.musterSecret.salt };
    }
    if (this.planSecret && !this.planReveals.get(this.planSecret.round)?.[this.seat]) {
      secrets.plan = {
        round: this.planSecret.round,
        plan: this.planSecret.value.plan,
        salt: this.planSecret.value.salt,
      };
    }
    return { records: this.records, secrets };
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private assertOpen(): void {
    if (this.blockedReason) throw new Error(this.blockedReason);
    if (this.resignBy !== null || this.stateValue?.phase === 'finished') {
      throw new Error('The match is already finished');
    }
  }

  private requireState(): GameState {
    if (!this.stateValue) throw new Error('The battle has not started yet');
    return this.stateValue;
  }

  private nextLocalSeq(): number {
    return this.byAuthor[this.seat].length;
  }

  private planCommitFor(round: number): [string | undefined, string | undefined] {
    return this.commits.plans.get(round) ?? emptySeatRecord();
  }

  private planRevealFor(round: number): [PendingPlanReveal | undefined, PendingPlanReveal | undefined] {
    let entry = this.planReveals.get(round);
    if (!entry) {
      entry = emptySeatRecord();
      this.planReveals.set(round, entry);
    }
    return entry;
  }

  private block(reason: string): void {
    if (!this.blockedReason) this.blockedReason = reason;
  }

  private async appendLocal(body: GameRecordBody): Promise<SignedRecord> {
    const record = await signRecord(this.identity.privateKey, body);
    this.addContiguous(record);
    this.outbox.push(record);
    return record;
  }

  private flushOutbox(): void {
    const sending = this.outbox;
    this.outbox = [];
    for (const record of sending) this.onOutbound?.(record);
  }

  private finishOperation(): void {
    this.flushOutbox();
    this.onChange?.();
  }

  private async ingest(record: SignedRecord): Promise<boolean> {
    const shape = recordShapeProblem(record);
    if (shape) {
      this.block(shape);
      return false;
    }
    if (record.body.matchId !== this.descriptor.matchId) {
      this.block('A record belongs to a different match.');
      return false;
    }
    const author = record.body.author;
    const seq = record.body.seq;
    const existing = this.byAuthor[author][seq];
    if (existing) {
      if (existing.signature !== record.signature) {
        this.block(`Player ${author + 1} signed two different records at position ${seq}.`);
      }
      return false;
    }
    if (seq > this.byAuthor[author].length) {
      const buffered = this.future[author].get(seq);
      if (buffered && buffered.signature !== record.signature) {
        this.block(`Player ${author + 1} signed two different records at position ${seq}.`);
        return false;
      }
      if (!(await verifyRecordSignature(record, this.publicKeys[author]))) {
        this.block(`Player ${author + 1} sent a record with an invalid signature.`);
        return false;
      }
      this.future[author].set(seq, record);
      return false;
    }
    if (!(await verifyRecordSignature(record, this.publicKeys[author]))) {
      this.block(`Player ${author + 1} sent a record with an invalid signature.`);
      return false;
    }
    this.addContiguous(record);
    while (this.future[author].has(this.byAuthor[author].length)) {
      const nextSeq = this.byAuthor[author].length;
      const next = this.future[author].get(nextSeq)!;
      this.future[author].delete(nextSeq);
      this.addContiguous(next);
    }
    return true;
  }

  private addContiguous(record: SignedRecord): void {
    const body = record.body;
    const author = body.author;
    if (body.seq !== this.byAuthor[author].length) {
      this.block(`Player ${author + 1} sent records out of sequence.`);
      return;
    }
    this.byAuthor[author].push(record);

    switch (body.type) {
      case 'musterCommit':
        if (this.commits.muster[author] && this.commits.muster[author] !== body.commit) {
          this.block(`Player ${author + 1} sent two different roster commitments.`);
          return;
        }
        this.commits.muster[author] = body.commit;
        return;
      case 'musterReveal':
        if (this.musterReveals[author]) {
          this.block(`Player ${author + 1} revealed a roster twice.`);
          return;
        }
        this.musterReveals[author] = { roster: body.roster, salt: body.salt };
        if (author === this.seat) this.musterSecret = undefined;
        return;
      case 'planCommit': {
        const commits = this.planCommitFor(body.round);
        if (commits[author] && commits[author] !== body.commit) {
          this.block(`Player ${author + 1} sent two different orders commitments for round ${body.round}.`);
          return;
        }
        commits[author] = body.commit;
        this.commits.plans.set(body.round, commits);
        return;
      }
      case 'planReveal': {
        const reveals = this.planRevealFor(body.round);
        if (reveals[author]) {
          this.block(`Player ${author + 1} revealed orders twice for round ${body.round}.`);
          return;
        }
        reveals[author] = { plan: body.plan, salt: body.salt };
        if (author === this.seat && this.planSecret?.round === body.round) this.planSecret = undefined;
        return;
      }
      case 'decision': {
        if (this.decisions.has(body.index) && this.decisions.get(body.index)!.signature !== record.signature) {
          this.block(`Two different decisions were recorded at index ${body.index}.`);
          return;
        }
        this.decisions.set(body.index, { body, signature: record.signature, applied: false });
        return;
      }
      case 'resign':
        this.resignBy = author;
        return;
    }
  }

  private async advance(): Promise<void> {
    if (this.blockedReason) return;
    for (let pass = 0; pass < 32; pass += 1) {
      const before = this.snapshotProgress();
      await this.ensureLocalReveals();
      if (!this.stateValue) await this.tryStartBattle();
      if (this.stateValue) await this.advanceEngine();
      if (this.snapshotProgress() === before) break;
    }
  }

  private snapshotProgress(): string {
    const state = this.stateValue;
    return [
      state?.round ?? 0,
      state?.cursor ?? 0,
      state?.phase ?? 'none',
      this.byAuthor[0].length,
      this.byAuthor[1].length,
      this.decisionIndex,
      this.blockedReason ?? '',
      this.resignBy ?? '',
    ].join(':');
  }

  private async ensureLocalReveals(): Promise<void> {
    const bothMusterCommits = Boolean(this.commits.muster[0] && this.commits.muster[1]);
    if (
      !this.stateValue &&
      bothMusterCommits &&
      this.musterSecret &&
      !this.musterReveals[this.seat] &&
      (this.seat === 0 || Boolean(this.musterReveals[0]))
    ) {
      const secret = this.musterSecret;
      await this.appendLocal({
        type: 'musterReveal',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        roster: secret.roster,
        salt: secret.salt,
      });
    }

    const state = this.stateValue;
    if (!state || state.phase !== 'planning') return;
    const round = state.round;
    const commits = this.planCommitFor(round);
    const reveals = this.planRevealFor(round);
    const bothCommits = Boolean(commits[0] && commits[1]);
    if (
      bothCommits &&
      this.planSecret?.round === round &&
      !reveals[this.seat] &&
      (this.seat === 0 || Boolean(reveals[0]))
    ) {
      const secret = this.planSecret.value;
      await this.appendLocal({
        type: 'planReveal',
        protocol: NET_PROTOCOL_VERSION,
        matchId: this.descriptor.matchId,
        author: this.seat,
        seq: this.nextLocalSeq(),
        round,
        plan: secret.plan,
        salt: secret.salt,
      });
    }
  }

  private async tryStartBattle(): Promise<void> {
    if (this.stateValue) return;
    if (!this.musterReveals[0] || !this.musterReveals[1]) return;
    if (!this.commits.muster[0] || !this.commits.muster[1]) {
      this.block('A roster was revealed before both players committed.');
      return;
    }
    for (const player of [0, 1] as const) {
      const reveal = this.musterReveals[player]!;
      const commit = await commitmentHash(
        this.descriptor,
        player,
        'muster',
        0,
        reveal.roster,
        reveal.salt,
      );
      if (commit !== this.commits.muster[player]) {
        this.block(`Player ${player + 1}'s roster does not match their commitment.`);
        return;
      }
      const errors = validateMusterRoster(reveal.roster, player);
      if (errors.length > 0) {
        this.block(`Player ${player + 1}'s roster is illegal: ${errors[0]}`);
        return;
      }
    }
    const setups = [
      musterRosterToSetup(this.musterReveals[0].roster, 0),
      musterRosterToSetup(this.musterReveals[1].roster, 1),
    ] as const;
    this.stateValue = createGame(setups, this.descriptor.seed);
  }

  private async advanceEngine(): Promise<void> {
    let state = this.stateValue;
    if (!state) return;

    if (state.phase === 'planning') {
      const round = state.round;
      const commits = this.planCommitFor(round);
      const reveals = this.planRevealFor(round);
      if (!reveals[0] || !reveals[1]) return;
      if (!commits[0] || !commits[1]) {
        this.block('Orders were revealed before both players committed.');
        return;
      }
      const plans: [OrderPlan, OrderPlan] = [reveals[0].plan, reveals[1].plan];
      for (const player of [0, 1] as const) {
        const reveal = reveals[player]!;
        const commit = await commitmentHash(
          this.descriptor,
          player,
          'planning',
          round,
          reveal.plan,
          reveal.salt,
        );
        if (commit !== commits[player]) {
          this.block(`Player ${player + 1}'s orders do not match their round ${round} commitment.`);
          return;
        }
        try {
          setOrders(structuredClone(state), player, plans[player]);
        } catch (error) {
          this.block(`Player ${player + 1}'s orders are illegal: ${describeError(error)}`);
          return;
        }
      }

      this.captureFrames(() => {
        setOrders(state!, 0, plans[0]);
        setOrders(state!, 1, plans[1]);
        lockPlan(state!, 0);
        lockPlan(state!, 1);
      });
      return;
    }

    if (state.phase === 'execution' || state.phase === 'finished') {
      let guard = 0;
      while (state!.pending && this.decisions.has(this.decisionIndex)) {
        guard += 1;
        if (guard > 100000) {
          this.block('Too many stored decisions.');
          return;
        }
        const stashed = this.decisions.get(this.decisionIndex)!;
        if (stashed.applied) {
          this.block(`Decision ${this.decisionIndex} was applied twice.`);
          return;
        }
        const body = stashed.body;
        if (body.author !== state!.pending.chooser) {
          this.block(`Player ${body.author + 1} answered a prompt belonging to Player ${state!.pending.chooser + 1}.`);
          return;
        }
        if (body.round !== state!.round) {
          this.block(`Decision ${body.index} names the wrong round.`);
          return;
        }
        const before = await stateDigest(state!);
        if (before !== body.before) {
          this.block(`Decision ${body.index} does not match the local game state.`);
          return;
        }
        this.decisions.set(this.decisionIndex, { body, signature: stashed.signature, applied: true });
        this.captureFrames(() => {
          decide(state!, body.decision);
          run(state!);
        });
        this.decisionIndex += 1;
      }
      state = this.stateValue;
    }
  }

  private captureFrames(operation: () => void): void {
    withEventObserver((event, live) => {
      this.frames.push({
        event,
        eventIndex: live.events.length - 1,
        state: presentationSnapshot(live),
      });
    }, operation);
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
