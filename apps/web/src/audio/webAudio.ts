import type { SoundKind } from './cues';
import { MASTER_GAIN, MAX_VOICES, SOUND_GAIN, SOUND_VARIANTS } from './manifest';

/** Minimal audio surface the gameplay sound player needs. */
export interface SoundBackend {
  /** Create/resume output and start loading assets. Must run from a user gesture. */
  unlock(): void;
  /** Schedule one already-decoded sound relative to now. Drops if not ready. */
  play(kind: SoundKind, url: string, delayMs: number): void;
  /** Stop active sounds and discard scheduled starts. */
  cancel(): void;
  setMuted(muted: boolean): void;
  dispose(): void;
}

type AudioContextConstructor = typeof AudioContext;

function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as typeof window & { webkitAudioContext?: AudioContextConstructor };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  return typeof Ctor === 'function' ? Ctor : null;
}

/**
 * Web Audio backend. The context is created lazily inside a user gesture so
 * autoplay policy never blocks gameplay; scheduling uses the audio clock and
 * a small voice pool so effect tails may overlap consecutive frames.
 */
export function createWebAudioBackend(): SoundBackend {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let muted = false;
  let loadingStarted = false;
  const kindGains = new Map<SoundKind, GainNode>();
  const buffers = new Map<string, AudioBuffer>();
  const loading = new Set<string>();
  const sources = new Set<AudioBufferSourceNode>();
  const warned = new Set<string>();

  const loadBuffers = (ctx: AudioContext): void => {
    if (loadingStarted) return;
    loadingStarted = true;
    for (const urls of Object.values(SOUND_VARIANTS)) {
      for (const url of urls) {
        if (buffers.has(url) || loading.has(url)) continue;
        loading.add(url);
        void fetch(url)
          .then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.arrayBuffer();
          })
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            if (context !== ctx) return;
            buffers.set(url, buffer);
          })
          .catch(() => {
            if (!warned.has(url) && typeof console !== 'undefined') {
              warned.add(url);
              console.warn('Combat sound could not be loaded', url);
            }
          })
          .finally(() => {
            loading.delete(url);
          });
      }
    }
  };

  const stopSource = (source: AudioBufferSourceNode): void => {
    try {
      source.stop();
    } catch {
      // Already stopped or ended; nothing to cancel.
    }
  };

  const cancel = (): void => {
    for (const source of sources) stopSource(source);
    sources.clear();
  };

  return {
    unlock() {
      if (!context) {
        const Ctor = audioContextConstructor();
        if (!Ctor) return;
        try {
          context = new Ctor();
        } catch {
          context = null;
          return;
        }
        master = context.createGain();
        master.gain.value = muted ? 0 : MASTER_GAIN;
        master.connect(context.destination);
        for (const kind of Object.keys(SOUND_VARIANTS) as SoundKind[]) {
          const gain = context.createGain();
          gain.gain.value = SOUND_GAIN[kind];
          gain.connect(master);
          kindGains.set(kind, gain);
        }
        loadBuffers(context);
      }
      if (context.state === 'suspended') {
        void context.resume().catch(() => undefined);
      }
    },

    play(kind, url, delayMs) {
      const ctx = context;
      const output = kindGains.get(kind);
      const buffer = buffers.get(url);
      if (!ctx || !output || !buffer || ctx.state !== 'running') return;

      while (sources.size >= MAX_VOICES) {
        const oldest = sources.values().next().value;
        if (!oldest) break;
        sources.delete(oldest);
        stopSource(oldest);
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(output);
      sources.add(source);
      source.onended = () => {
        sources.delete(source);
      };
      try {
        source.start(ctx.currentTime + Math.max(0, delayMs) / 1000);
      } catch {
        sources.delete(source);
        source.disconnect();
      }
    },

    cancel,

    setMuted(next) {
      muted = next;
      if (muted) cancel();
      if (context && master) {
        master.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, context.currentTime);
      }
    },

    dispose() {
      cancel();
      kindGains.clear();
      buffers.clear();
      master = null;
      const ctx = context;
      context = null;
      loadingStarted = false;
      loading.clear();
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
    },
  };
}
