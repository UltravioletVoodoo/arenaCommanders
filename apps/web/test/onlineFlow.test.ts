import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusterRosterData } from '@arena/engine';
import { createPlayerIdentity } from '@arena/net';
import type { FramePlayer } from '../src/animation/animator';
import { OnlineFlow, type OnlineFlowDeps } from '../src/online/flow';
import { OnlineRoom } from '../src/online/room';
import type { RoomTransport } from '../src/online/transport';
import { rosterFromPreset } from '../src/muster/roster';

const storage = vi.hoisted(() => {
  const entries = new Map<string, { save: unknown; draft?: unknown }>();
  return {
    entries,
    saveOnlineRoom: vi.fn(async (entry: { save: { code: string }; draft?: unknown }) => {
      entries.set(entry.save.code, entry);
      return true;
    }),
    loadOnlineRoom: vi.fn(async (code: string) => entries.get(code) ?? null),
    deleteOnlineRoom: vi.fn(async (code: string) => {
      entries.delete(code);
    }),
  };
});

vi.mock('../src/online/storage', () => ({
  saveOnlineRoom: storage.saveOnlineRoom,
  loadOnlineRoom: storage.loadOnlineRoom,
  deleteOnlineRoom: storage.deleteOnlineRoom,
}));

class MemoryHub {
  private readonly peers = new Map<FakeTransport, string>();
  private nextId = 1;
  private queue: Promise<void> = Promise.resolve();
  private readonly transports = new Set<FakeTransport>();

  create(): FakeTransport {
    const transport = new FakeTransport(this);
    this.transports.add(transport);
    return transport;
  }

  add(transport: FakeTransport): void {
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

  remove(transport: FakeTransport): void {
    const id = this.peers.get(transport);
    if (!id) return;
    this.peers.delete(transport);
    this.transports.delete(transport);
    for (const other of this.peers.keys()) {
      this.queue = this.queue.then(() => other.emitLeave(id));
    }
  }

  deliver(from: FakeTransport, message: unknown): void {
    const fromId = this.peers.get(from);
    if (!fromId) return;
    for (const peer of this.peers.keys()) {
      if (peer === from) continue;
      this.queue = this.queue.then(() => peer.emitMessage(message, fromId));
    }
  }

  fail(message: string): void {
    for (const transport of this.transports) {
      transport.emitError(message);
    }
  }

  async settle(): Promise<void> {
    for (let i = 0; i < 4; i += 1) {
      await this.queue;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await this.queue;
  }
}

class FakeTransport implements RoomTransport {
  private readonly joinHandlers = new Set<(peerId: string) => void>();
  private readonly leaveHandlers = new Set<(peerId: string) => void>();
  private readonly messages = new Set<(message: unknown, peerId: string) => void>();
  private readonly errors = new Set<(message: string) => void>();

  constructor(
    private readonly hub: MemoryHub,
    private readonly options: { rejectJoin?: Error } = {},
  ) {}

  async join(): Promise<void> {
    if (this.options.rejectJoin) throw this.options.rejectJoin;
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
    this.joinHandlers.forEach((handler) => handler(peerId));
  }

  emitLeave(peerId: string): void {
    this.leaveHandlers.forEach((handler) => handler(peerId));
  }

  emitMessage(message: unknown, peerId: string): void {
    this.messages.forEach((handler) => handler(message, peerId));
  }

  emitError(message: string): void {
    this.errors.forEach((handler) => handler(message));
  }
}

const flush = async (hub: MemoryHub): Promise<void> => {
  for (let i = 0; i < 3; i += 1) {
    await hub.settle();
  }
};

const roster = rosterFromPreset('men-at-arms', 0);

function depsFor(
  createTransport: (code: string) => RoomTransport,
  overrides: Partial<OnlineFlowDeps> = {},
): OnlineFlowDeps & {
  calls: Record<string, ReturnType<typeof vi.fn>>;
  lobby: HTMLElement;
} {
  const lobby = document.createElement('div');
  document.body.append(lobby);
  const calls = {
    enterOnlineStage: vi.fn(),
    beginOnlineMuster: vi.fn(),
    beginOnlineBattle: vi.fn(),
    hideMuster: vi.fn(),
    showMainMenu: vi.fn(),
    setLobbyVisible: vi.fn(),
  };
  const player: FramePlayer = { play: vi.fn(), cancel: vi.fn() };
  return {
    createTransport,
    player,
    reducedMotion: true,
    lobbyElement: lobby,
    calls,
    lobby,
    ...calls,
    ...overrides,
  };
}

describe('OnlineFlow', () => {
  beforeEach(() => {
    storage.entries.clear();
    storage.saveOnlineRoom.mockClear();
    storage.loadOnlineRoom.mockClear();
    storage.deleteOnlineRoom.mockClear();
    document.body.innerHTML = '';
    history.replaceState(null, '', '/');
  });

  it('runs create-room, muster, battle, concession, rematch and leave', async () => {
    const hub = new MemoryHub();
    let hostTransport: FakeTransport | null = null;
    const deps = depsFor((code) => {
      hostTransport = hub.create();
      return hostTransport;
    });
    const flow = new OnlineFlow(deps);
    document.body.append(flow.panel, flow.banner);
    expect(flow.active).toBe(false);
    expect(flow.inBattle).toBe(false);
    expect(flow.canRematch).toBe(false);
    flow.noteDraft(roster); // no room yet, ignored

    await flow.createRoom();
    await flush(hub);
    expect(flow.active).toBe(true);
    expect(flow.room?.code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/);
    expect(flow.banner.hidden).toBe(true);

    const code = flow.room!.code;
    const guestTransport = hub.create();
    const guest = await OnlineRoom.create({
      code,
      role: 'guest',
      identity: await createPlayerIdentity(),
      transport: guestTransport,
    });
    await guest.start();
    await flush(hub);
    await flush(hub);
    expect(flow.room?.descriptor).not.toBeNull();
    expect(flow.room?.seat).toBe(0);
    expect(flow.room?.connected).toBe(true);
    expect(flow.panel.hidden).toBe(true);
    expect(deps.beginOnlineMuster).toHaveBeenCalledTimes(1);
    expect(deps.beginOnlineMuster).toHaveBeenLastCalledWith(undefined, 0);

    flow.noteDraft(roster);
    await flush(hub);
    expect(storage.saveOnlineRoom).toHaveBeenCalled();
    const savedEntry = storage.entries.get(code);
    expect(savedEntry?.draft).toEqual(roster);

    flow.submitRoster(roster);
    await flush(hub);
    expect(flow.room?.match?.hasMusterCommitted()).toBe(true);
    expect(flow.panel.textContent).toContain('Army committed');
    expect(flow.inBattle).toBe(false);

    await guest.match!.commitMuster(roster as MusterRosterData);
    await flush(hub);
    await flush(hub);
    expect(flow.room?.match?.state).not.toBeNull();
    expect(flow.inBattle).toBe(true);
    expect(deps.beginOnlineBattle).toHaveBeenCalledTimes(1);
    expect(deps.hideMuster).toHaveBeenCalled();
    expect(flow.canRematch).toBe(false);
    flow.rematch(); // not allowed before finish
    await Promise.resolve();
    expect(guest.match?.phase).toBe('planning');

    await flow.concede();
    await flush(hub);
    expect(flow.room?.match?.phase).toBe('finished');
    expect(flow.canRematch).toBe(true);

    // A failed rematch surfaces the error and leaves the finished state in place.
    const rematchSpy = vi
      .spyOn(flow.room!, 'startRematch')
      .mockRejectedValueOnce(new Error('relay down'));
    await flow.rematch();
    expect(rematchSpy).toHaveBeenCalled();
    expect(flow.panel.textContent).toContain('Could not start a rematch');
    rematchSpy.mockRestore();

    await flow.rematch();
    await flush(hub);
    expect(flow.canRematch).toBe(false);
    expect(flow.inBattle).toBe(false);
    expect(deps.beginOnlineMuster).toHaveBeenCalledTimes(2);

    // Play into the rematch battle so connection changes have a presenter to update.
    flow.submitRoster(roster);
    await flush(hub);
    await guest.match!.commitMuster(roster as MusterRosterData);
    await flush(hub);
    await flush(hub);
    expect(flow.inBattle).toBe(true);
    hub.fail('Relay exploded');
    await flush(hub);
    expect(flow.banner.textContent).toBe('Relay exploded');
    hub.remove(guestTransport);
    await flush(hub);
    expect(flow.banner.textContent).toContain('Connection lost');

    await flow.leave();
    expect(storage.deleteOnlineRoom).toHaveBeenCalledWith(code);
    expect(location.hash).toBe('');
    expect(deps.showMainMenu).toHaveBeenCalled();
    expect(flow.active).toBe(false);
    expect(flow.inBattle).toBe(false);
  });

  it('rejects invalid room codes and reports join errors', async () => {
    const hub = new MemoryHub();
    const deps = depsFor(() => hub.create());
    const flow = new OnlineFlow(deps);
    document.body.append(flow.panel);
    await flow.joinRoom('short');
    expect(flow.active).toBe(false);
    expect(flow.panel.textContent).toContain('That room code is not valid');
    expect(deps.enterOnlineStage).toHaveBeenCalled();

    const failingDeps = depsFor(() => new FakeTransport(hub, { rejectJoin: new Error('offline') }));
    const failing = new OnlineFlow(failingDeps);
    document.body.append(failing.panel);
    await failing.createRoom();
    await flush(hub);
    expect(failing.active).toBe(true);
    expect(failing.room?.error).toContain('offline');
    expect(failingDeps.lobby.textContent).toContain('offline');
  });

  it('shows a commit error and returns to the online stage', async () => {
    const hub = new MemoryHub();
    const deps = depsFor(() => hub.create());
    const flow = new OnlineFlow(deps);
    document.body.append(flow.panel);
    await flow.createRoom();
    const guest = await OnlineRoom.create({
      code: flow.room!.code,
      role: 'guest',
      identity: await createPlayerIdentity(),
      transport: hub.create(),
    });
    await guest.start();
    await flush(hub);
    await flush(hub);
    expect(flow.room?.match).not.toBeNull();
    flow.submitRoster({ soldiers: [] });
    await flush(hub);
    expect(deps.hideMuster).toHaveBeenCalled();
    expect(deps.enterOnlineStage).toHaveBeenCalled();
    expect(flow.panel.textContent).toContain('Could not commit your army');
  });

  it('resumes a stored match from a room link and from joinRoom', async () => {
    const hub = new MemoryHub();
    const deps = depsFor(() => hub.create());
    const first = new OnlineFlow(deps);
    document.body.append(first.panel);
    await first.createRoom();
    const guestTransport = hub.create();
    const guest = await OnlineRoom.create({
      code: first.room!.code,
      role: 'guest',
      identity: await createPlayerIdentity(),
      transport: guestTransport,
    });
    await guest.start();
    await flush(hub);
    await flush(hub);
    expect(first.room?.descriptor).not.toBeNull();
    await flush(hub);
    const code = first.room!.code;
    expect(storage.entries.has(code)).toBe(true);

    // No room fragment: nothing to resume.
    history.replaceState(null, '', '/');
    const emptyFlow = new OnlineFlow(depsFor(() => hub.create()));
    await expect(emptyFlow.resumeFromLocation()).resolves.toBe(false);

    // Valid fragment but no stored save: nothing to resume.
    history.replaceState(null, '', '/#room=ABCDE-FGHJK-MNPQR-STVWX');
    const missingFlow = new OnlineFlow(depsFor(() => hub.create()));
    await expect(missingFlow.resumeFromLocation()).resolves.toBe(false);
    expect(missingFlow.active).toBe(false);

    // Stored save restores the session immediately.
    history.replaceState(null, '', `/#room=${code}`);
    const resumedDeps = depsFor(() => hub.create());
    const resumed = new OnlineFlow(resumedDeps);
    document.body.append(resumed.panel);
    await expect(resumed.resumeFromLocation()).resolves.toBe(true);
    expect(resumed.active).toBe(true);
    expect(resumed.room?.code).toBe(code);
    expect(resumedDeps.beginOnlineMuster).toHaveBeenCalled();
    await resumed.leaveSilently();
    expect(resumed.active).toBe(false);

    // joinRoom uses the same stored save when present.
    const joinFlow = new OnlineFlow(depsFor(() => hub.create()));
    document.body.append(joinFlow.panel);
    await joinFlow.joinRoom(code);
    expect(joinFlow.active).toBe(true);
    expect(joinFlow.room?.code).toBe(code);
    await joinFlow.concede().catch(() => undefined);
  });
});
