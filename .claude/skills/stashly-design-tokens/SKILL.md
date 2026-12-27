---
name: stashly-design-tokens
description: Load when a colour, corner radius, font, text size, shadow, surface, background or motion changes in Stashly, when restyling something or porting a mockup, when adding a token, or when checking light and dark mode. Load it together with stashly-ui-conventions.
metadata:
  clues: >-
    var(--* {oklch,oklab,hsl,hsla,rgb,rgba}(
  classes: >-
    {bg,text,border,ring,fill,stroke,from,to,via,outline,divide,shadow}-{primary,secondary,accent,muted,card,popover,foreground,background,destructive,on-destructive,input,ring,stashly,sidebar,chart,success,warning,white,black}*
    {bg,text,border,ring,fill,stroke,from,to,via,outline,divide,shadow}-{red,rose,orange,amber,yellow,lime,green,emerald,teal,cyan,sky,blue,indigo,violet,purple,fuchsia,pink,slate,gray,zinc,neutral,stone}-*
    rounded rounded-* shadow shadow-* font-{sans,mono,serif} --*: hex
---

# Stashly design tokens

Source of truth: `app/styles/globals.css`. Components use Tailwind token classes
(`bg-card`, `text-muted-foreground`, `rounded-md`). Use `var(--*)` only inside CSS
files, or when explicitly asked.

This skill holds the rules and the add-a-token procedure. Token values and per-component
specs are in `docs/Stashly Design System.md`; component structure (icons, dialogs, cards,
layering) is in `stashly-ui-conventions`. Don't copy values into this skill; link to the doc.

## Core rule
Never hardcode a color, font, text size, radius, shadow or background pattern.
If no token fits, stop and tell the owner with a one-line rationale. Don't invent a one-off.

## Theming
- Root attribute `data-theme` = `light` | `dark` | `system`. The `dark:` and `light:`
  variants are custom variants keyed on it (not a `.dark` class). There is no ThemeProvider.
- Dark is its own value set, not an inversion. Never branch on theme in a component;
  use tokens that switch automatically.

## Tokens
| Group | Tokens | Notes |
|---|---|---|
| Surfaces | `background`, `card`, `popover` (+ `-foreground`) | chrome (headers, toolbars, dialog top/bottom) = `bg-sidebar`; canvas = `bg-background` |
| Fill ramp | `muted` < `secondary` < `accent` < `border` < `input` | one step apart; structural separators (`border-b`/`border-t`) use `border-input`, not `border` |
| Brand | `primary` (indigo ~277), `primary-foreground`, `ring` | the only brand hue; `ring` is ink/paper |
| Status | `success`, `warning`, `info`, `rejected` (+ `-foreground`) | `destructive` + `-foreground` for tints; `on-destructive` for text on a SOLID destructive fill |
| Sidebar | `sidebar`, `-foreground`, `-primary`, `-accent`, `-border`, `-ring` | |
| Charts | `chart-1` … `chart-14` | greyscale ramp |
| Radius | `--radius` 0.75rem; `rounded-sm` 8px, `-md` 10px, `-lg` 12px, `-xl` 16px | see Rules, Shape |
| Font | `font-stashly` (Share Tech Mono, IBM Plex Sans Hebrew fallback) | applied globally via `*`; never `font-sans` / `font-mono` in components |
| Shadow | `shadow-stashly`, `shadow-md`, `shadow-sm`, `shadow-xs` | foreground-tinted; separate light/dark values |
| Spacing | `--spacing` 0.25rem, letter-spacing 0.01em | |
| Surface utilities | `surface-glass`, `surface-elevated`, `surface-inset` | pick by depth role |
| Pattern utilities | `bg-dots`, `bg-grid`, `bg-crosshatch`, `bg-noise`, `bg-glow`, `bg-preview-glow`, `bg-dots-sm`, `mask-fade-b` | driven by `--dot-*`, `--grid-*`, `--surface-noise` |
| Layout utilities | `gallery-grid/-columns/-river`, `content-auto`, `grid-cards-lg/md/sm`, `grid-mosaic`, `h-dialog-lg`, `scrollbar-none`, `clip-diagonal`, `clip-ridge-back/-front` | gallery vars: `--gallery-gap`, `--gallery-col`, `--row-h` |
| Motion | `animate-stashly-*` (use `motion-safe:`), `ease-gallery` | reduced motion must switch it off |
| Container widths | `gallery-label`, `gallery-header`, `header-compact`, `header-narrow`, `header-phone` | responsive thresholds for the headers; the `header-*` ones are read only by the unrendered `HeaderFilters` |
| Fixed, sign-in only | `dusk-1..3`, `ridge-back`, `ridge-front` | same in every theme; don't reuse elsewhere |

## Rules
1. **Shape (mandatory):** never `rounded-full` or any radius that makes a short
   element a pill (corner >= half the height). `<Badge>`, `<Checkbox>` and
   `<Switch shape="square">` are used as-is, with no shape/size/colour overrides.
   Chips, keys and counts of 20px or less use `rounded-[4px]`.
2. **Type:** `font-stashly` and the Stashly type scale only; `text-xs` is the smallest.
   No arbitrary sizes (`text-[10px]`). `globals.css` also defines `--text-2xs`; it is
   not part of the allowed scale (open question for the owner; Home's components use it).
3. **Contrast:** text on a fixed-colour background (e.g. `from-black/90`) uses literal
   `text-white` / `text-white/80`; theme tokens invert and break contrast there.
4. **Blur:** never `backdrop-blur` / `backdrop-filter` on an element with a
   `view-transition-name`. Blur an unnamed parent or sibling; the named element
   carries only a background (e.g. `bg-black/75`).
5. **Cards:** never a bare `<Card>`. Panel pattern:
   `border border-input rounded-md surface-glass bg-card p-0 overflow-hidden`.
   Tile pattern: `rounded-2xl border border-border/50 bg-card`. Don't mix both in one grid.
6. **Global base rule:** `*` applies `font-stashly`, `transition-colors duration-200`
   and `selection:bg-primary/50`. Check base classes don't override a new utility
   (font weight, transitions).
7. Icons only from `@/components/icons.tsx`. No circular avatars, even if the
   design draws them: only the owner can approve a round shape, in words.
   Add no controls that aren't in the spec.
8. Allowed hardcoded colours: `--md-ink-hue` in `.markdown-stage` and the Monaco
   Ink theme (`applyInkTheme`, `app/.client/monaco.ts`). Everything else is a token.
9. Never import from `app/components/options/` or `app/styles/option-*.css`.
   They are design scratch and are never committed.

## Translating a mockup
Translate, don't transcribe. `font-sans`/`font-mono` -> `font-stashly`; raw hex ->
nearest token; mockup shims -> `@/ui` primitives and `@/components/icons`. If a value
has no token, write "no token" in the spec; never fake one. Design sources
(artifact URL, HTML, Claude Design via DesignSync) are read through `design-intake`.

## Adding or changing a token
1. Check an existing token or utility doesn't already cover it.
2. A colour token lives in FIVE places in `globals.css`: the four value blocks
   (`[data-theme='light']`, system+light media, `[data-theme='dark']`, system+dark
   media) AND the `--color-*` mapping in `@theme inline`. Missing one block makes
   `system` mode drift from explicit light/dark.
3. Give it a dark value of its own and check contrast. Existing example: white on dark
   destructive reaches 4.01:1 and ink 4.92:1, so `--on-destructive` is ink in dark.
4. If this conflicts with a rule here or in `CLAUDE.md`, tell the owner and wait.
   Don't resolve it yourself, and don't edit `CLAUDE.md` unasked.
5. Update docs/skills if the convention changes (Development Workflow step 2). Mirror
   design-project changes through DesignSync so the two don't drift.
6. Before presenting a plan, list every file it touches or creates and justify each one.

## Verification (UI changes)
- Light AND dark mode, at phone (375/390px) and desktop widths.
- After CSS/Tailwind changes, hard-refresh (Ctrl+Shift+R) and verify in the live DOM.
  A newly introduced class can render before the stylesheet regenerates (Tailwind v4 + Vite).
- Prove a class resolves with `getComputedStyle` on a throwaway element at
  `http://localhost/auth/sign-in`; it loads the same stylesheet without a session.
- Big UI changes: list reusable pieces, missing data and a phased plan, and wait for
  approval before editing (CLAUDE.md "UI Verification").
- Never report UI as done until it has been seen rendering, and say what was and wasn't checked.

## Review checklist
- [ ] No hex/rgb/oklch literals; no `rounded-full`; no arbitrary sizes or shadows
- [ ] `font-stashly` and type scale only; nothing below `text-xs`
- [ ] Status colours only for status; `on-destructive` on solid destructive fills
- [ ] Separators use `border-input`; Card pattern followed
- [ ] No backdrop-filter on view-transition-named elements
- [ ] Checked in light and dark, phone and desktop
- [ ] Nothing imported from `options/`
