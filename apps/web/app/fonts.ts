import localFont from 'next/font/local';

/*
 * Self-hosted fonts (all SIL OFL 1.1, from @fontsource; licences next to the
 * files). next/font/local can't split one family across subsets, so each
 * family is two faces: latin, and latin-ext for the naira sign (U+20A6).
 * globals.css stacks them, and the browser takes each glyph from the first
 * face whose unicode-range covers it. No network access at build time.
 *
 * next/font needs literal options, so the ranges are repeated per call.
 */

export const sansLatin = localFont({
  src: [
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
  variable: '--font-sans-latin',
  display: 'swap',
  adjustFontFallback: false,
});

export const sansExt = localFont({
  src: [
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-ext-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-ext-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-ext-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/ibm-plex-sans/ibm-plex-sans-latin-ext-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' }],
  variable: '--font-sans-ext',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
});

export const monoLatin = localFont({
  src: [
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-600-normal.woff2', weight: '600', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
  variable: '--font-mono-latin',
  display: 'swap',
  adjustFontFallback: false,
});

export const monoExt = localFont({
  src: [
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-ext-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-ext-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-mono/ibm-plex-mono-latin-ext-600-normal.woff2', weight: '600', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' }],
  variable: '--font-mono-ext',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
});

export const moneyLatin = localFont({
  src: [
    { path: './fonts/montserrat/montserrat-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/montserrat/montserrat-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/montserrat/montserrat-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
  variable: '--font-money-latin',
  display: 'swap',
  adjustFontFallback: false,
});

export const moneyExt = localFont({
  src: [
    { path: './fonts/montserrat/montserrat-latin-ext-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/montserrat/montserrat-latin-ext-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/montserrat/montserrat-latin-ext-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' }],
  variable: '--font-money-ext',
  display: 'swap',
  adjustFontFallback: false,
  preload: false,
});

export const fontVariables = [sansLatin, sansExt, monoLatin, monoExt, moneyLatin, moneyExt].map((f) => f.variable).join(' ');
