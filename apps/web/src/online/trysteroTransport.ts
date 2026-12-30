import { joinRoom as joinNostr, type JoinRoomConfig, type Room, type DataPayload } from 'trystero';
import { joinRoom as joinTorrent } from '@trystero-p2p/torrent';
import { sha256Hex } from '@arena/net';
import type { RoomTransport } from './transport';

const APP_ID = 'arena-commanders-v1';

interface Network {
  readonly name: string;
  readonly join: (config: JoinRoomConfig, roomId: string) => Room;
}

const NETWORKS: readonly Network[] = [
  {
    name: 'nostr',
    join: (config, roomId) => joinNostr(config, roomId),
  },
  {
    name: 'torrent',
    join: (config, roomId) => joinTorrent(config, roomId),
  },
];

interface Channel {
  readonly name: string;
  readonly room: Room;
  readonly send: (message: unknown) => Promise<void>;
}

/**
 * Trystero adapter over two independent public signaling networks (Nostr and
 * BitTorrent trackers). Game records are broadcast on both; OnlineMatch deduplicates them by
 * author sequence. The second network is a fallback for a blocked or unhealthy
 * relay without operating anything ourselves.
 */
export class TrysteroTransport implements RoomTransport {
  private readonly code: string;
  private readonly channels: Channel[] = [];
  private readonly failedNetworks = new Set<string>();
  private readonly joinHandlers = new Set<(peerId: string) => void>();
  private readonly leaveHandlers = new Set<(peerId: string) => void>();
  private readonly messageHandlers = new Set<(message: unknown, peerId: string) => void>();
  private readonly errorHandlers = new Set<(message: string) => void>();

  constructor(code: string) {
    this.code = code;
  }

  async join(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('This browser does not support WebRTC peer connections.');
    }
    const roomId = (await sha256Hex(`arena-room:${this.code}`)).slice(0, 40);
    const results = await Promise.allSettled(
      NETWORKS.map(async (network) => {
        const room = network.join(
          {
            appId: APP_ID,
            password: this.code,
            maxUsers: 2,
            maxReceiveBytes: 16 * 1024 * 1024,
            relayConfig: { warnOnRelayFailure: false },
          },
          roomId,
        );
        const action = room.makeAction('arena');
        const channel: Channel = {
          name: network.name,
          room,
          send: async (message) => {
            await action.send(message as DataPayload);
          },
        };
        this.channels.push(channel);
        action.onMessage((data) => {
          for (const handler of this.messageHandlers) handler(data, `${network.name}:peer`);
        });
        room.onPeerJoin((context) => {
          this.failedNetworks.delete(network.name);
          for (const handler of this.joinHandlers) handler(`${network.name}:${context.peerId}`);
        });
        room.onPeerLeave((context) => {
          for (const handler of this.leaveHandlers) handler(`${network.name}:${context.peerId}`);
        });
        room.onError((error) => {
          this.failedNetworks.add(network.name);
          if (this.failedNetworks.size < NETWORKS.length) return;
          const message =
            error.code === 'relay-failed'
              ? 'No public signaling relay could be reached on either network. Check your connection and try again.'
              : error.code === 'room-full'
                ? 'That room already has two players.'
                : error.code === 'peer-connect-failed'
                  ? 'Could not connect directly to your opponent. This network may be blocking peer-to-peer connections; try a different network or a mobile hotspot.'
                  : error.message || 'The peer connection could not be established.';
          for (const handler of this.errorHandlers) handler(message);
        });
        await room.ready;
        return channel;
      }),
    );

    const joined = results.filter((result) => result.status === 'fulfilled');
    if (joined.length === 0) {
      const first = results[0];
      const reason =
        first && first.status === 'rejected'
          ? first.reason instanceof Error
            ? first.reason.message
            : String(first.reason)
          : 'unknown error';
      throw new Error(reason);
    }
  }

  async send(message: unknown): Promise<void> {
    if (this.channels.length === 0) return;
    await Promise.allSettled(this.channels.map((channel) => channel.send(message)));
  }

  async leave(): Promise<void> {
    const channels = this.channels.splice(0);
    await Promise.allSettled(channels.map((channel) => channel.room.leave()));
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
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onError(handler: (message: string) => void): () => void {
    this.errorHandlers.add(handler);
    return () => this.errorHandlers.delete(handler);
  }
}
