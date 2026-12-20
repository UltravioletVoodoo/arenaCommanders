/**
 * Shared SVG paint and filters for the code-drawn soldier tokens. All ids are
 * prefixed `tk-` so they never collide with the board's `ac-` defs.
 */

/** Heraldic shield outline: width 88, gently arched top, pointed tip at +62. */
export const CREST_OUTER =
  'M -44 -52 Q 0 -60 44 -52 L 44 -10 C 44 22 26 44 0 62 C -26 44 -44 22 -44 -10 Z';

/** Inset field of the crest, leaving a metal border of roughly 6–7 units. */
export const CREST_INNER =
  'M -37 -45.5 Q 0 -52.6 37 -45.5 L 37 -11 C 37 17.6 21.6 36.4 0 51.4 C -21.6 36.4 -37 17.6 -37 -11 Z';

export function tokenDefsMarkup(): string {
  return `
    <!-- Owner metals: warm brass for Player 1, cool pewter/verdigris for Player 2. -->
    <linearGradient id="tk-metal-p1" x1="0.08" y1="0.04" x2="0.9" y2="0.96">
      <stop offset="0" stop-color="#f9e5b9"/>
      <stop offset="0.25" stop-color="#e1b66d"/>
      <stop offset="0.55" stop-color="#b37c36"/>
      <stop offset="0.82" stop-color="#7f4d1b"/>
      <stop offset="1" stop-color="#57320f"/>
    </linearGradient>
    <linearGradient id="tk-metal-p2" x1="0.08" y1="0.04" x2="0.9" y2="0.96">
      <stop offset="0" stop-color="#e6f2f0"/>
      <stop offset="0.28" stop-color="#adccca"/>
      <stop offset="0.58" stop-color="#6d9a9d"/>
      <stop offset="0.84" stop-color="#3c6b70"/>
      <stop offset="1" stop-color="#1f454a"/>
    </linearGradient>

    <!-- Enamel / lacquer fields. -->
    <radialGradient id="tk-field-p1" cx="0.34" cy="0.26" r="0.92">
      <stop offset="0" stop-color="#c3762c"/>
      <stop offset="0.42" stop-color="#904915"/>
      <stop offset="0.8" stop-color="#5c2b0a"/>
      <stop offset="1" stop-color="#371704"/>
    </radialGradient>
    <radialGradient id="tk-field-p2" cx="0.34" cy="0.26" r="0.92">
      <stop offset="0" stop-color="#3093a0"/>
      <stop offset="0.42" stop-color="#176571"/>
      <stop offset="0.8" stop-color="#0b3b44"/>
      <stop offset="1" stop-color="#052329"/>
    </radialGradient>

    <!-- Facing-pointer highlights. -->
    <linearGradient id="tk-pointer-p1" x1="0" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#fff5dc"/>
      <stop offset="0.5" stop-color="#f1d094"/>
      <stop offset="1" stop-color="#be863b"/>
    </linearGradient>
    <linearGradient id="tk-pointer-p2" x1="0" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#f3fbfa"/>
      <stop offset="0.5" stop-color="#cbe6e3"/>
      <stop offset="1" stop-color="#7bafb2"/>
    </linearGradient>

    <!-- Porcelain and miniature materials. -->
    <linearGradient id="tk-ivory" x1="0" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#fffaf0"/>
      <stop offset="0.55" stop-color="#f0e4cc"/>
      <stop offset="1" stop-color="#d6c3a0"/>
    </linearGradient>
    <linearGradient id="tk-steel" x1="0.05" y1="0" x2="0.95" y2="1">
      <stop offset="0" stop-color="#eef1ef"/>
      <stop offset="0.3" stop-color="#a6b0b1"/>
      <stop offset="0.68" stop-color="#5e6a70"/>
      <stop offset="1" stop-color="#2a3439"/>
    </linearGradient>
    <radialGradient id="tk-base-surface" cx="0.36" cy="0.3" r="0.85">
      <stop offset="0" stop-color="#504436"/>
      <stop offset="0.55" stop-color="#30271e"/>
      <stop offset="1" stop-color="#16110d"/>
    </radialGradient>
    <linearGradient id="tk-cloak-p1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#a3551a"/>
      <stop offset="1" stop-color="#4a2007"/>
    </linearGradient>
    <linearGradient id="tk-cloak-p2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1a7b87"/>
      <stop offset="1" stop-color="#073038"/>
    </linearGradient>
    <linearGradient id="tk-plume-p1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffd98c"/>
      <stop offset="0.55" stop-color="#df9237"/>
      <stop offset="1" stop-color="#9a5618"/>
    </linearGradient>
    <linearGradient id="tk-plume-p2" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#a4ebec"/>
      <stop offset="0.55" stop-color="#36a0aa"/>
      <stop offset="1" stop-color="#14616c"/>
    </linearGradient>
    <linearGradient id="tk-chip-bg" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#342b21"/>
      <stop offset="0.55" stop-color="#1f1812"/>
      <stop offset="1" stop-color="#0e0a07"/>
    </linearGradient>

    <!-- Cast shadows are soft and biased down-right, matching the board light. -->
    <filter id="tk-shadow" x="-40%" y="-40%" width="180%" height="190%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="4.5" stdDeviation="3.2" flood-color="#0a0603" flood-opacity="0.5"/>
      <feDropShadow dx="0" dy="1.2" stdDeviation="1" flood-color="#0a0603" flood-opacity="0.4"/>
    </filter>
    <filter id="tk-chip-shadow" x="-60%" y="-60%" width="220%" height="240%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" flood-color="#000000" flood-opacity="0.55"/>
    </filter>

    <clipPath id="tk-crest-clip">
      <path d="${CREST_INNER}"/>
    </clipPath>
  `;
}
