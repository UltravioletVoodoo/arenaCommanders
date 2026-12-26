import clash1 from '../assets/audio/clash-1.mp3?url';
import clash2 from '../assets/audio/clash-2.mp3?url';
import clash3 from '../assets/audio/clash-3.mp3?url';
import clash4 from '../assets/audio/clash-4.mp3?url';
import clash5 from '../assets/audio/clash-5.mp3?url';
import clash6 from '../assets/audio/clash-6.mp3?url';
import grunt1 from '../assets/audio/grunt-1.mp3?url';
import grunt2 from '../assets/audio/grunt-2.mp3?url';
import grunt3 from '../assets/audio/grunt-3.mp3?url';
import grunt4 from '../assets/audio/grunt-4.mp3?url';
import grunt5 from '../assets/audio/grunt-5.mp3?url';
import grunt6 from '../assets/audio/grunt-6.mp3?url';
import grunt7 from '../assets/audio/grunt-7.mp3?url';
import grunt8 from '../assets/audio/grunt-8.mp3?url';
import type { SoundKind } from './cues';

/** Vite-fingerprinted combat sound variants, grouped by what they represent. */
export const SOUND_VARIANTS: Readonly<Record<SoundKind, readonly string[]>> = {
  clash: [clash1, clash2, clash3, clash4, clash5, clash6],
  grunt: [grunt1, grunt2, grunt3, grunt4, grunt5, grunt6, grunt7, grunt8],
};

/** Per-kind output levels before the master gain. */
export const SOUND_GAIN: Readonly<Record<SoundKind, number>> = {
  clash: 0.85,
  grunt: 0.8,
};

export const MASTER_GAIN = 0.9;

/** Maximum number of simultaneously sounding effects; oldest voices yield. */
export const MAX_VOICES = 12;
