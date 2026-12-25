/**
 * Minimal transport boundary used by the online room layer. Trystero is one
 * implementation; tests use an in-memory network.
 */
export interface RoomTransport {
  /** Start advertising/listening for peers. Handlers are registered before join. */
  join(): Promise<void>;
  send(message: unknown): Promise<void>;
  leave(): Promise<void>;
  onPeerJoin(handler: (peerId: string) => void): () => void;
  onPeerLeave(handler: (peerId: string) => void): () => void;
  onMessage(handler: (message: unknown, peerId: string) => void): () => void;
  onError(handler: (message: string) => void): () => void;
}
