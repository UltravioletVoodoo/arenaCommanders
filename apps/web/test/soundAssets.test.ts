import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CUE_TIMING, INSTANT_DEATH_AUDIO_MS } from '../src/animation/cues';
import { SOUND_VARIANTS } from '../src/audio/manifest';

interface WavInfo {
  readonly sampleRate: number;
  readonly channels: number;
  readonly sampleCount: number;
  readonly peak: number;
  readonly firstAudibleFrame: number;
  readonly lastAudibleFrame: number;
}

/** Read the little-endian 16-bit PCM files the combat audio manifest uses. */
function readWav(path: string): WavInfo {
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number): string =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
  expect(tag(0)).toBe('RIFF');
  expect(tag(8)).toBe('WAVE');

  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataOffset = -1;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  expect(bits).toBe(16);
  expect(channels).toBeGreaterThan(0);
  expect(sampleRate).toBeGreaterThan(0);
  expect(dataOffset).toBeGreaterThan(0);

  const sampleCount = dataSize / 2;
  const samples = new Int16Array(sampleCount);
  let peak = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.abs(view.getInt16(dataOffset + i * 2, true));
    samples[i] = sample;
    peak = Math.max(peak, sample);
  }
  // Match the asset-preparation thresholds: onset at -50 dB relative to peak,
  // final audible decay at -60 dB.
  const leadThreshold = Math.max(1, peak * 10 ** (-50 / 20));
  const tailThreshold = Math.max(1, peak * 10 ** (-60 / 20));
  let first = -1;
  let last = -1;
  for (let i = 0; i < sampleCount; i += 1) {
    if (samples[i]! >= leadThreshold) {
      first = i;
      break;
    }
  }
  for (let i = sampleCount - 1; i >= 0; i -= 1) {
    if (samples[i]! >= tailThreshold) {
      last = i;
      break;
    }
  }
  return {
    sampleRate,
    channels,
    sampleCount: sampleCount / channels,
    peak,
    firstAudibleFrame: Math.floor(first / channels),
    lastAudibleFrame: Math.floor(last / channels),
  };
}

function assetPath(name: string): string {
  // Tests may run with either the repository root or apps/web as cwd.
  const appRelative = `${process.cwd()}/apps/web/src/assets/audio/${name}`;
  const packageRelative = `${process.cwd()}/src/assets/audio/${name}`;
  return existsSync(appRelative) ? appRelative : packageRelative;
}

describe('combat audio assets', () => {
  const expected = [
    ...Array.from({ length: 6 }, (_, i) => `clash-${i + 1}.wav`),
    ...Array.from({ length: 5 }, (_, i) => `death-${i + 1}.wav`),
    ...Array.from({ length: 8 }, (_, i) => `dodge-${i + 1}.wav`),
    ...[1, 2, 3, 4, 5, 6, 8, 9, 10].map((i) => `footstep-${i}.wav`),
    'instant-death.wav',
    ...Array.from({ length: 8 }, (_, i) => `item-break-${i + 1}.wav`),
    ...Array.from({ length: 4 }, (_, i) => `whoosh-${i + 1}.wav`),
    ...Array.from({ length: 4 }, (_, i) => `wound-light-${i + 1}.wav`),
    ...Array.from({ length: 6 }, (_, i) => `wound-medium-${i + 1}.wav`),
    ...Array.from({ length: 4 }, (_, i) => `wound-critical-${i + 1}.wav`),
  ];

  it('bundles exactly the clash, death, dodge, footstep, instant-death, item-break, whoosh and wound sets', () => {
    const urls = Object.values(SOUND_VARIANTS).flat();
    expect(urls).toHaveLength(55);
    expect(urls.map((url) => url.split('/').pop()).sort()).toEqual([...expected].sort());
    expect(SOUND_VARIANTS.clash).toHaveLength(6);
    expect(SOUND_VARIANTS.death).toHaveLength(5);
    expect(SOUND_VARIANTS.dodge).toHaveLength(8);
    expect(SOUND_VARIANTS.footstep).toHaveLength(9);
    expect(SOUND_VARIANTS.instantDeath).toHaveLength(1);
    expect(SOUND_VARIANTS.itemBreak).toHaveLength(8);
    expect(SOUND_VARIANTS.whoosh).toHaveLength(4);
    expect(SOUND_VARIANTS.woundLight).toHaveLength(4);
    expect(SOUND_VARIANTS.woundMedium).toHaveLength(6);
    expect(SOUND_VARIANTS.woundCritical).toHaveLength(4);
  });

  it('keeps the instant-death clip one second longer than the hit reaction so the fall lands on the final grunt', () => {
    const wav = readWav(assetPath('instant-death.wav'));
    const durationMs = (wav.sampleCount / wav.sampleRate) * 1000;
    expect(Math.abs(durationMs - INSTANT_DEATH_AUDIO_MS)).toBeLessThanOrEqual(2);
    expect(INSTANT_DEATH_AUDIO_MS - CUE_TIMING.instantDeath).toBe(1000);
  });

  for (const name of expected) {
    it(`${name} starts promptly and has only a short natural tail`, () => {
      const wav = readWav(assetPath(name));
      const duration = wav.sampleCount / wav.sampleRate;
      expect(wav.peak).toBeGreaterThan(500);
      expect(duration).toBeGreaterThan(0.08);
      expect(duration).toBeLessThan(name === 'instant-death.wav' ? 6 : 4);
      expect(wav.firstAudibleFrame).toBeGreaterThanOrEqual(0);
      expect(wav.lastAudibleFrame).toBeGreaterThan(wav.firstAudibleFrame);

      const leadingSeconds = wav.firstAudibleFrame / wav.sampleRate;
      const trailingSeconds = (wav.sampleCount - 1 - wav.lastAudibleFrame) / wav.sampleRate;
      expect(leadingSeconds).toBeLessThanOrEqual(0.008);
      expect(trailingSeconds).toBeLessThanOrEqual(0.03);
    });
  }
});
