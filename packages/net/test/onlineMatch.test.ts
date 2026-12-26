import { describe, expect, it } from 'vitest';
import {
  answerPrompt,
  planOrders,
} from '@arena/ai';
import type { MusterRosterData, PlayerId } from '@arena/engine';
import {
  NET_PROTOCOL_VERSION,
  OnlineMatch,
  RULES_VERSION,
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

function army(weapon: 'longsword' | 'spear'): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => ({
      name: `Soldier ${index + 1}`,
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

async function createPeers(seed = 7, p1Army = army('longsword'), p2Army = army('spear')) {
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

    await p0.match.commitMuster(army('longsword'));
    await p1.match.commitMuster(army('spear'));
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

  it('plays an AI-driven match to completion with identical state on both peers', async () => {
    const { peers, drain } = await createPeers(11);
    const p0 = peers[0]!;
    const p1 = peers[1]!;

    await Promise.all([
      p0.match.commitMuster(army('longsword')),
      p1.match.commitMuster(army('spear')),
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
      p0.match.commitMuster(army('longsword')),
      p1.match.commitMuster(army('spear')),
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
      p0.match.commitMuster(army('longsword')),
      p1.match.commitMuster(army('spear')),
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
      p0.match.commitMuster(army('longsword')),
      p1.match.commitMuster(army('spear')),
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
