import snd_clash_1 from '../assets/audio/clash-1.wav?url';
import snd_clash_2 from '../assets/audio/clash-2.wav?url';
import snd_clash_3 from '../assets/audio/clash-3.wav?url';
import snd_clash_4 from '../assets/audio/clash-4.wav?url';
import snd_clash_5 from '../assets/audio/clash-5.wav?url';
import snd_clash_6 from '../assets/audio/clash-6.wav?url';
import snd_death_1 from '../assets/audio/death-1.wav?url';
import snd_death_2 from '../assets/audio/death-2.wav?url';
import snd_death_3 from '../assets/audio/death-3.wav?url';
import snd_death_4 from '../assets/audio/death-4.wav?url';
import snd_death_5 from '../assets/audio/death-5.wav?url';
import snd_dodge_1 from '../assets/audio/dodge-1.wav?url';
import snd_dodge_2 from '../assets/audio/dodge-2.wav?url';
import snd_dodge_3 from '../assets/audio/dodge-3.wav?url';
import snd_dodge_4 from '../assets/audio/dodge-4.wav?url';
import snd_dodge_5 from '../assets/audio/dodge-5.wav?url';
import snd_dodge_6 from '../assets/audio/dodge-6.wav?url';
import snd_dodge_7 from '../assets/audio/dodge-7.wav?url';
import snd_dodge_8 from '../assets/audio/dodge-8.wav?url';
import snd_footstep_1 from '../assets/audio/footstep-1.wav?url';
import snd_footstep_2 from '../assets/audio/footstep-2.wav?url';
import snd_footstep_3 from '../assets/audio/footstep-3.wav?url';
import snd_footstep_4 from '../assets/audio/footstep-4.wav?url';
import snd_footstep_5 from '../assets/audio/footstep-5.wav?url';
import snd_footstep_6 from '../assets/audio/footstep-6.wav?url';
import snd_footstep_8 from '../assets/audio/footstep-8.wav?url';
import snd_footstep_9 from '../assets/audio/footstep-9.wav?url';
import snd_footstep_10 from '../assets/audio/footstep-10.wav?url';
import snd_instantDeath_1 from '../assets/audio/instant-death.wav?url';
import snd_itemBreak_1 from '../assets/audio/item-break-1.wav?url';
import snd_itemBreak_2 from '../assets/audio/item-break-2.wav?url';
import snd_itemBreak_3 from '../assets/audio/item-break-3.wav?url';
import snd_itemBreak_4 from '../assets/audio/item-break-4.wav?url';
import snd_itemBreak_5 from '../assets/audio/item-break-5.wav?url';
import snd_itemBreak_6 from '../assets/audio/item-break-6.wav?url';
import snd_itemBreak_7 from '../assets/audio/item-break-7.wav?url';
import snd_itemBreak_8 from '../assets/audio/item-break-8.wav?url';
import snd_whoosh_1 from '../assets/audio/whoosh-1.wav?url';
import snd_whoosh_2 from '../assets/audio/whoosh-2.wav?url';
import snd_whoosh_3 from '../assets/audio/whoosh-3.wav?url';
import snd_whoosh_4 from '../assets/audio/whoosh-4.wav?url';
import snd_woundLight_1 from '../assets/audio/wound-light-1.wav?url';
import snd_woundLight_2 from '../assets/audio/wound-light-2.wav?url';
import snd_woundLight_3 from '../assets/audio/wound-light-3.wav?url';
import snd_woundLight_4 from '../assets/audio/wound-light-4.wav?url';
import snd_woundMedium_1 from '../assets/audio/wound-medium-1.wav?url';
import snd_woundMedium_2 from '../assets/audio/wound-medium-2.wav?url';
import snd_woundMedium_3 from '../assets/audio/wound-medium-3.wav?url';
import snd_woundMedium_4 from '../assets/audio/wound-medium-4.wav?url';
import snd_woundMedium_5 from '../assets/audio/wound-medium-5.wav?url';
import snd_woundMedium_6 from '../assets/audio/wound-medium-6.wav?url';
import snd_woundCritical_1 from '../assets/audio/wound-critical-1.wav?url';
import snd_woundCritical_2 from '../assets/audio/wound-critical-2.wav?url';
import snd_woundCritical_3 from '../assets/audio/wound-critical-3.wav?url';
import snd_woundCritical_4 from '../assets/audio/wound-critical-4.wav?url';
import type { SoundKind } from './cues';

/** Vite-fingerprinted combat sound variants, grouped by what they represent. */
export const SOUND_VARIANTS: Readonly<Record<SoundKind, readonly string[]>> = {
  clash: [snd_clash_1, snd_clash_2, snd_clash_3, snd_clash_4, snd_clash_5, snd_clash_6],
  death: [snd_death_1, snd_death_2, snd_death_3, snd_death_4, snd_death_5],
  dodge: [snd_dodge_1, snd_dodge_2, snd_dodge_3, snd_dodge_4, snd_dodge_5, snd_dodge_6, snd_dodge_7, snd_dodge_8],
  footstep: [snd_footstep_1, snd_footstep_2, snd_footstep_3, snd_footstep_4, snd_footstep_5, snd_footstep_6, snd_footstep_8, snd_footstep_9, snd_footstep_10],
  instantDeath: [snd_instantDeath_1],
  itemBreak: [snd_itemBreak_1, snd_itemBreak_2, snd_itemBreak_3, snd_itemBreak_4, snd_itemBreak_5, snd_itemBreak_6, snd_itemBreak_7, snd_itemBreak_8],
  whoosh: [snd_whoosh_1, snd_whoosh_2, snd_whoosh_3, snd_whoosh_4],
  woundLight: [snd_woundLight_1, snd_woundLight_2, snd_woundLight_3, snd_woundLight_4],
  woundMedium: [snd_woundMedium_1, snd_woundMedium_2, snd_woundMedium_3, snd_woundMedium_4, snd_woundMedium_5, snd_woundMedium_6],
  woundCritical: [snd_woundCritical_1, snd_woundCritical_2, snd_woundCritical_3, snd_woundCritical_4],
};

/** Per-kind output levels before the master gain. */
export const SOUND_GAIN: Readonly<Record<SoundKind, number>> = {
  clash: 0.85,
  death: 0.85,
  dodge: 0.6,
  footstep: 0.38,
  instantDeath: 0.9,
  itemBreak: 0.8,
  whoosh: 0.6,
  woundLight: 0.55,
  woundMedium: 0.75,
  woundCritical: 0.9,
};

export const MASTER_GAIN = 0.9;

/** Maximum number of simultaneously sounding effects; oldest voices yield. */
export const MAX_VOICES = 24;
