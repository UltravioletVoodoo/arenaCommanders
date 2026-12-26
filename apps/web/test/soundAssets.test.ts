import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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

describe('combat audio assets', () => {
  const expected = [
    ...Array.from({ length: 6 }, (_, i) => `clash-${i + 1}.wav`),
    ...Array.from({ length: 8 }, (_, i) => `grunt-${i + 1}.wav`),
  ];

  it('bundles exactly the six clashes and eight grunts as WAV files', () => {
    const urls = [...SOUND_VARIANTS.clash, ...SOUND_VARIANTS.grunt];
    expect(urls).toHaveLength(14);
    expect(urls.map((url) => url.split('/').pop()).sort()).toEqual([...expected].sort());
  });

  for (const name of expected) {
    it(`${name} starts promptly and has only a short natural tail`, () => {
      // Tests may run with either the repository root or apps/web as cwd.
      const appRelative = `${process.cwd()}/apps/web/src/assets/audio/${name}`;
      const packageRelative = `${process.cwd()}/src/assets/audio/${name}`;
      const path = existsSync(appRelative) ? appRelative : packageRelative;
      const wav = readWav(path);
      const duration = wav.sampleCount / wav.sampleRate;
      expect(wav.peak).toBeGreaterThan(500);
      expect(duration).toBeGreaterThan(0.08);
      expect(duration).toBeLessThan(4);
      expect(wav.firstAudibleFrame).toBeGreaterThanOrEqual(0);
      expect(wav.lastAudibleFrame).toBeGreaterThan(wav.firstAudibleFrame);

      const leadingSeconds = wav.firstAudibleFrame / wav.sampleRate;
      const trailingSeconds = (wav.sampleCount - 1 - wav.lastAudibleFrame) / wav.sampleRate;
      expect(leadingSeconds).toBeLessThanOrEqual(0.015);
      expect(trailingSeconds).toBeLessThanOrEqual(0.04);
    });
  }
});
