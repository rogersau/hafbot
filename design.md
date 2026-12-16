# HAF Bot Design System

This document defines the visual identity, tokens, typography, component patterns, and constraints for **HAF Bot** ("Helpful as F\*\*K"). The public home page (`src/landing/home-page.tsx`, `src/landing/styles.css`) is the canonical source of brand identity; all other surfaces (admin dashboard, documentation site, changelog, and utility pages) adapt this identity to their functional density.

---

## 1. Brand Identity & Aesthetic Direction

- **Theme**: **Tactical Command Deck / Phosphor Radar** — built for Discord gaming communities and staff operations.
- **Visual Character**: Deep midnight-navy canvases, crisp `1px` structural borders, electric periwinkle highlights, Discord blurple primary actions, and phosphor-mint live telemetry accents. Depth comes from tonal layering, subtle inner top highlights, and restrained glows rather than heavy drop shadows.
- **Brand Mark**: Circular `/logo.png` paired with uppercase **HAF BOT** in `Oxanium Variable` (`700`, `0.03em`–`0.05em` tracking).
  - Marketing header: `42×42px` logo with a subtle `-8deg` hover tilt; `15px` wordmark.
  - Marketing footer & admin sidebar: `30×30px` circular mark.
- **Voice & Copy**:
  - Direct, practical, and gaming-community native (no corporate jargon or hype).
  - Short, punchy display headlines (e.g., _"Less time running Discord. More time playing."_, _"One bot. Zero bot bloat."_).
  - Default locale is `en-AU` (Australian English spelling and date/currency formatting where applicable).

---

## 2. Color System

### 2.1 Brand Identity Palette (Home Page Anchor)

The home page establishes the dark-first brand palette using OKLCH and deep-navy hex values:

| Role                          | Token / Value                                   | Usage                                                             |
| ----------------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| **Canvas (Midnight)**         | `#070b12` → `#0a101d` → `#080c15`               | Page backdrop gradient (`105deg`) and dark base                   |
| **Surface / Panel**           | `oklch(0.16 0.02 262)` / `#101624` / `#0d131e`  | Cards, workspace previews, callout strips                         |
| **Frosted Header**            | `#090d15c9` (settled `#090d15f2`)               | Sticky navigation with `blur(14px) saturate(1.3)`                 |
| **Primary Ink**               | `oklch(0.97 0.008 255)` / `#f4f6fb`             | Headlines, primary text, active labels                            |
| **Muted Ink**                 | `oklch(0.74 0.02 262)`                          | Body copy, descriptions, secondary metadata                       |
| **Faint Ink**                 | `oklch(0.6 0.025 262)`                          | Trust badges, footnotes, tertiary labels                          |
| **Primary CTA (Blurple)**     | `#5865f2` (hover `#4752c4`, border `#7480ff`)   | Primary conversion buttons (`Add to Discord`, recommended CTA)    |
| **Brand Accent (Periwinkle)** | `oklch(0.8 0.11 265)` / `#aeb9ff` / `#92a0ef`   | Eyebrows, links, active borders, selection, focus rings           |
| **Accent Strong / Deep**      | `oklch(0.66 0.17 268)` / `oklch(0.52 0.16 272)` | Card glows, featured highlights (`rgb(114 137 251 / …)`)          |
| **Phosphor Signal**           | `oklch(0.88 0.16 168)`                          | Live pulse dots, radar field, checkmarks, positive/tip indicators |
| **Hairline Border**           | `oklch(0.3 0.03 264)` / `#313c51`               | Card frames, section dividers, ghost button outlines              |
| **Soft Border**               | `oklch(0.24 0.025 264)` / `#2b3548`             | Internal dividers, list separators, FAQ rows                      |

**Discord Console Preview Surfaces** (for authentic in-app mockups only):

- Server rail `#0e1118`, channel rail `#171b24`, message pane `#1d2029`, embed `#17191f`, embed left-bar `#5865f2` (or `#57f287` for welcome/LFG), success button `#248046`.

### 2.2 Semantic Tokens (Tailwind & Admin Dashboard)

Shared surfaces and the admin dashboard consume HSL triplet CSS custom properties defined in `src/admin/styles/tokens.css` and mapped in `tailwind.config.js` so Tailwind opacity modifiers work across both dark and light themes:

- **Core Surfaces**: `background`, `foreground`, `card`, `popover`, `raised`, `secondary`, `muted`, `border`, `input`, `ring`.
- **Brand & Interactive**: `primary` (`235 86% 65%`, Blurple), `accent` (Periwinkle in dark, deeper indigo in light), `accent-soft` (active nav fill).
- **Status Semantics**: `success` (phosphor-aligned green), `warning` (amber), `info` (sky), `destructive` (coral red), each paired with a `*-foreground` token.

**Selection & Focus**:

- Text selection: `#0b1019` ink on `#aeb9ff` background.
- Focus ring: `2px solid #aeb9ff` with `4px` offset on public pages; `2px solid hsl(var(--ring))` with `2px` offset in admin.

---

## 3. Typography

### 3.1 Font Families

| Role                    | Stack                                                                  | Package / Source               |
| ----------------------- | ---------------------------------------------------------------------- | ------------------------------ |
| **Display & Telemetry** | `"Oxanium Variable", ui-sans-serif, system-ui, sans-serif`             | `@fontsource-variable/oxanium` |
| **Body & UI**           | `"DM Sans", ui-sans-serif, system-ui, sans-serif`                      | `--font-sans` / `font-sans`    |
| **Monospace**           | `ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace` | Indices, IDs, code blocks      |

### 3.2 Type Scale & Treatment

- **Marketing Hero `h1`**: `Oxanium Variable`, `800 italic`, `clamp(46px, 5.6vw, 74px) / 0.98`, uppercase, `-0.05em` tracking, `text-wrap: balance`, subtle glow `0 0 28px rgb(114 137 251 / 0.16)`.
- **Marketing Section `h2`**: `Oxanium Variable`, `800 italic`, `clamp(34px, 4.2vw, 52px) / 1.02`, uppercase, `-0.04em` tracking, `text-wrap: balance`.
- **Eyebrows & Group Labels**: `Oxanium Variable`, `600`–`700`, `10px`–`10.5px`, uppercase, `0.12em`–`0.16em` tracking, periwinkle (`#92a0ef` / `hsl(var(--accent))`).
- **Marketing Nav & Buttons**: `Oxanium Variable`, `600`–`700`, `11px`–`12px`, `0.03em`–`0.06em` tracking.
- **Body Copy**: `DM Sans`, `16.5px / 1.68` for hero intros, `13px`–`15px / 1.55–1.7` for cards/prose, `text-wrap: pretty`, `text-rendering: optimizeLegibility`.
- **Numeric Data**: Use `font-variant-numeric: tabular-nums` for counts, prices, and table columns.
- **Admin Heading Rule**: Admin page titles (`1.625rem`, `600`, `-0.012em`) and body content use `DM Sans` for calm readability during long staff sessions. `Oxanium Variable` is strictly reserved for the brand mark, `.admin-eyebrow`, and sidebar group labels (enforced by lint).

---

## 4. Layout, Spacing & Radius

### 4.1 Containers & Breakpoints

- **Public Shell (`.landing-shell`)**: `width: min(1160px, calc(100% - 48px))`, centered (`calc(100% - 30px)` below `700px`).
- **Reading / Legal Pages**: `max-width: 65ch` (changelog `max-w-4xl`).
- **Admin Shell**: `14.5rem` sidebar (`4rem` collapsed) + fluid content with `28px` gutter (`20px` at `<=1023px`, `14px` at `<=640px`). Page max-widths by archetype:
  - Default: `1200px` · Settings: `1120px` · Workflow: `1280px` · Data: `1360px` · System: `1040px` · Overview: `1320px`.
- **Public Breakpoints**:
  - `<= 1020px`: Hero stacks to a single column.
  - `<= 950px`: Pricing grid and FAQ stack to a single column.
  - `<= 700px`: Static mobile header grid, ambient radar hidden for clarity/performance, full-width hero buttons, `44px` minimum touch targets.

### 4.2 Border Radius

- **Marketing / Public**: `6px`–`10px` for buttons and interactive controls (`10px` primary buttons, `8px` header CTA, `6px` badges/pills), `12px`–`14px` for major containers (cards, workspace panels, Discord console), `50%` for avatars and signal dots.
- **Admin Dashboard**: Derived from `--radius: 0.625rem` (`10px`) using Tailwind's scale (`rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`). Arbitrary pixel/rem radii (`rounded-[...]`) are forbidden.

---

## 5. Signature Brand Patterns & Components

### 5.1 Ambient Radar Field (`.signal-field`)

The home page's signature backdrop: a fixed, `pointer-events: none` phosphor-mint radar (`oklch(0.88 0.16 168)`) with concentric range rings, crosshairs, a `16s` linear conic sweep, and breathing target blips.

- **Usage**: Reserve for primary marketing/landing surfaces. Do not place behind dense data tables or admin forms (admin uses a single subtle top-right radial primary glow instead).
- **Fallback**: Hidden below `700px` (replaced by a lightweight radial gradient) and frozen when `prefers-reduced-motion: reduce` is active.

### 5.2 Live Signal Eyebrow

An uppercase `Oxanium Variable` eyebrow prefixed with a `7px` phosphor dot (`var(--phosphor)`) and an expanding `2.4s` ping ring. Use to anchor hero sections and major status/product callouts.

### 5.3 Sticky Frosted Navigation

`78px` min-height bar with `#090d15c9` background, `backdrop-filter: blur(14px) saturate(1.3)`, and a `1px` bottom border. Nav links animate an underline from the left on hover; the rightmost CTA uses the primary blurple button treatment.

### 5.4 Buttons

- **Primary (`.button-primary` / Admin `variant="default"`)**: Blurple fill (`#5865f2`), `#7480ff` border, white text. Marketing primary buttons add an inner top highlight (`inset 0 1px 0 #ffffff26`), a `-2px` hover lift, and a blurple glow shadow.
- **Secondary / Ghost (`.button-ghost` / Admin `outline`, `secondary`, `ghost`)**: Translucent dark surface (`color-mix(in oklab, var(--surface) 55%, transparent)`), `1px` `--line` border, accent-tinted border on hover.
- **Admin Rule**: Always use `Button` from `src/admin/components/ui/button.tsx` (supports `loading` and `success` states).

### 5.5 Cards, Featured States & Callouts

- **Standard Card**: `1px` border (`#313c51` / `hsl(var(--border))`), subtle top-down tonal sheen (`#10172680` over `#0d131ee8`), inner `1px` top highlight. Interactive cards lift `-4px` to `-6px` on hover.
- **Featured / Recommended Card**: Periwinkle border (`#8493e4`), elevated indigo sheen, animated conic border highlight (`plan-border-spin`), and a floating top-right pill (`#cdd5ff` → `#aeb9ff` gradient with `#0b1019` text).
- **Proof / Callout Strip**: `3px` left accent border (`var(--accent)`) on `--surface` background.

### 5.6 Disclosures & Lists

- Use native `<details>/<summary>` for FAQs and goal accordions with hairline bottom dividers, `Oxanium Variable` summary titles, and either a monospaced index (`01`, `02`) with `+/−` or a rotating chevron.
- Feature checklists use phosphor-mint (`var(--phosphor)`) `✓` markers.

### 5.7 Admin UI Primitives

All admin UI must compose the shared primitives in `src/admin/components/ui/` (`Alert`, `Badge`, `StatusDot`, `Button`, `Card`, `Checkbox`, `ColorInput`, `Command`, `ConfirmDialog`, `Dialog`, `DurationInput`, `EmptyState`, `InfoTooltip`, `Input`, `Label`, `Popover`, `PresetNumberInput`, `ResponsiveTable`, `Select`, `Switch`, `Table`, `Tabs`, `Textarea`, `TogglePref`, and icons from `ui/icons.tsx`).

---

## 6. Motion & Accessibility

- **Timing**: Snappy, tactile interactions — `140ms`–`250ms` using `ease` or `cubic-bezier(0.2, 0.7, 0.2, 1)`.
- **Progressive Enhancement**: Scroll-driven reveals (`.reveal`) and header settling use `@supports (animation-timeline: view())` / `scroll()` gated behind `@media (prefers-reduced-motion: no-preference)`.
- **Reduced Motion**: Every surface must honour `@media (prefers-reduced-motion: reduce)` by disabling ambient loops (radar sweep, blips, eyebrow pulse, conic border spin) and resetting `scroll-behavior: auto`.
- **Keyboard & Screen Readers**:
  - Include `<SkipLink />` (`src/accessibility/skip-link.tsx`) targeting `<main id={MAIN_CONTENT_ID} tabIndex={-1}>`.
  - Maintain visible `:focus-visible` outlines on all interactive elements.
  - Enforce `min-height: 44px` touch targets on mobile navigation, tabs, and action links.
  - Pair visual state with semantic attributes (`aria-selected`, `aria-pressed`, `aria-current="page"`, `role="status"`).
  - Provide `<noscript>` fallbacks for client-enhanced public controls (e.g., pricing currency/frequency toggles).

---

## 7. Cross-Surface Consistency & Enforcement

| Surface                       | Path                                     | Theme        | Display Font (`Oxanium`)                                | Backdrop & Density                               |
| ----------------------------- | ---------------------------------------- | ------------ | ------------------------------------------------------- | ------------------------------------------------ |
| **Home / Marketing**          | `src/landing/`                           | Dark only    | Hero `h1`, section `h2`, eyebrows, nav, CTAs            | Ambient radar field, spacious editorial rhythm   |
| **Docs Site**                 | `docs-site/.vitepress/theme/`            | Dark only    | Hero, `h1`/`h2`, sidebar groups, buttons, table headers | Subtle `36px` grid + radial glow, readable prose |
| **Admin Dashboard**           | `src/admin/`                             | Dark & Light | Brand mark, `.admin-eyebrow`, nav group labels only     | Clean operational shell, top-right primary glow  |
| **Legal / Utility / Appeals** | `src/routes/`, `src/moderation-appeals/` | Dark only    | Brand mark, `h1`/`h2`, nav                              | Radial top glow, focused `65ch` reading column   |

### Automated Guardrails

Run `pnpm lint` and `pnpm test` to verify design-system compliance:

1. **`custom/no-admin-palette-classes`** (`oxlint-plugin-custom.mjs`): Rejects raw Tailwind palette classes (e.g., `bg-slate-900`, `text-emerald-200`) and arbitrary color utilities (`bg-[#...]`) in `src/admin/`. Use semantic tokens from `src/admin/styles/tokens.css`.
2. **`custom/no-admin-adhoc-type-and-radius`** (`oxlint-plugin-custom.mjs`): Rejects `font-display` on admin content and arbitrary border radii (`rounded-[...]`) in `src/admin/`.
3. **`test/admin-design-system-contract.test.ts`**: Verifies `src/admin/styles.css` imports `tokens → components → shell → pages` in order, and that every color declared in `tailwind.config.js` has matching custom properties in both `html.dark` and `html.light`.
