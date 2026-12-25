import { describe, expect, it } from 'vitest';
import { planOrders } from '@arena/ai';
import type { MusterRosterData } from '@arena/engine';
import { createPlayerIdentity, stateDigest } from '@arena/net';
import { OnlineRoom } from '../src/online/room';
import type { RoomTransport } from '../src/online/transport';

function army(): MusterRosterData {
  return {
    soldiers: Array.from({ length: 4 }, (_, index) => ({
      name: `P${index + 1}`,
      held: [{ kind: 'weapon' as const, id: 'longsword' as const }],
      stowed: [],
      armor: [],
      arrows: 0,
      bullets: 0,
    })),
  };
}

class MemoryHub {
  private readonly peers = new Map<MemoryTransport, string>();
  private nextId = 1;
  private queue: Promise<void> = Promise.resolve();

  create(): MemoryTransport {
    return new MemoryTransport(this);
  }

  add(transport: MemoryTransport): void {
    const id = `peer-${this.nextId++}`;
    const existing = [...this.peers.entries()];
    this.peers.set(transport, id);
    this.queue = this.queue.then(async () => {
      for (const [other, otherId] of existing) {
        other.emitJoin(id);
        transport.emitJoin(otherId);
      }
    });
  }

  remove(transport: MemoryTransport): void {
    const id = this.peers.get(transport);
    if (!id) return;
    this.peers.delete(transport);
    for (const other of this.peers.keys()) {
      this.queue = this.queue.then(() => other.emitLeave(id));
    }
  }

  deliver(from: MemoryTransport, message: unknown): void {
    const fromId = this.peers.get(from);
    if (!fromId) return;
    for (const peer of this.peers.keys()) {
      if (peer === from) continue;
      this.queue = this.queue.then(() => peer.emitMessage(message, fromId));
    }
  }

  async settle(): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
      await this.queue;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await this.queue;
  }
}

class MemoryTransport implements RoomTransport {
  private readonly joinHandlers = new Set<(peerId: string) => void>();
  private readonly leaveHandlers = new Set<(peerId: string) => void>();
  private readonly messages = new Set<(message: unknown, peerId: string) => void>();
  private readonly errors = new Set<(message: string) => void>();
  private id = '';

  constructor(private readonly hub: MemoryHub) {}

  async join(): Promise<void> {
    this.hub.add(this);
  }

  async send(message: unknown): Promise<void> {
    this.hub.deliver(this, structuredClone(message));
  }

  async leave(): Promise<void> {
    this.hub.remove(this);
  }

  onPeerJoin(handler: (peerId: string) => void): () => void {
    this.joinHandlers.add(handler);
    return () => this.joinHandlers.delete(handler);
  }

  onPeerLeave(handler: (peerId: string) => void): () => void {
    this.leaveHandlers.add(handler);
    return () => this.leaveHandlers.delete(handler);
  }

  onMessage(handler: (message: unknown, peerId: string) => void): () => void {
    this.messages.add(handler);
    return () => this.messages.delete(handler);
  }

  onError(handler: (message: string) => void): () => void {
    this.errors.add(handler);
    return () => this.errors.delete(handler);
  }

  emitJoin(peerId: string): void {
    this.id = peerId;
    this.joinHandlers.forEach((handler) => handler(peerId));
  }

  emitLeave(peerId: string): void {
    this.leaveHandlers.forEach((handler) => handler(peerId));
  }

  emitMessage(message: unknown, peerId: string): void {
    this.messages.forEach((handler) => handler(message, peerId));
  }
}

const flush = async (hub: MemoryHub): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await hub.settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe('OnlineRoom', () => {
  it('admits a guest, starts private muster and reaches identical planning state', async () => {
    const hub = new MemoryHub();
    const code = 'AAAAA-BBBBB-CCCCC-DDDDD';
    const host = await OnlineRoom.create({
      code,
      role: 'host',
      identity: await createPlayerIdentity(),
      transport: hub.create(),
    });
    const guest = await OnlineRoom.create({
      code,
      role: 'guest',
      identity: await createPlayerIdentity(),
      transport: hub.create(),
    });
    await Promise.all([host.start(), guest.start()]);
    await flush(hub);

    expect(host.pendingGuest).not.toBeNull();
    expect(guest.descriptor).toBeNull();
    await host.admitGuest();
    await flush(hub);

    expect(host.descriptor?.matchId).toBe(guest.descriptor?.matchId);
    expect(host.seat).toBe(0);
    expect(guest.seat).toBe(1);
    expect(host.match).not.toBeNull();
    expect(guest.match).not.toBeNull();

    await Promise.all([
      host.match!.commitMuster(army()),
      guest.match!.commitMuster(army()),
    ]);
    await flush(hub);

    expect(host.match!.phase).toBe('planning');
    expect(guest.match!.phase).toBe('planning');
    expect(await stateDigest(host.match!.state!)).toBe(await stateDigest(guest.match!.state!));
  });

  it('starts a fresh match with the same seats after both see a concession', async () => {
    const hub = new MemoryHub();
    const code = 'AAAAA-BBBBB-CCCCC-FFFFF';
    const host = await OnlineRoom.create({
      code,
      role: 'host',
      identity: await createPlayerIdentity(),
      transport: hub.create(),
    });
    const guest = await OnlineRoom.create({
      code,
      role: 'guest',
      identity: await createPlayerIdentity(),
      transport: hub.create(),
    });
    await Promise.all([host.start(), guest.start()]);
    await flush(hub);
    await host.admitGuest();
    await flush(hub);
    const firstMatchId = host.descriptor!.matchId;

    await host.match!.resign();
    await flush(hub);
    expect(host.match!.phase).toBe('finished');
    expect(guest.match!.phase).toBe('finished');
    expect(guest.match!.result).toBe(1);

    await host.startRematch();
    await flush(hub);
    expect(host.descriptor!.matchId).not.toBe(firstMatchId);
    expect(guest.descriptor!.matchId).toBe(host.descriptor!.matchId);
    expect(host.match!.phase).toBe('muster');
    expect(guest.match!.phase).toBe('muster');
    expect(host.match!.state).toBeNull();
    expect(guest.seat).toBe(1);
  });

  it('syncs records after one side restores from a saved room', async () => {
    const hub = new MemoryHub();
    const code = 'AAAAA-BBBBB-CCCCC-EEEEE';
    const hostId = await createPlayerIdentity();
    const guestId = await createPlayerIdentity();
    const host = await OnlineRoom.create({
      code,
      role: 'host',
      identity: hostId,
      transport: hub.create(),
    });
    const guest = await OnlineRoom.create({
      code,
      role: 'guest',
      identity: guestId,
      transport: hub.create(),
    });
    await Promise.all([host.start(), guest.start()]);
    await flush(hub);
    await host.admitGuest();
    await flush(hub);
    await Promise.all([host.match!.commitMuster(army()), guest.match!.commitMuster(army())]);
    await flush(hub);
    expect(host.match!.phase).toBe('planning');

    // Host refreshes. Its saved room includes descriptor, log and seat key.
    const saved = host.save();
    expect(saved).not.toBeNull();
    await host.leave();
    const restoredHost = await OnlineRoom.create({
      code,
      role: 'host',
      identity: hostId,
      transport: hub.create(),
      saved: saved!,
    });
    await restoredHost.start();
    await flush(hub);

    // Guest has records the restored host already has and vice versa; both settle.
    await Promise.all([
      restoredHost.match!.commitPlan(planOrders(restoredHost.match!.state!, 0)),
      guest.match!.commitPlan(planOrders(guest.match!.state!, 1)),
    ]);
    await flush(hub);
    expect(restoredHost.match!.state!.phase).not.toBe('planning');
    expect(await stateDigest(restoredHost.match!.state!)).toBe(
      await stateDigest(guest.match!.state!),
    );
  });
});
