# Design: BookReading web app

This app follows the ADR-0007 design floor (WCAG 2.2 AA quality floor, version 1.0.0). The floor
check is `design-floor.json` in this folder; the reusable CI job runs it on every pull request.
A passing check is not a WCAG 2.2 AA conformance claim: the manual rows (contrast over images,
meaningful names, Latin passages inside Thai pages, states, keyboard operation) are signed off by hand.

## Identity (2026-12-11): ink wash

Chinese web novels for Thai readers: deep jade and vermilion on a pale green-grey rice paper, serif Thai
headings, and a small red seal beside page titles. It replaces the blue-to-purple look the app shared with
other sites.

- **Fonts** (`src/app/fonts.ts` on `<html>`, files in `public/fonts`, no runtime font CDN): Noto Serif Thai 600/700 for `h1`-`h3` (`--font-serif`), Noto Sans Thai for
  text (`--font-sans`). Inter and Sarabun stay loaded only for the reader's own font choice.
- **Palette.** `tailwind.config.js` re-points the hues the pages already use: `blue` to **jade**, `purple` and
  `indigo` to **ink teal**, `gray` to a green-grey **ink**, and adds **vermilion** (`vermilion-*`, seal and hero
  accent). Every step was solved to the relative luminance of the Tailwind step it replaces, so every
  text/background pair keeps the contrast it had (for example jade-600 on white 5.2:1, ink-500 on white 4.8:1,
  vermilion-700 on white 6.5:1, vermilion-400 on ink-900 6.4:1).

| Step | jade (was blue) | ink teal (was purple) | ink (was gray) | vermilion |
|---|---|---|---|---|
| 50 | `#e8f9f2` | `#ebfafb` | `#f7fbf8` | `#fef2ef` |
| 100 | `#cef0e2` | `#d3f2f4` | `#f1f5f2` | `#fee3dc` |
| 300 | `#8acfb4` | `#8fced1` | `#d1d6d2` | `#ffa592` |
| 400 | `#58b393` | `#5aacb0` | `#9fa4a0` | `#e0826e` |
| 600 | `#127c5e` | `#1a767a` | `#515552` | `#d03c1e` |
| 700 | `#06694f` | `#0f6367` | `#3d413e` | `#b22b0f` |
| 900 | `#174838` | `#174346` | `#151916` | `#792515` |

- **Tokens** (`src/styles/app-theme.css`, names from the vendored floor `tokens.css`, which is not edited):

| Token | Light | Dark (`data-theme="dark"`) |
|---|---|---|
| `--color-bg` / `--color-surface` | `#ffffff` / `#f7fbf8` | `#151916` / `#262926` |
| `--color-fg` / `--color-fg-muted` | `#151916` / `#515552` | `#ffffff` / `#d1d6d2` |
| `--color-accent` / `--color-focus` | `#127c5e` | `#58b393` |
| `--color-border` / `--color-border-strong` | `#d1d6d2` / `#6e736f` | `#515552` / `#6e736f` |
| `--color-brand-from` / `--color-brand-to` | `#06694f` / `#0e5357` (white text 6.7-8.6:1) | same |
| `--color-seal` | `#b22b0f` | same |

- **Rice paper:** `body` has `.rice-paper` (globals.css): `#f1f5f2` (dark `#151916`) with a faint SVG fibre
  grain at 5% (dark 3.5%). The landing page lets it show between white sheets; feature cards are square
  sheets with a jade top rule instead of soft shadows.
- **Signature:** `.seal-title` puts a small vermilion chop (drawn in CSS, decorative, hidden in forced colours)
  after the `h1` of the landing, about, contact, privacy, terms, login, register and error pages.

## Round 2 (2026-12-11): a novel, not a SaaS page

The reviewer found the landing still a SaaS page in new colours (six icon boxes, a browser-window sample). The
public pages now read like a Chinese web novel; all copy, anchors and routes are unchanged.

- **The page is an unrolled hanging scroll:** the nav sits on a wooden top rod, the footer hangs from the bottom
  rod (CSS gradients with round knobs).
- **Hero:** mist and an ink-wash range of three hill layers (inline SVG, 5-12% ink, faded top and bottom), a
  vertical line of the sample's own Chinese (望着远处的云海, `writing-mode: vertical-rl`, decorative) with a seal
  under it on wide screens, the title up to 60px, a red seal button and an ink outline button.
- **The translation sample is a mounted scroll:** rods top and bottom, a silk border, paper ruled in faint
  columns. The traffic-light window bar and the blurred glow are gone.
- **Chapter heads:** each section opens with a vertical vermilion seal label (卷一 to 卷四), the serif title and a
  tapered brush stroke. Chinese numerals (一 to 六) also number the features, steps and FAQ (all aria-hidden).
- **Features** are a novel's table of contents inside a double-ruled page frame (版框), two columns split by a
  gutter rule on wide screens. **Steps** are page columns split by vertical rules, each under a red seal numeral
  with its digit. **Plans** are thread-bound volumes (a spine with white threads, a stitch line, a title slip);
  the popular one is bound in jade and stamped with a seal. **FAQ** entries are margin notes between ink rules.
- **Closing band:** the range at dusk with a red sun; white text 13:1 or more.
- **Fonts:** Noto Serif SC 700 (a 3 KB subset of only the landing's glyphs, not preloaded) for the
  Chinese glyphs via `--font-cjk`.
- **About, contact, privacy, terms:** `main.novel-sheet` is a book page in a double-ruled frame with a vermilion
  mark on the top rule; links in its text are underlined.
- Contrast: vermilion-700 `#b22b0f` on the paper 6.0:1, white on it 6.5:1; `#e0826e` on ink 6.4:1; jade-700 on
  the sheet 6.6:1; text keeps the ink scale. The signed-in `/app` pages are unchanged.

**Dark mode: yes.** The toggle in `ThemeProvider` sets `data-theme` and the `dark` class on `<html>` (default
from `prefers-color-scheme`). Tailwind `dark:` variants respond to either.

Tailwind is v3. The floor's `tailwind/v3.config.snippet.js` is merged for colours and font families; its
`borderRadius` and `boxShadow` keys are not merged. Text sizes keep Tailwind's sizes and take Thai
line-heights from the tokens (body 1.7, headings 1.35).

## Routes covered by the floor check

`/`, `/about`, `/contact`, `/login`, `/register`, `/privacy`, `/terms`, and a 404 check at
`/no-such-page/`. Widths: 320, 375, 390, 768, 1440. The `/app/*` pages redirect to `/login` without
a local login flag, and `/admin/review` is for moderators (role-gated in the page). Neither is in the
public route list; they need a signed-in session to check.

## Waivers

None. Rules `contrast`, `skip-link`, `focus-visible`, `focus-not-obscured` and `keyboard-trap` cannot
be waived on this public app.
