import axeLeft from './art/axe-left.png';
import axeRight from './art/axe-right.png';
import base from './art/base.png';
import bolasLeft from './art/bolas-left.png';
import bolasRight from './art/bolas-right.png';
import bow from './art/bow.png';
import chain from './art/chain.png';
import daggerLeft from './art/dagger-left.png';
import daggerRight from './art/dagger-right.png';
import gambeson from './art/gambeson.png';
import handLeft from './art/hand-left.png';
import handRight from './art/hand-right.png';
import katanaLeft from './art/katana-left.png';
import katanaRight from './art/katana-right.png';
import longswordLeft from './art/longsword-left.png';
import longswordRight from './art/longsword-right.png';
import plate from './art/plate.png';
import severedArmLeftMail from './art/severed-arm-left-mail.png';
import severedArmLeftNone from './art/severed-arm-left-none.png';
import severedArmLeftPlate from './art/severed-arm-left-plate.png';
import severedArmRightMail from './art/severed-arm-right-mail.png';
import severedArmRightNone from './art/severed-arm-right-none.png';
import severedArmRightPlate from './art/severed-arm-right-plate.png';
import severedBodyLeftGambeson from './art/severed-body-left-gambeson.png';
import severedBodyLeftMail from './art/severed-body-left-mail.png';
import severedBodyLeftNone from './art/severed-body-left-none.png';
import severedBodyLeftPlate from './art/severed-body-left-plate.png';
import severedBodyRightGambeson from './art/severed-body-right-gambeson.png';
import severedBodyRightMail from './art/severed-body-right-mail.png';
import severedBodyRightNone from './art/severed-body-right-none.png';
import severedBodyRightPlate from './art/severed-body-right-plate.png';
import shieldLeft from './art/shield-left.png';
import shieldRight from './art/shield-right.png';
import slingLeft from './art/sling-left.png';
import slingRight from './art/sling-right.png';
import spear from './art/spear.png';
import warhammer from './art/warhammer.png';

/** Every composited soldier layer, imported through Vite for hashed URLs. */
export const SOLDIER_ART = {
  base,
  gambeson,
  chain,
  plate,
  'severed-arm-left-mail': severedArmLeftMail,
  'severed-arm-left-none': severedArmLeftNone,
  'severed-arm-left-plate': severedArmLeftPlate,
  'severed-arm-right-mail': severedArmRightMail,
  'severed-arm-right-none': severedArmRightNone,
  'severed-arm-right-plate': severedArmRightPlate,
  'severed-body-left-gambeson': severedBodyLeftGambeson,
  'severed-body-left-mail': severedBodyLeftMail,
  'severed-body-left-none': severedBodyLeftNone,
  'severed-body-left-plate': severedBodyLeftPlate,
  'severed-body-right-gambeson': severedBodyRightGambeson,
  'severed-body-right-mail': severedBodyRightMail,
  'severed-body-right-none': severedBodyRightNone,
  'severed-body-right-plate': severedBodyRightPlate,
  'hand-left': handLeft,
  'hand-right': handRight,
  'axe-left': axeLeft,
  'axe-right': axeRight,
  'bolas-left': bolasLeft,
  'bolas-right': bolasRight,
  bow,
  'dagger-left': daggerLeft,
  'dagger-right': daggerRight,
  'katana-left': katanaLeft,
  'katana-right': katanaRight,
  'longsword-left': longswordLeft,
  'longsword-right': longswordRight,
  'shield-left': shieldLeft,
  'shield-right': shieldRight,
  'sling-left': slingLeft,
  'sling-right': slingRight,
  spear,
  warhammer,
} as const;

export type SoldierArtId = keyof typeof SOLDIER_ART;

let preloaded = false;

/** Warm the browser cache so adding or swapping a layer does not flicker. */
export function preloadSoldierArt(): void {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  for (const url of Object.values(SOLDIER_ART)) {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
  }
}
