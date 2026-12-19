const floor = require('./src/styles/design-floor/tailwind/v3.config.snippet.js')

// Ink-wash identity (2026-12-11, frontend/DESIGN.md): the Tailwind hues the pages already use are
// re-pointed, step for step, to jade (blue), ink teal (purple, indigo) and a green-grey ink (gray).
// Each step keeps the relative luminance of the Tailwind step it replaces, so every text/background
// pair keeps the contrast ratio it had. Vermilion is new: the seal mark and one hero accent.
const jade = { 50: '#e8f9f2', 100: '#cef0e2', 200: '#b0e3cf', 300: '#8acfb4', 400: '#58b393', 500: '#289675', 600: '#127c5e', 700: '#06694f', 800: '#045640', 900: '#174838', 950: '#102d23' }
const inkTeal = { 50: '#ebfafb', 100: '#d3f2f4', 200: '#b7e5e8', 300: '#8fced1', 400: '#5aacb0', 500: '#2a8d92', 600: '#1a767a', 700: '#0f6367', 800: '#0e5357', 900: '#174346', 950: '#112b2c' }
const ink = { 50: '#f7fbf8', 100: '#f1f5f2', 200: '#e3e8e4', 300: '#d1d6d2', 400: '#9fa4a0', 500: '#6e736f', 600: '#515552', 700: '#3d413e', 800: '#262926', 900: '#151916', 950: '#050806' }
const vermilion = { 50: '#fef2ef', 100: '#fee3dc', 200: '#ffcbbf', 300: '#ffa592', 400: '#e0826e', 500: '#e65134', 600: '#d03c1e', 700: '#b22b0f', 800: '#981e03', 900: '#792515', 950: '#460901' }

// Thai floor (ADR-0007, FLOOR.md): every text size takes its line-height from the design-floor
// tokens instead of Tailwind's Latin defaults (body >= 1.6, headings >= 1.3). Sizes are unchanged.
const thaiBody = { lineHeight: 'var(--leading-thai)' }
const thaiHeading = { lineHeight: 'var(--leading-thai-heading)' }

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  // Keep the `.dark` class selector: a ['class', selector] pair would replace `.dark` with the
  // selector, and the settings page toggles the class directly. ThemeProvider also sets
  // data-theme on <html>, which is what the floor tokens read.
  darkMode: 'class',
  theme: {
    extend: {
      // Only the colour and font names from the floor snippet. Its borderRadius and boxShadow
      // keys would replace Tailwind's rounded-lg/shadow-lg for every page (visual change), so
      // they stay out until a deliberate restyle (see frontend/DESIGN.md "Tokens").
      colors: {
        ...floor.theme.extend.colors,
        // App tokens beyond the floor names (src/styles/app-theme.css).
        brand: { from: 'var(--color-brand-from)', to: 'var(--color-brand-to)' },
        'border-strong': 'var(--color-border-strong)',
        blue: jade,
        purple: inkTeal,
        indigo: inkTeal,
        gray: ink,
        jade,
        'ink-teal': inkTeal,
        vermilion,
      },
      fontFamily: { sans: floor.theme.extend.fontFamily.sans, serif: floor.theme.extend.fontFamily.serif },
      fontSize: {
        xs: ['0.75rem', thaiBody],
        sm: ['0.875rem', thaiBody],
        base: ['1rem', thaiBody],
        lg: ['1.125rem', thaiBody],
        xl: ['1.25rem', thaiBody],
        '2xl': ['1.5rem', thaiHeading],
        '3xl': ['1.875rem', thaiHeading],
        '4xl': ['2.25rem', thaiHeading],
        '5xl': ['3rem', thaiHeading],
        '6xl': ['3.75rem', thaiHeading],
        '7xl': ['4.5rem', thaiHeading],
        '8xl': ['6rem', thaiHeading],
        '9xl': ['8rem', thaiHeading],
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic':
          'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
    },
  },
  plugins: [],
}
