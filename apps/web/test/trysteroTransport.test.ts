import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const networkMocks = vi.hoisted(() => ({
  nostr: vi.fn(),
  torrent: vi.fn(),
}));

vi.mock('trystero', () => ({ joinRoom: networkMocks.nostr }));
vi.mock('@trystero-p2p/torrent', () => ({ joinRoom: networkMocks.torrent }));

import { TrysteroTransport } from '../src/online/trysteroTransport';

interface FakeRoomState {
  actionSend: ReturnType<typeof vi.fn>;
  message?: (data: unknown, peerId: string) => void;
  join?: (context: { peerId: string }) => void;
  leave?: (context: { peerId: string }) => void;
  error?: (error: { code?: string; message?: string }) => void;
  leaveRoom: ReturnType<typeof vi.fn>;
}

function fakeRoom(): { room: unknown; state: FakeRoomState } {
  const state: FakeRoomState = {
    actionSend: vi.fn(async () => undefined),
    leaveRoom: vi.fn(async () => undefined),
  };
  const room = {
    makeAction: vi.fn(() => ({
      send: state.actionSend,
      onMessage: vi.fn((handler: (data: unknown, peerId: string) => void) => {
        state.message = handler;
      }),
    })),
    onPeerJoin: vi.fn((handler: (context: { peerId: string }) => void) => {
      state.join = handler;
    }),
    onPeerLeave: vi.fn((handler: (context: { peerId: string }) => void) => {
      state.leave = handler;
    }),
    onError: vi.fn((handler: (error: { code?: string; message?: string }) => void) => {
      state.error = handler;
    }),
    leave: state.leaveRoom,
    ready: Promise.resolve(),
  };
  return { room, state };
}

describe('TrysteroTransport', () => {
  beforeEach(() => {
    networkMocks.nostr.mockReset();
    networkMocks.torrent.mockReset();
    vi.stubGlobal('RTCPeerConnection', class {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires WebRTC peer connections', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined);
    const transport = new TrysteroTransport('ABCDE-FGHJK-MNPQR-STVWX');
    await expect(transport.join()).rejects.toThrow(/WebRTC/);
  });

  it('joins both signaling networks, fans out events, and leaves cleanly', async () => {
    const a = fakeRoom();
    const b = fakeRoom();
    networkMocks.nostr.mockReturnValue(a.room);
    networkMocks.torrent.mockReturnValue(b.room);

    const transport = new TrysteroTransport('ABCDE-FGHJK-MNPQR-STVWX');
    expect(transport.onPeerJoin(() => undefined)).toBeTypeOf('function');
    const onJoin = vi.fn();
    const onLeave = vi.fn();
    const onMessage = vi.fn();
    const onError = vi.fn();
    const offJoin = transport.onPeerJoin(onJoin);
    const offLeave = transport.onPeerLeave(onLeave);
    const offMessage = transport.onMessage(onMessage);
    const offError = transport.onError(onError);

    // Sending before join is a no-op.
    await transport.send({ before: true });
    expect(a.state.actionSend).not.toHaveBeenCalled();

    await transport.join();
    expect(networkMocks.nostr).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'arena-commanders-v1',
        password: 'ABCDE-FGHJK-MNPQR-STVWX',
        maxUsers: 2,
      }),
      expect.any(String),
    );
    expect(a.room).toBeDefined();
    expect(a.state.actionSend).not.toHaveBeenCalled();

    a.state.join!({ peerId: 'peer-a' });
    b.state.join!({ peerId: 'peer-b' });
    expect(onJoin).toHaveBeenCalledWith('nostr:peer-a');
    expect(onJoin).toHaveBeenCalledWith('torrent:peer-b');
    a.state.leave!({ peerId: 'peer-a' });
    expect(onLeave).toHaveBeenCalledWith('nostr:peer-a');
    a.state.message!({ move: 1 }, 'peer-a');
    expect(onMessage).toHaveBeenCalledWith({ move: 1 }, 'nostr:peer');

    await transport.send({ move: 1 });
    expect(a.state.actionSend).toHaveBeenCalledWith({ move: 1 });
    expect(b.state.actionSend).toHaveBeenCalledWith({ move: 1 });

    // One failing channel does not fail the send.
    a.state.actionSend.mockRejectedValueOnce(new Error('channel down'));
    await expect(transport.send({ move: 2 })).resolves.toBeUndefined();

    // Errors only surface once both networks have failed, with tailored messages.
    a.state.error!({ code: 'relay-failed' });
    expect(onError).not.toHaveBeenCalled();
    b.state.error!({ code: 'relay-failed' });
    expect(onError).toHaveBeenLastCalledWith(
      'No public signaling relay could be reached on either network. Check your connection and try again.',
    );

    // A peer join clears that network's failed marker.
    a.state.join!({ peerId: 'peer-c' });
    a.state.error!({ code: 'room-full' });
    // Only nostr is marked failed again (torrent was already failed from before).
    // Both are counted as failed, but the code comes from the latest error.
    expect(onError).toHaveBeenLastCalledWith('That room already has two players.');

    a.state.join!({ peerId: 'peer-c' });
    b.state.join!({ peerId: 'peer-d' });
    a.state.error!({ code: 'peer-connect-failed', message: 'raw trystero message' });
    b.state.error!({ code: 'peer-connect-failed', message: 'raw trystero message' });
    expect(onError).toHaveBeenLastCalledWith(
      'Could not connect directly to your opponent. This network may be blocking peer-to-peer connections; try a different network or a mobile hotspot.',
    );

    a.state.join!({ peerId: 'peer-c' });
    b.state.join!({ peerId: 'peer-d' });
    a.state.error!({ code: 'other', message: 'custom error' });
    b.state.error!({ code: 'other', message: 'custom error' });
    expect(onError).toHaveBeenLastCalledWith('custom error');

    a.state.join!({ peerId: 'peer-c' });
    b.state.join!({ peerId: 'peer-d' });
    a.state.error!({ code: 'other' });
    b.state.error!({ code: 'other' });
    expect(onError).toHaveBeenLastCalledWith('The peer connection could not be established.');

    // Rejects carry their own message only when no message was available.
    // (Covered separately in the failure test below.)

    offJoin();
    offLeave();
    offMessage();
    offError();
    a.state.join!({ peerId: 'peer-e' });
    a.state.leave!({ peerId: 'peer-e' });
    a.state.message!({ move: 3 }, 'peer-e');
    a.state.error!({ code: 'room-full' });
    expect(onJoin).toHaveBeenCalledTimes(9);
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledTimes(1);

    await transport.leave();
    expect(a.state.leaveRoom).toHaveBeenCalledTimes(1);
    expect(b.state.leaveRoom).toHaveBeenCalledTimes(1);
    await transport.send({ after: true });
    expect(a.state.actionSend).toHaveBeenCalledTimes(2);
  });

  it('continues when one network fails to join and tears down with partial failures', async () => {
    const b = fakeRoom();
    networkMocks.nostr.mockImplementation(() => {
      throw new Error('nostr unavailable');
    });
    networkMocks.torrent.mockReturnValue(b.room);
    const transport = new TrysteroTransport('ABCDE-FGHJK-MNPQR-STVWX');
    await expect(transport.join()).resolves.toBeUndefined();
    await transport.send({ only: 'torrent' });
    expect(b.state.actionSend).toHaveBeenCalledWith({ only: 'torrent' });

    b.state.leaveRoom.mockRejectedValueOnce(new Error('leave failed'));
    await expect(transport.leave()).resolves.toBeUndefined();
    await expect(transport.leave()).resolves.toBeUndefined();
  });

  it('fails join with the first network error when no network succeeds', async () => {
    networkMocks.nostr.mockImplementation(() => {
      throw new Error('all networks down');
    });
    networkMocks.torrent.mockImplementation(() => {
      throw new Error('also down');
    });
    const first = new TrysteroTransport('ABCDE-FGHJK-MNPQR-STVWX');
    await expect(first.join()).rejects.toThrow('all networks down');

    networkMocks.nostr.mockImplementation(() => {
      throw 'plain failure';
    });
    const second = new TrysteroTransport('ABCDE-FGHJK-MNPQR-STVWX');
    await expect(second.join()).rejects.toThrow('plain failure');
  });
});
