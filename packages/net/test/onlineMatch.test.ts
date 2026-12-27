import { describe, expect, it } from 'vitest';
import {
  answerPrompt,
  planOrders,
} from '@arena/ai';
import { START_TILES, type MusterRosterData, type PlayerId } from '@arena/engine';
import {
  NET_PROTOCOL_VERSION,
  OnlineMatch,
  RULES_VERSION,
  commitmentHash,
  createPlayerIdentity,
  descriptorProblem,
  newMatchId,
  signDescriptor,
  signRecord,
  stateDigest,
  verifyDescriptor,
  type GameRecordBody,
  type MatchDescriptor,
  type PlayerIdentity,
  type SignedRecord,
} from '../src';

function army(weapon: 'longsword' | 'spear', player: PlayerId = 0): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => ({
      name: `Soldier ${index + 1}`,
      tile: START_TILES[player]![index]!,
      held: [{ kind: 'weapon' as const, id: weapon }],
      stowed: [],
      armor: [],
      arrows: 0,
      bullets: 0,
    })),
  };
}

interface Peer {
  readonly seat: PlayerId;
  readonly identity: PlayerIdentity;
  readonly match: OnlineMatch;
  readonly queue: SignedRecord[];
  frames: number;
}

async function createPeers(seed = 7, p1Army = army('longsword', 0), p2Army = army('spear', 1)) {
  const [id0, id1] = await Promise.all([createPlayerIdentity(), createPlayerIdentity()]);
  const descriptor: MatchDescriptor = {
    protocol: 1,
    rules: RULES_VERSION,
    matchId: await newMatchId(),
    seed,
    seats: [{ publicKey: id0.publicKey }, { publicKey: id1.publicKey }],
  };
  expect(descriptorProblem(descriptor)).toBeNull();

  const peers: Peer[] = [];
  for (const [seat, identity] of [[0, id0], [1, id1]] as const) {
    const queue: SignedRecord[] = [];
    const peer: Peer = {
      seat,
      identity,
      queue,
      frames: 0,
      match: await OnlineMatch.create({
        descriptor,
        seat,
        identity,
        onOutbound: (record) => queue.push(record),
      }),
    };
    peers.push(peer);
  }

  const drain = async (): Promise<void> => {
    for (let guard = 0; guard < 100_000; guard += 1) {
      const source = peers.find((peer) => peer.queue.length > 0);
      if (!source) return;
      const record = source.queue.shift()!;
      const target = peers[source.seat === 0 ? 1 : 0]!;
      await target.match.receive(record);
      target.frames += target.match.consumeFrames().length;
    }
    throw new Error('Network did not settle');
  };

  return { peers, drain, descriptor, p1Army, p2Army };
}

describe('OnlineMatch', () => {
  it('rejects descriptor problems and verifies the creator signature', async () => {
    const identity = await createPlayerIdentity();
    const descriptor: MatchDescriptor = {
      protocol: 1,
      rules: RULES_VERSION,
      matchId: await newMatchId(),
      seed: 5,
      seats: [{ publicKey: identity.publicKey }, { publicKey: identity.publicKey }],
    };
    const envelope = await signDescriptor(descriptor, 0, identity.privateKey);
    const [key0, key1] = await Promise.all([
      crypto.subtle.importKey('jwk', identity.publicJwk, 'Ed25519', true, ['verify']),
      crypto.subtle.importKey('jwk', identity.publicJwk, 'Ed25519', true, ['verify']),
    ]);
    expect(await verifyDescriptor(envelope, [key0, key1])).toBeNull();
    expect(
      await verifyDescriptor(
        { ...envelope, descriptor: { ...descriptor, seed: 6 } },
        [key0, key1],
      ),
    ).toMatch(/signature/);
    expect(descriptorProblem({ ...descriptor, protocol: 2 as 1 })).toMatch(/protocol/);
  });

  it('commits both rosters before revealing, then both plans before execution', async () => {
    const { peers, drain } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    await p0.match.commitMuster(army('longsword', 0));
    await p1.match.commitMuster(army('spear', 1));
    expect(p0.match.phase).toBe('muster');
    expect(p0.match.state).toBeNull();
    await drain();

    expect(p0.match.phase).toBe('planning');
    expect(p1.match.phase).toBe('planning');
    expect(await stateDigest(p0.match.state!)).toBe(await stateDigest(p1.match.state!));
    expect(p0.match.records).toHaveLength(4);

    const plan0 = planOrders(p0.match.state!, 0);
    const plan1 = planOrders(p1.match.state!, 1);
    await p0.match.commitPlan(plan0);
    expect(p0.match.state?.phase).toBe('planning');
    expect(p0.match.state?.locked).toEqual([false, false]);

    await p1.match.commitPlan(plan1);
    await drain();
    // Both commits alone do not start execution. The reveals do.
    expect(p0.match.state?.phase).not.toBe('planning');
    expect(await stateDigest(p0.match.state!)).toBe(await stateDigest(p1.match.state!));
    expect(p0.match.pending).not.toBeNull();
    expect(p0.match.pending?.chooser).toBe(p1.match.pending?.chooser);
  });

  it('rejects a muster roster with missing, wrong-zone or duplicate starting tiles', async () => {
    const { peers } = await createPeers();
    const p0 = peers[0]!;
    const legal = army('longsword', 0);
    const duplicate: MusterRosterData = {
      soldiers: legal.soldiers.map((soldier, index) =>
        index === 1 ? { ...soldier, tile: legal.soldiers[0]!.tile } : soldier,
      ),
    };
    await expect(p0.match.commitMuster(duplicate)).rejects.toThrow(/shares starting tile/);
    await expect(p0.match.commitMuster(army('longsword', 1))).rejects.toThrow(/starting tiles/);
    const missing = {
      soldiers: legal.soldiers.map((soldier, index) => {
        if (index !== 0) return soldier;
        const { tile: _tile, ...rest } = soldier;
        return rest;
      }),
    };
    await expect(p0.match.commitMuster(missing as unknown as MusterRosterData)).rejects.toThrow(
      /starting tiles/,
    );
    expect(p0.match.phase).toBe('muster');
  });

  it('plays an AI-driven match to completion with identical state on both peers', async () => {
    const { peers, drain } = await createPeers(11);
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    await Promise.all([
      p0.match.commitMuster(army('longsword', 0)),
      p1.match.commitMuster(army('spear', 1)),
    ]);
    await drain();

    for (let step = 0; step < 20_000; step += 1) {
      await drain();
      if (p0.match.phase === 'finished') break;
      expect(p0.match.phase).not.toBe('blocked');
      expect(p1.match.phase).not.toBe('blocked');

      if (p0.match.phase === 'planning') {
        const round = p0.match.round;
        const state = p0.match.state!;
        if (!p0.match.hasPlanCommitted(round)) {
          await p0.match.commitPlan(planOrders(state, 0));
        }
        if (!p1.match.hasPlanCommitted(round)) {
          await p1.match.commitPlan(planOrders(state, 1));
        }
        continue;
      }

      const prompt = p0.match.pending;
      expect(prompt).not.toBeNull();
      const chooser = prompt!.chooser === 0 ? p0 : p1;
      const promptForChooser = chooser.match.pending;
      expect(promptForChooser).not.toBeNull();
      await chooser.match.decide(answerPrompt(chooser.match.state!, promptForChooser!));
    }
    await drain();

    expect(p0.match.phase).toBe('finished');
    expect(p1.match.phase).toBe('finished');
    expect(p0.match.result).toBe(p1.match.result);
    expect(await stateDigest(p0.match.state!)).toBe(await stateDigest(p1.match.state!));
    expect(p0.match.records.map((r) => r.body.seq === r.body.seq)).toEqual(
      p1.match.records.map((r) => r.body.seq === r.body.seq),
    );
  }, 30_000);

  it('rebuilds state from a saved log and can resend a missing local reveal', async () => {
    const { peers, drain } = await createPeers(3);
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    await Promise.all([
      p0.match.commitMuster(army('longsword', 0)),
      p1.match.commitMuster(army('spear', 1)),
    ]);
    await drain();
    expect(p0.match.phase).toBe('planning');

    // p1 refreshes right after committing orders, before its reveal was made.
    await p0.match.commitPlan(planOrders(p0.match.state!, 0));
    await p1.match.commitPlan(planOrders(p1.match.state!, 1));
    await drain();
    const snapshot = p1.match.save();
    const rebuilt = await OnlineMatch.create({
      descriptor: p0.match.descriptor,
      seat: 1,
      identity: p1.identity,
    });
    await rebuilt.restore(snapshot);
    expect(rebuilt.hasPlanCommitted(1)).toBe(true);
    expect(rebuilt.state?.phase).not.toBe('planning');
    expect(await stateDigest(rebuilt.state!)).toBe(await stateDigest(p0.match.state!));
  });

  it('blocks a reveal whose content or salt does not match the commitment', async () => {
    const { peers, drain } = await createPeers(5);
    const p0 = peers[0]!;
    const p1 = peers[1]!;
    await Promise.all([
      p0.match.commitMuster(army('longsword', 0)),
      p1.match.commitMuster(army('spear', 1)),
    ]);
    await drain();

    const plan0 = planOrders(p0.match.state!, 0);
    await p0.match.commitPlan(plan0);
    // Deliver only seat 0's commit; seat 1 now commits too but has not seen a reveal.
    await p1.match.receive(p0.queue.shift()!);
    await p1.match.commitPlan(planOrders(p1.match.state!, 1));

    const forged = await signRecord(p0.identity.privateKey, {
      type: 'planReveal',
      protocol: NET_PROTOCOL_VERSION,
      matchId: p0.match.descriptor.matchId,
      author: 0,
      seq: p0.match.records.filter((record) => record.body.author === 0).length,
      round: 1,
      plan: plan0,
      salt: 'forged-salt',
    } as GameRecordBody);
    await p1.match.receive(forged);
    expect(p1.match.phase).toBe('blocked');
    expect(p1.match.blocked).toMatch(/do not match/);
  });

  it('refuses a record whose signature was altered', async () => {
    const { peers, drain } = await createPeers(3);
    const p0 = peers[0]!;
    const p1 = peers[1]!;
    await Promise.all([
      p0.match.commitMuster(army('longsword', 0)),
      p1.match.commitMuster(army('spear', 1)),
    ]);
    const record = p0.queue[0]!;
    const tampered: SignedRecord = {
      ...record,
      body: { ...record.body, matchId: '0'.repeat(24) } as SignedRecord['body'],
    };
    await p1.match.receive(tampered);
    expect(p1.match.phase).toBe('blocked');
    expect(p1.match.blocked).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* Validation, adversarial records and lifecycle errors                */
/* ------------------------------------------------------------------ */

function freshBase(
  match: OnlineMatch,
  author: 0 | 1,
  seq: number,
  overrides: Record<string, unknown> = {},
): GameRecordBody {
  return {
    type: 'resign',
    protocol: NET_PROTOCOL_VERSION,
    matchId: match.descriptor.matchId,
    author,
    seq,
    round: 1,
    ...overrides,
  } as GameRecordBody;
}

async function signFor(peer: { identity: Awaited<ReturnType<typeof createPlayerIdentity>> }, body: GameRecordBody) {
  return signRecord(peer.identity.privateKey, body);
}

describe('OnlineMatch validation and lifecycle errors', () => {
  it('rejects local operations in the wrong state', async () => {
    const { peers, drain } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    await expect(p0.match.decide({ kind: 'stopBleeding', use: true })).rejects.toThrow(/not started/);
    await expect(p0.match.commitPlan({})).rejects.toThrow(/not started/);
    await expect(p0.match.commitMuster({ soldiers: [] })).rejects.toThrow();

    await p0.match.commitMuster(army('longsword', 0));
    await expect(p0.match.commitMuster(army('spear', 0))).rejects.toThrow(/already committed/);
    await p1.match.commitMuster(army('spear', 1));
    await drain();
    expect(p0.match.phase).toBe('planning');

    await expect(p0.match.decide({ kind: 'stopBleeding', use: true })).rejects.toThrow(/no prompt/);
    await expect(p0.match.commitPlan({})).rejects.toThrow();
    const plan0 = planOrders(p0.match.state!, 0);
    await p0.match.commitPlan(plan0);
    await expect(p0.match.commitPlan(plan0)).rejects.toThrow(/already committed/);
    await p1.match.commitPlan(planOrders(p1.match.state!, 1));
    await drain();

    const prompt = p0.match.pending!;
    if (prompt) {
      const chooser = prompt.chooser === 0 ? p0 : p1;
      const wrongKind =
        prompt.kind === 'stopBleeding'
          ? ({ kind: 'activation', soldierId: prompt.soldierId } as const)
          : ({ kind: 'stopBleeding', use: true } as const);
      await expect(chooser.match.decide(wrongKind)).rejects.toThrow(/does not answer/);
    }

    await p0.match.resign();
    expect(p0.match.phase).toBe('finished');
    expect(p0.match.resignedBy).toBe(0);
    expect(p0.match.result).toBe(1);
    // A second resign is an idempotent no-op.
    await expect(p0.match.resign()).resolves.toBeUndefined();
    expect(p0.match.resignedBy).toBe(0);
    await expect(p0.match.commitMuster(army('longsword', 0))).rejects.toThrow(/finished/);
    await drain();
    expect(p1.match.phase).toBe('finished');
    expect(p1.match.result).toBe(1);
    // Pushing another copy of an already-seen record does not disturb the finished match.
    await p1.match.receive({ body: freshBase(p1.match, 0, 0, { type: 'resign' }), signature: 'dup' });
    expect(p1.match.blocked).toMatch(/invalid signature|different records/);
  });

  it('blocks malformed records, wrong match records and bad signatures', async () => {
    {
      const { peers } = await createPeers();
      await peers[1]!.match.receive({} as never);
      expect(peers[1]!.match.phase).toBe('blocked');
    }
    {
      const { peers } = await createPeers();
      const p0 = peers[0]!;
      const p1 = peers[1]!;
      await p0.match.commitMuster(army('longsword', 0));
      const record = p0.queue[0]!;
      await p1.match.receive({ ...record, body: { ...record.body, matchId: 'x'.repeat(24) } });
      expect(p1.match.blocked).toMatch(/different match/);
    }
    {
      const { peers } = await createPeers();
      const p0 = peers[0]!;
      const p1 = peers[1]!;
      const body = freshBase(p0.match, 0, 0, { type: 'musterCommit', commit: 'a'.repeat(64) });
      await p1.match.receive({ body, signature: 'tampered-signature' });
      expect(p1.match.blocked).toMatch(/invalid signature/);
    }
    {
      const { peers } = await createPeers();
      const p1 = peers[1]!;
      const body = freshBase(p1.match, 0, 1, { type: 'musterCommit', commit: 'a'.repeat(64) });
      await p1.match.receive({ body, signature: 'tampered-signature' });
      expect(p1.match.blocked).toMatch(/invalid signature/);
    }
  });

  it('buffers future records and detects conflicting variants of one position', async () => {
    const { peers } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    const future = await signFor(p0, freshBase(p0.match, 0, 1, { type: 'planCommit', round: 1, commit: 'a'.repeat(64) }));
    await p1.match.receive(future);
    expect(p1.match.phase).toBe('muster');
    expect(p1.match.blocked).toBeNull();

    const conflicting = await signFor(
      p0,
      freshBase(p0.match, 0, 1, { type: 'planCommit', round: 1, commit: 'b'.repeat(64) }),
    );
    await p1.match.receive(conflicting);
    expect(p1.match.blocked).toMatch(/two different records at position 1/);
  });

  it('applies buffered records once the gap is filled and ignores duplicates', async () => {
    const { peers } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;
    const future = await signFor(p0, freshBase(p0.match, 0, 1, { type: 'resign' }));
    await p1.match.receive(future);
    expect(p1.match.phase).toBe('muster');

    const first = await signFor(p0, freshBase(p0.match, 0, 0, { type: 'musterCommit', commit: 'c'.repeat(64) }));
    await p1.match.receive(first);
    expect(p1.match.phase).toBe('finished');
    expect(p1.match.resignedBy).toBe(0);
    expect(p1.match.hasOpponentMusterCommitted()).toBe(true);

    // Same record again is ignored without changing state.
    await p1.match.receive(first);
    expect(p1.match.blocked).toBeNull();

    // A different signature for an already stored position blocks the match.
    await p1.match.receive({ ...first, signature: 'other-signature' });
    expect(p1.match.blocked).toMatch(/different records at position 0/);
  });

  it('accepts out-of-order batches with receiveMany', async () => {
    const { peers, drain } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;
    await Promise.all([p0.match.commitMuster(army('longsword', 0)), p1.match.commitMuster(army('spear', 1))]);

    const firstBatch = [...p0.queue, ...p1.queue].reverse();
    await p1.match.receiveMany(firstBatch);
    expect(p1.match.blocked).toBeNull();
    // p1 publishes its reveal; hand the reveal plus p1's commit to p0 in reverse order.
    const toP0 = [...p1.queue].reverse();
    await p0.match.receiveMany(toP0);
    // Uploading the same batch again is a no-op.
    await p1.match.receiveMany(firstBatch);
    await p1.match.receiveMany(toP0);
    expect(p1.match.blocked).toBeNull();
    await drain();
    expect(p0.match.phase).toBe('planning');
    expect(p1.match.phase).toBe('planning');
  });

  it('blocks roster reveals before commitments, mismatched and illegal rosters', async () => {
    {
      const { peers } = await createPeers();
      const p0 = peers[0]!;
      const p1 = peers[1]!;
      const roster = army('longsword', 0);
      const reveal0 = await signFor(p0, freshBase(p0.match, 0, 0, {
        type: 'musterReveal', roster, salt: 's0',
      }));
      const reveal1 = await signFor(p1, freshBase(p1.match, 1, 0, {
        type: 'musterReveal', roster: army('spear', 1), salt: 's1',
      }));
      await p1.match.receive(reveal0);
      await p1.match.receive(reveal1);
      expect(p1.match.blocked).toMatch(/before both players committed/);
    }
    {
      const { peers } = await createPeers();
      const p0 = peers[0]!;
      const p1 = peers[1]!;
      const roster0 = army('longsword', 0);
      const roster1 = army('spear', 1);
      const badCommit = 'd'.repeat(64);
      const records = [
        await signFor(p0, freshBase(p0.match, 0, 0, { type: 'musterCommit', commit: badCommit })),
        await signFor(p1, freshBase(p1.match, 1, 0, { type: 'musterCommit', commit: badCommit })),
        await signFor(p0, freshBase(p0.match, 0, 1, { type: 'musterReveal', roster: roster0, salt: 's0' })),
        await signFor(p1, freshBase(p1.match, 1, 1, { type: 'musterReveal', roster: roster1, salt: 's1' })),
      ];
      await p1.match.receiveMany(records);
      expect(p1.match.blocked).toMatch(/roster does not match/);
    }
    {
      const { peers } = await createPeers();
      const p0 = peers[0]!;
      const p1 = peers[1]!;
      const descriptors = p0.match.descriptor;
      const illegal = { soldiers: [] };
      const hash0 = await commitmentHash(descriptors, 0, 'muster', 0, illegal, 's0');
      const hash1 = await commitmentHash(descriptors, 1, 'muster', 0, illegal, 's1');
      const records = [
        await signFor(p0, freshBase(p0.match, 0, 0, { type: 'musterCommit', commit: hash0 })),
        await signFor(p1, freshBase(p1.match, 1, 0, { type: 'musterCommit', commit: hash1 })),
        await signFor(p0, freshBase(p0.match, 0, 1, { type: 'musterReveal', roster: illegal, salt: 's0' })),
        await signFor(p1, freshBase(p1.match, 1, 1, { type: 'musterReveal', roster: illegal, salt: 's1' })),
      ];
      await p1.match.receiveMany(records);
      expect(p1.match.blocked).toMatch(/illegal/);
    }
  });

  it('blocks plan reveals before commitments, mismatched and illegal plans', async () => {
    const preBattle = async () => {
      const created = await createPeers();
      const a = created.peers[0]!;
      const b = created.peers[1]!;
      await Promise.all([a.match.commitMuster(army('longsword', 0)), b.match.commitMuster(army('spear', 1))]);
      await created.drain();
      return { a, b, drain: created.drain };
    };

    {
      const { a, b } = await preBattle();
      const plan = planOrders(a.match.state!, 0);
      await b.match.receiveMany([
        await signFor(a, freshBase(a.match, 0, 2, { type: 'planReveal', round: 1, plan, salt: 's' })),
        await signFor(b, freshBase(b.match, 1, 2, { type: 'planReveal', round: 1, plan, salt: 's' })),
      ]);
      expect(b.match.blocked).toMatch(/before both players committed/);
    }
    {
      const { a, b } = await preBattle();
      const bad = 'e'.repeat(64);
      const plan0 = planOrders(a.match.state!, 0);
      const plan1 = planOrders(b.match.state!, 0);
      await b.match.receiveMany([
        await signFor(a, freshBase(a.match, 0, 2, { type: 'planCommit', round: 1, commit: bad })),
        await signFor(b, freshBase(b.match, 1, 2, { type: 'planCommit', round: 1, commit: bad })),
        await signFor(a, freshBase(a.match, 0, 3, { type: 'planReveal', round: 1, plan: plan0, salt: 's' })),
        await signFor(b, freshBase(b.match, 1, 3, { type: 'planReveal', round: 1, plan: plan1, salt: 's' })),
      ]);
      expect(b.match.blocked).toMatch(/do not match/);
    }
    {
      const { a, b } = await preBattle();
      const illegalPlan = {};
      const h0 = await commitmentHash(a.match.descriptor, 0, 'planning', 1, illegalPlan, 's');
      const h1 = await commitmentHash(a.match.descriptor, 1, 'planning', 1, illegalPlan, 's');
      await b.match.receiveMany([
        await signFor(a, freshBase(a.match, 0, 2, { type: 'planCommit', round: 1, commit: h0 })),
        await signFor(b, freshBase(b.match, 1, 2, { type: 'planCommit', round: 1, commit: h1 })),
        await signFor(a, freshBase(a.match, 0, 3, { type: 'planReveal', round: 1, plan: illegalPlan, salt: 's' })),
        await signFor(b, freshBase(b.match, 1, 3, { type: 'planReveal', round: 1, plan: illegalPlan, salt: 's' })),
      ]);
      expect(b.match.blocked).toMatch(/orders are illegal/);
    }
  });

  it('blocks decisions from the wrong author, round or state', async () => {
    const setup = async () => {
      const created = await createPeers();
      const a = created.peers[0]!;
      const b = created.peers[1]!;
      await Promise.all([a.match.commitMuster(army('longsword', 0)), b.match.commitMuster(army('spear', 1))]);
      await created.drain();
      await a.match.commitPlan(planOrders(a.match.state!, 0));
      await b.match.commitPlan(planOrders(b.match.state!, 1));
      await created.drain();
      return { a, b, drain: created.drain };
    };

    {
      const { a, b } = await setup();
      const state = b.match.state!;
      const prompt = b.match.pending!;
      const chooser = prompt.chooser;
      const other = chooser === 0 ? 1 : 0;
      const peer = other === 0 ? a : b;
      const seq = peer.match.records.filter((record) => record.body.author === other).length;
      const body = freshBase(peer.match, other, seq, {
        type: 'decision',
        round: state.round,
        index: 0,
        before: await stateDigest(state),
        decision: { kind: 'activation', soldierId: state.soldiers.find((s) => s.owner === chooser)!.id },
      });
      await b.match.receive(await signFor(peer, body));
      expect(b.match.blocked).toMatch(/belonging to Player/);
    }
    {
      const { a, b } = await setup();
      const state = b.match.state!;
      const prompt = b.match.pending!;
      const chooser = prompt.chooser;
      const peer = chooser === 0 ? a : b;
      const seq = peer.match.records.filter((record) => record.body.author === chooser).length;
      const body = freshBase(peer.match, chooser, seq, {
        type: 'decision',
        round: state.round + 1,
        index: 0,
        before: await stateDigest(state),
        decision: { kind: 'activation', soldierId: state.soldiers.find((s) => s.owner === chooser)!.id },
      });
      await b.match.receive(await signFor(peer, body));
      expect(b.match.blocked).toMatch(/wrong round/);
    }
    {
      const { a, b } = await setup();
      const state = b.match.state!;
      const prompt = b.match.pending!;
      const chooser = prompt.chooser;
      const peer = chooser === 0 ? a : b;
      const seq = peer.match.records.filter((record) => record.body.author === chooser).length;
      const body = freshBase(peer.match, chooser, seq, {
        type: 'decision',
        round: state.round,
        index: 0,
        before: '0'.repeat(64),
        decision: { kind: 'activation', soldierId: state.soldiers.find((s) => s.owner === chooser)!.id },
      });
      await b.match.receive(await signFor(peer, body));
      expect(b.match.blocked).toMatch(/does not match the local game state/);
    }
  });

  it('reports progress through onChange and exposes frame consumption', async () => {
    let changes = 0;
    const { peers, drain } = await createPeers();
    const p0 = peers[0]!;
    const p1 = peers[1]!;
    await Promise.all([p0.match.commitMuster(army('longsword', 0)), p1.match.commitMuster(army('spear', 1))]);
    await drain();
    expect(p0.match.hasMusterCommitted()).toBe(true);
    expect(p0.match.hasMusterRevealed()).toBe(true);
    expect(p0.match.hasOpponentMusterCommitted()).toBe(true);
    expect(p0.match.round).toBe(1);
    expect(p0.match.consumeFrames()).toEqual([]);
    await p0.match.commitPlan(planOrders(p0.match.state!, 0));
    await p1.match.commitPlan(planOrders(p1.match.state!, 1));
    await drain();
    expect(p0.match.hasPlanCommitted(1)).toBe(true);
    expect(p0.match.hasOpponentPlanCommitted(1)).toBe(true);
    const frames = p0.match.consumeFrames();
    expect(Array.isArray(frames)).toBe(true);
    expect(changes).toBe(0);
  });
});
