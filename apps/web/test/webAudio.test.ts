import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_VOICES, SOUND_VARIANTS } from '../src/audio/manifest';
import { createWebAudioBackend } from '../src/audio/webAudio';

const TOTAL_VARIANTS = Object.values(SOUND_VARIANTS).reduce((sum, urls) => sum + urls.length, 0);
const TOTAL_KINDS = Object.keys(SOUND_VARIANTS).length;

class FakeParam {
  value = 1;
  setValueAtTime = vi.fn((value: number) => {
    this.value = value;
  });
}

class FakeNode {
  connect = vi.fn();
  disconnect = vi.fn();
  gain = new FakeParam();
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class FakeContext {
  static instances: FakeContext[] = [];
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  gains: FakeNode[] = [];
  sources: FakeSource[] = [];

  constructor() {
    FakeContext.instances.push(this);
  }

  createGain(): GainNode {
    const node = new FakeNode();
    this.gains.push(node);
    return node as unknown as GainNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    const source = new FakeSource();
    this.sources.push(source);
    return source as unknown as AudioBufferSourceNode;
  }

  decodeAudioData = vi.fn(async () => ({ duration: 0.5 }) as AudioBuffer);
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
}

const audioDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext');

function installAudioContext(value: unknown): void {
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value,
  });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function mockFetch(ok = true) {
  return vi.fn(async () => ({
    ok,
    status: 404,
    arrayBuffer: async () => new ArrayBuffer(8),
  }));
}

function loadedBackend() {
  const fetchMock = mockFetch();
  vi.stubGlobal('fetch', fetchMock);
  const backend = createWebAudioBackend();
  backend.unlock();
  return { backend, fetchMock, context: FakeContext.instances[FakeContext.instances.length - 1]! };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeContext.instances = [];
  if (audioDescriptor) Object.defineProperty(window, 'AudioContext', audioDescriptor);
  else delete (window as unknown as { AudioContext?: unknown }).AudioContext;
});

describe('Web Audio backend', () => {
  it('does nothing when the browser has no AudioContext', () => {
    installAudioContext(undefined);
    const backend = createWebAudioBackend();
    expect(() => {
      backend.unlock();
      backend.play('clash', 'x', 0);
      backend.setMuted(true);
      backend.cancel();
      backend.dispose();
    }).not.toThrow();
  });

  it('creates output on unlock, loads every variant, and schedules decoded sounds', async () => {
    installAudioContext(FakeContext);
    const { backend, fetchMock, context } = loadedBackend();
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.gains).toHaveLength(1 + TOTAL_KINDS); // master + one gain per kind
    expect(context.gains[0]?.gain.value).toBeCloseTo(0.9);
    expect(fetchMock).toHaveBeenCalledTimes(TOTAL_VARIANTS);

    // Still decoding: playback silently skips rather than queueing late audio.
    const url = SOUND_VARIANTS.clash[0]!;
    backend.play('clash', url, 60);
    expect(context.sources).toHaveLength(0);

    await settle();
    expect(context.decodeAudioData).toHaveBeenCalledTimes(TOTAL_VARIANTS);
    context.currentTime = 3;
    backend.play('clash', url, 60);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]?.connect).toHaveBeenCalledWith(context.gains[1]);
    expect(context.sources[0]?.start).toHaveBeenCalledWith(3.06);

    backend.cancel();
    expect(context.sources[0]?.stop).toHaveBeenCalledTimes(1);
    context.sources[0]?.onended?.();
    backend.dispose();
    expect(context.state).toBe('closed');
  });

  it('caps simultaneous voices and stops the oldest source', async () => {
    installAudioContext(FakeContext);
    const { backend, context } = loadedBackend();
    await settle();
    const url = SOUND_VARIANTS.woundLight[0]!;
    for (let i = 0; i < MAX_VOICES + 2; i += 1) backend.play('woundLight', url, 0);
    expect(context.sources).toHaveLength(MAX_VOICES + 2);
    expect(context.sources[0]?.stop).toHaveBeenCalledTimes(1);
    expect(context.sources[1]?.stop).toHaveBeenCalledTimes(1);
    expect(context.sources[2]?.stop).not.toHaveBeenCalled();
  });

  it('drops playback while the context is suspended and resumes on the next gesture', async () => {
    installAudioContext(FakeContext);
    const { backend, context } = loadedBackend();
    await settle();
    context.state = 'suspended';
    const url = SOUND_VARIANTS.clash[0]!;
    backend.play('clash', url, 0);
    expect(context.sources).toHaveLength(0);
    backend.unlock();
    expect(context.resume).toHaveBeenCalledTimes(2);
    expect(FakeContext.instances).toHaveLength(1);
    backend.play('clash', url, 0);
    expect(context.sources).toHaveLength(1);
  });

  it('mutes through the master gain, cancels voices, and restores the level', async () => {
    installAudioContext(FakeContext);
    const { backend, context } = loadedBackend();
    await settle();
    backend.play('clash', SOUND_VARIANTS.clash[0]!, 0);
    backend.setMuted(true);
    expect(context.gains[0]?.gain.value).toBe(0);
    expect(context.sources[0]?.stop).toHaveBeenCalledTimes(1);
    backend.setMuted(false);
    expect(context.gains[0]?.gain.value).toBeCloseTo(0.9);
  });

  it('skips failed assets, warns once, and continues loading the rest', async () => {
    installAudioContext(FakeContext);
    const failed = SOUND_VARIANTS.woundLight[0]!;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === failed) throw new Error('offline');
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const backend = createWebAudioBackend();
    backend.unlock();
    await settle();
    const context = FakeContext.instances[0]!;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(context.decodeAudioData).toHaveBeenCalledTimes(TOTAL_VARIANTS - 1);
    backend.play('woundLight', failed, 0);
    expect(context.sources).toHaveLength(0);
    backend.play('woundLight', SOUND_VARIANTS.woundLight[1]!, 0);
    expect(context.sources).toHaveLength(1);
    backend.unlock(); // loading starts once
    expect(fetchMock).toHaveBeenCalledTimes(TOTAL_VARIANTS);
  });

  it('treats a non-OK asset response as a failed load and survives a throwing constructor', async () => {
    installAudioContext(FakeContext);
    vi.stubGlobal('fetch', mockFetch(false));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const backend = createWebAudioBackend();
    backend.unlock();
    await settle();
    expect(FakeContext.instances[0]?.decodeAudioData).not.toHaveBeenCalled();
    backend.dispose();

    installAudioContext(
      class {
        constructor() {
          throw new Error('no audio device');
        }
      },
    );
    const broken = createWebAudioBackend();
    expect(() => broken.unlock()).not.toThrow();
  });
});
