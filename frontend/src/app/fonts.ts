import { preload } from 'react-dom'
import './fonts.css'

// The font files are in public/fonts, their CSS in fonts.css. The classes set the --font-* variables.
// Font variables go on <html> (design-floor adoption step: next/font classes on html, not body, so
// the variables resolve at the root). Noto Sans Thai is the default Thai face (thai-font rule);
// Sarabun stays loaded only for the reader's own font choice.
export const inter = {
  variable: 'ff-inter',
  preload: ['/fonts/inter-latin.b7d69baf.woff2'],
}

export const sarabun = {
  variable: 'ff-sarabun',
  preload: [
    '/fonts/sarabun-300-thai.7a7ca399.woff2',
    '/fonts/sarabun-700-latin.39d46826.woff2',
    '/fonts/sarabun-600-latin.1aca7e26.woff2',
    '/fonts/sarabun-400-latin.52234755.woff2',
    '/fonts/sarabun-600-thai.09046cbb.woff2',
    '/fonts/sarabun-400-thai.445226dc.woff2',
    '/fonts/sarabun-300-latin.72cf1e9b.woff2',
    '/fonts/sarabun-700-thai.e811afb6.woff2',
  ],
}

export const notoSansThai = {
  variable: 'ff-noto',
  preload: [
    '/fonts/noto-sans-thai-latin.65739977.woff2',
    '/fonts/noto-sans-thai-thai.0558c764.woff2',
  ],
}

// Headings (ink-wash identity, frontend/DESIGN.md).
export const notoSerifThai = {
  variable: 'ff-serif-thai',
  preload: [
    '/fonts/noto-serif-thai-latin.5649e053.woff2',
    '/fonts/noto-serif-thai-thai.83e2d843.woff2',
  ],
}

// The few decorative Chinese glyphs on the landing page. Not preloaded: only that page uses them.
export const notoSerifSC = {
  variable: 'ff-serif-sc',
  preload: [],
}

/** Asks for the main files before the CSS is read. Call it in the layout with the fonts the page uses. */
export function preloadFonts(...fonts: { readonly preload: readonly string[] }[]) {
  for (const href of fonts.flatMap((font) => font.preload)) {
    preload(href, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  }
}
