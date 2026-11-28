# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** belo Copilot
**Generated:** 2026-11-27 23:23:52
**Category:** Fintech/Crypto
**Design Dials:** Variance 5/10 (Balanced / Modern) | Motion 5/10 (Standard) | Density 5/10 (Standard)

---

## Global Rules

### Color Palette

| Role | Hex | CSS Variable |
|------|-----|--------------|
| Primary | `#F59E0B` | `--color-primary` |
| On Primary | `#0F172A` | `--color-on-primary` |
| Secondary | `#FBBF24` | `--color-secondary` |
| On Secondary | `#0F172A` | `--color-on-secondary` |
| Accent/CTA | `#8B5CF6` | `--color-accent` |
| On Accent/CTA | `#000000` | `--color-on-accent` |
| Background | `#0F172A` | `--color-background` |
| Foreground | `#F8FAFC` | `--color-foreground` |
| Card | `#222735` | `--color-card` |
| Card Foreground | `#F8FAFC` | `--color-card-foreground` |
| Muted | `#272F42` | `--color-muted` |
| Muted Foreground | `#94A3B8` | `--color-muted-foreground` |
| Border | `#334155` | `--color-border` |
| Destructive | `#EF4444` | `--color-destructive` |
| On Destructive | `#000000` | `--color-on-destructive` |
| Ring | `#F59E0B` | `--color-ring` |

**Color Notes:** Gold trust + purple tech

### Typography

- **Heading Font:** IBM Plex Sans
- **Body Font:** IBM Plex Sans
- **Mood:** financial, trustworthy, professional, corporate, banking, serious
- **Google Fonts:** [IBM Plex Sans + IBM Plex Sans](https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;500;600;700&display=swap)

**CSS Import:**
```css
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;500;600;700&display=swap');
```

### Spacing Variables

*Density: 5/10 — Standard*

| Token | Value | Usage |
|-------|-------|-------|
| `--space-xs` | `4px` / `0.25rem` | Tight gaps |
| `--space-sm` | `8px` / `0.5rem` | Icon gaps, inline spacing |
| `--space-md` | `16px` / `1rem` | Standard padding |
| `--space-lg` | `24px` / `1.5rem` | Section padding |
| `--space-xl` | `32px` / `2rem` | Large gaps |
| `--space-2xl` | `48px` / `3rem` | Section margins |
| `--space-3xl` | `64px` / `4rem` | Hero padding |

### Shadow Depths

| Level | Value | Usage |
|-------|-------|-------|
| `--shadow-sm` | `0 1px 2px rgba(0,0,0,0.05)` | Subtle lift |
| `--shadow-md` | `0 4px 6px rgba(0,0,0,0.1)` | Cards, buttons |
| `--shadow-lg` | `0 10px 15px rgba(0,0,0,0.1)` | Modals, dropdowns |
| `--shadow-xl` | `0 20px 25px rgba(0,0,0,0.15)` | Hero images, featured cards |

---

## Component Specs

### Buttons

```css
/* Primary Button */
.btn-primary {
  background: #8B5CF6;
  color: #000000;
  padding: 12px 24px;
  border-radius: 8px;
  font-weight: 600;
  transition: all 200ms ease;
  cursor: pointer;
}

.btn-primary:hover {
  opacity: 0.9;
  transform: translateY(-1px);
}

/* Secondary Button */
.btn-secondary {
  background: transparent;
  color: #F59E0B;
  border: 2px solid #F59E0B;
  padding: 12px 24px;
  border-radius: 8px;
  font-weight: 600;
  transition: all 200ms ease;
  cursor: pointer;
}
```

### Cards

```css
.card {
  background: #0F172A;
  border-radius: 12px;
  padding: 24px;
  box-shadow: var(--shadow-md);
  transition: all 200ms ease;
  cursor: pointer;
}

.card:hover {
  box-shadow: var(--shadow-lg);
  transform: translateY(-2px);
}
```

### Inputs

```css
.input {
  padding: 12px 16px;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  font-size: 16px;
  transition: border-color 200ms ease;
}

.input:focus {
  border-color: #F59E0B;
  outline: none;
  box-shadow: 0 0 0 3px #F59E0B20;
}
```

### Modals

```css
.modal-overlay {
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(4px);
}

.modal {
  background: white;
  border-radius: 16px;
  padding: 32px;
  box-shadow: var(--shadow-xl);
  max-width: 500px;
  width: 90%;
}
```

---

## Style Guidelines

**Style:** Minimalism & Swiss Style

**Keywords:** Clean, simple, spacious, functional, white space, high contrast, geometric, sans-serif, grid-based, essential

**Best For:** Enterprise apps, dashboards, documentation sites, SaaS platforms, professional tools

**Key Effects:** Subtle hover (200-250ms), smooth transitions, sharp shadows if any, clear type hierarchy, fast loading

### Page Pattern

**Pattern Name:** Trust & Authority + Conversion

- **Conversion Strategy:** Security badges. Case studies. Transparent pricing. Low-friction form. Provide pause/stop and stop the logo carousel on focus, hover, and reduced motion. Previous/next controls provide the keyboard equivalent; pause offscreen/hidden and render a static logo set under reduced motion.
- **CTA Placement:** Contact Sales / Get Quote (primary) + Nav
- **Section Order:** Hero (mission/credibility) > Proof (logos, certs, stats) > Solution overview > Clear CTA path

---

## Motion

**Stagger List** (Standard) — Trigger: load or scroll | Duration: 300-450ms | Easing: `back.out(1.4)`

```js
gsap.from('.grid-item', { opacity: 0, scale: 0.92, y: 16, duration: 0.4, stagger: { each: 0.06, from: 'start', grid: 'auto' }, ease: 'back.out(1.4)' });
```

**Framework notes:** grid: 'auto' lets GSAP infer rows/columns from a CSS grid layout for a natural wave stagger; Use matchMedia('(prefers-reduced-motion: reduce)') to skip non-essential motion and render the final state immediately

- ✅ Combine with from: 'center' for a bento-grid layout to draw the eye inward first
- ❌ Don't use back.out on dense data tables; the overshoot reads as sloppy on informational UI
- ⚡ Group DOM writes; avoid interleaving layout reads (getBoundingClientRect) between staggered tweens

---

## Anti-Patterns (Do NOT Use)

- ❌ Playful design
- ❌ Unclear fees
- ❌ AI purple/pink gradients

### Additional Forbidden Patterns

- ❌ **Emojis as icons** — Use SVG icons (Heroicons, Lucide, Simple Icons)
- ❌ **Missing cursor:pointer** — All clickable elements must have cursor:pointer
- ❌ **Layout-shifting hovers** — Avoid scale transforms that shift layout
- ❌ **Low contrast text** — Maintain 4.5:1 minimum contrast ratio
- ❌ **Instant state changes** — Always use transitions (150-300ms)
- ❌ **Invisible focus states** — Focus states must be visible for a11y

---

## Pre-Delivery Checklist

Before delivering any UI code, verify:

- [ ] No emojis used as icons (use SVG instead)
- [ ] All icons from consistent icon set (Heroicons/Lucide)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Hover states with smooth transitions (150-300ms)
- [ ] Light mode: text contrast 4.5:1 minimum
- [ ] Focus states visible for keyboard navigation
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive: 375px, 768px, 1024px, 1440px
- [ ] No content hidden behind fixed navbars
- [ ] No horizontal scroll on mobile


---

## Belo Brand Override Tokens

> These tokens override the generic Fintech palette above so **belo Copilot** looks unmistakably like **belo** while meeting WCAG AA/AAA readability in both Light Mode and Dark Mode.

### Brand Semantic Palette (Dual Theme)

| Role | Light Mode | Dark Mode | CSS Variable | Usage |
|---|---|---|---|---|
| Background | `#F9F8FC` (Porcelain Tint) | `#0A0912` (Obsidian Violet) | `--background` | Main canvas backdrop |
| Foreground | `#11101C` | `#F6F5FC` | `--foreground` | Primary high-contrast body text |
| Card | `#FFFFFF` | `#131122` | `--card` | Elevated surfaces & balance cards |
| Card Foreground | `#11101C` | `#F6F5FC` | `--card-foreground` | Primary text inside cards |
| Primary (Belo Violet) | `#6C2BD9` | `#8B5CF6` | `--primary` | Primary CTAs, active tabs, brand mark |
| On Primary | `#FFFFFF` | `#0B0914` | `--primary-foreground` | High-contrast label on primary buttons |
| Secondary | `#EFEAFE` | `#211B3A` | `--secondary` | Subtle pill/badge/secondary action surface |
| On Secondary | `#3E158A` | `#E6DEFF` | `--secondary-foreground` | Text inside secondary badges/buttons |
| Muted | `#F1EFF8` | `#1B182E` | `--muted` | Sub-surfaces, table headers, tracks |
| Muted Foreground | `#524E6B` | `#B2ADD1` | `--muted-foreground` | Captions, explanations, timestamps (≥ 4.5:1) |
| Accent | `#E9E2FD` | `#29214A` | `--accent` | Hover highlights, active nav items |
| On Accent | `#2E1065` | `#F6F5FC` | `--accent-foreground` | Text on accent fills |
| Border / Input | `#E2DDF0` | `#2B2547` | `--border` / `--input` | Crisp 1px hairlines & inputs |
| Ring | `#6C2BD9` | `#A78BFA` | `--ring` | Keyboard focus indicator |
| Success (Approved / Yield) | `#10B981` | `#34D399` | `--success` | Approved tx, savings yield, passed policy |
| Warning (Human Approval) | `#D97706` | `#FBBF24` | `--warning` | Waiting for human confirmation / OTP |
| Destructive (Blocked) | `#DC2626` | `#F87171` | `--destructive` | Blocked by guardrail rule, limit exceeded |

### Typography & Numeric Discipline
- **UI Sans:** `IBM Plex Sans` (`300, 400, 500, 600, 700`)
- **Tabular / Code / MCP Inspector:** `IBM Plex Mono` (`400, 500, 600`)
- All monetary amounts, exchange rates, percentages, and rule caps MUST apply `font-variant-numeric: tabular-nums` (`.tabular-nums`).
- **Iconography:** Strictly SVG via `lucide-react`. Zero emojis as UI icons.

### Visual Direction Rules
- **Modo Simple (Default):** Airy bento layout, generous whitespace, calm Porcelain/Obsidian surfaces, flat borders over heavy blur/glows, zero trading charts or dense candlestick noise.
- **Apartado Pro:** Explicitly separated tab/mode with high-density mono tables, MCP JSON-RPC trace viewer, per-rail limit toggles (`CVU/CBU`, `Pix`, `belotag`, `Crypto`), and immutable audit log.


---

## v2 Visual World Upgrade (`impeccable` + `frontend-design`)

- **Typography:** `Plus Jakarta Sans` (UI & geometric display figures) + `JetBrains Mono` (tabular data, quote IDs, OTP, JSON-RPC traces).
- **3-Plane Material Hierarchy:**
  - Light: `#F4F3F8` canvas → `#ECEAF3` left desktop rail → `#FFFFFF` elevated `.surface-sheet` → `#EFEDF6` recessed `.surface-well`.
  - Dark: `#08070D` canvas → `#0D0C14` left desktop rail → `#12111B` elevated `.surface-sheet` → `#0A0910` recessed `.surface-well`.
- **Single Focal Monolith (`.belo-vault`):** Deep violet sculptural header card consolidating total USD balance, daily shield meter, and 4 currency balances via crisp white hairline dividers (`1px rgba(255,255,255,0.15)`), eliminating multi-card SaaS clutter.
- **Anti-Slop Discipline:** Zero nested rounded cards, zero ALL-CAPS eyebrows, zero badge confetti, borderless hairline ledgers directly on canvas, custom violet `::selection`, `caret-color`, and themed scrollbars.
