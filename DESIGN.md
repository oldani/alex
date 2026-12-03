---
version: alpha
name: Alex — Reef
description: >-
  Alex's interface: a calm, dark, blue-black workspace for running coding
  agents, built with Tailwind CSS v4. Flat panels sit flush and are
  divided by hairlines, corners are tight, and one blue marks focus and the main
  action.
colors:
  background: "#0a0f1d"
  foreground: "#e8edff"
  card: "#10172a"
  card-foreground: "#e8edff"
  popover: "#10172a"
  popover-foreground: "#e8edff"
  primary: "#3a68e8"
  primary-foreground: "#ffffff"
  secondary: "#161e35"
  secondary-foreground: "#e8edff"
  muted: "#161e35"
  muted-foreground: "#8391b9"
  accent: "#151c30"
  accent-foreground: "#e8edff"
  destructive: "#ff8a9a"
  border: "#161e35"
  input: "#566394"
  ring: "#5b8cff"
  sidebar: "#0c1222"
  sidebar-foreground: "#e8edff"
  sidebar-primary: "#3a68e8"
  sidebar-primary-foreground: "#ffffff"
  sidebar-accent: "#161d32"
  sidebar-accent-foreground: "#e8edff"
  sidebar-border: "#161e35"
  sidebar-ring: "#5b8cff"
  chart-1: "#5b8cff"
  chart-2: "#8aadff"
  chart-3: "#6ee7a8"
  chart-4: "#ffb86b"
  chart-5: "#ff8a9a"
  subtle-foreground: "#aeb8d8"
  faint: "#3d4870"
  link: "#8aadff"
  selection: "#172341"
  attention: "#ffb86b"
  attention-muted: "#2e292c"
  added: "#6ee7a8"
  added-muted: "#0f1b22"
  removed: "#ff8a9a"
  removed-muted: "#191521"
  modified: "#ffb86b"
  code: "#080c18"
  overlay: "rgba(3, 5, 12, 0.66)"
  floating-ring: "rgba(255, 255, 255, 0.08)"
  syntax-keyword: "#8aadff"
  syntax-string: "#9fdcb8"
  syntax-variable: "#ffc58f"
  syntax-comment: "#6c7aa3"
typography:
  display:
    fontFamily: Geist
    fontSize: 2.25rem
    fontWeight: 600
    lineHeight: 2.5rem
    letterSpacing: -0.025em
  display-mobile:
    fontFamily: Geist
    fontSize: 1.875rem
    fontWeight: 600
    lineHeight: 2.25rem
    letterSpacing: -0.025em
  title:
    fontFamily: Geist
    fontSize: 1rem
    fontWeight: 500
    lineHeight: 1
  heading:
    fontFamily: Geist
    fontSize: 0.875rem
    fontWeight: 600
    lineHeight: 1.25rem
  body-lg:
    fontFamily: Geist
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.5rem
  body:
    fontFamily: Geist
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
  caption:
    fontFamily: Geist
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1rem
  label:
    fontFamily: Geist
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.25rem
  label-sm:
    fontFamily: Geist
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1rem
  overline:
    fontFamily: Geist
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1rem
    letterSpacing: 0.05em
  shortcut:
    fontFamily: Geist
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1rem
    letterSpacing: 0.1em
  mono:
    fontFamily: Geist Mono
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1rem
    fontFeature: '"tnum" 1'
  code:
    fontFamily: Geist Mono
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1.25rem
rounded:
  none: 0rem
  sm: 0.15rem
  md: 0.2rem
  lg: 0.25rem
  xl: 0.35rem
  2xl: 0.45rem
  3xl: 0.55rem
  4xl: 0.65rem
  full: 9999px
spacing:
  unit: 0.25rem
  xs: 0.25rem
  sm: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  2xl: 2rem
  control-xs: 1.5rem
  control-sm: 1.75rem
  control: 2rem
  control-lg: 2.25rem
  badge: 1.25rem
  row: 2rem
  topbar: 3rem
  touch-target: 2.75rem
  sidebar-width: 16rem
  sidebar-width-mobile: 18rem
  panel-width: 22rem
  panel-min-width: 18rem
  panel-max-width: 56rem
  popover-width: 18rem
  model-picker-width: 20rem
  dialog-width: 32rem
  hero-max-width: 42rem
  composer-inset: 0.3125rem
  breakpoint-md: 48rem
motion:
  hover:
    duration: 150ms
    delay: 0ms
    timingFunction: ease
  press:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  tooltip:
    duration: 125ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  menu:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  dialog:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  sheet:
    duration: 500ms
    delay: 0ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  toast:
    duration: 400ms
    delay: 0ms
    timingFunction: ease
  collapse:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  first-load-enter:
    duration: 300ms
    delay: 50ms
    timingFunction: cubic-bezier(0.23, 1, 0.32, 1)
  icon-swap:
    duration: 300ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  reduced-motion-fade:
    duration: 200ms
    delay: 0ms
    timingFunction: ease
  pulse:
    duration: 2000ms
    delay: 0ms
    timingFunction: ease-in-out
  spin:
    duration: 1000ms
    delay: 0ms
    timingFunction: linear
components:
  body:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control}"
    padding: 0 0.75rem
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control}"
    padding: 0 0.75rem
  button-ghost:
    backgroundColor: "{colors.background}"
    textColor: "{colors.subtle-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control}"
    padding: 0 0.75rem
  button-ghost-hover:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
  button-sm:
    typography: "{typography.label}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control-sm}"
    padding: 0 0.625rem
  button-xs:
    typography: "{typography.label-sm}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control-xs}"
    padding: 0 0.5rem
  button-icon:
    backgroundColor: "{colors.background}"
    textColor: "{colors.subtle-foreground}"
    rounded: "{rounded.2xl}"
    size: "{spacing.control}"
  button-icon-xs:
    rounded: "{rounded.2xl}"
    size: "{spacing.control-xs}"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.2xl}"
    height: "{spacing.control}"
    padding: 0 0.625rem
  input-placeholder:
    backgroundColor: "{colors.card}"
    textColor: "{colors.muted-foreground}"
  composer:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.4xl}"
    padding: 1rem
  composer-footer:
    padding: "{spacing.composer-inset}"
  composer-button:
    rounded: "{rounded.xl}"
    size: "{spacing.control}"
  field-border:
    backgroundColor: "{colors.input}"
  badge:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.subtle-foreground}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.2xl}"
    height: "{spacing.badge}"
    padding: 0 0.5rem
  badge-attention:
    backgroundColor: "{colors.attention-muted}"
    textColor: "{colors.attention}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.2xl}"
    height: "{spacing.badge}"
  kbd:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.lg}"
    height: "{spacing.badge}"
    padding: 0 0.25rem
  popover:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.3xl}"
    width: "{spacing.popover-width}"
    padding: 1rem
  menu:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.2xl}"
    padding: 0.25rem
  menu-item:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    height: "{spacing.control-sm}"
    padding: 0.375rem 0.5rem
  menu-item-focus:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
  menu-group-label:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.label-sm}"
    padding: 0.375rem 0.5rem
  menu-shortcut:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.shortcut}"
  picker-dialog:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.3xl}"
    width: "{spacing.dialog-width}"
  dialog:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.4xl}"
    padding: 1.5rem
  dialog-title:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.title}"
  dialog-overlay:
    backgroundColor: "{colors.overlay}"
  sheet:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    rounded: "{rounded.4xl}"
  tooltip:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    typography: "{typography.caption}"
    rounded: "{rounded.xl}"
    padding: 0.375rem 0.75rem
  tab:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.label}"
    height: "{spacing.control}"
  tab-active:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.foreground}"
  switch-checked:
    backgroundColor: "{colors.primary}"
    rounded: "{rounded.2xl}"
  switch-unchecked:
    backgroundColor: "{colors.input}"
    rounded: "{rounded.2xl}"
  segmented-option-on:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.2xl}"
  toast:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.caption}"
    rounded: "{rounded.3xl}"
    padding: 0.625rem 0.875rem
  sidebar:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    width: "{spacing.sidebar-width}"
  sidebar-section-label:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.overline}"
    rounded: "{rounded.xl}"
    height: "{spacing.control}"
    padding: 0 0.5rem
  sidebar-row:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: 0.5rem 0.75rem
  sidebar-row-hover:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-accent-foreground}"
  sidebar-count:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.subtle-foreground}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.xl}"
    height: "{spacing.badge}"
  conversation-project:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.mono}"
  conversation-reason:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.attention}"
    typography: "{typography.caption}"
  status-dot-attention:
    backgroundColor: "{colors.attention}"
    rounded: "{rounded.full}"
    size: 0.375rem
  status-dot-working:
    backgroundColor: "{colors.link}"
    rounded: "{rounded.full}"
    size: 0.375rem
  status-dot-settled:
    backgroundColor: "{colors.faint}"
    rounded: "{rounded.full}"
    size: 0.375rem
  topbar:
    backgroundColor: "{colors.background}"
    height: "{spacing.topbar}"
  hero-title:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.display}"
  hero-project-link-hover:
    backgroundColor: "{colors.background}"
    textColor: "{colors.link}"
  side-panel:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    width: "{spacing.panel-width}"
  link:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.link}"
    typography: "{typography.caption}"
  selection:
    backgroundColor: "{colors.selection}"
    textColor: "{colors.foreground}"
  change-row:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    height: "{spacing.row}"
  change-row-folder:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.caption}"
  status-modified:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.modified}"
    typography: "{typography.mono}"
  status-added:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.added}"
    typography: "{typography.mono}"
  status-removed:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.removed}"
    typography: "{typography.mono}"
  error-text:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.destructive}"
    typography: "{typography.caption}"
  error-banner:
    backgroundColor: "{colors.removed-muted}"
    textColor: "{colors.foreground}"
    typography: "{typography.caption}"
  code-view:
    backgroundColor: "{colors.code}"
    textColor: "{colors.subtle-foreground}"
    typography: "{typography.code}"
  code-line-number:
    backgroundColor: "{colors.code}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.code}"
    width: 2.75rem
  diff-line-added:
    backgroundColor: "{colors.added-muted}"
    textColor: "{colors.foreground}"
  diff-line-removed:
    backgroundColor: "{colors.removed-muted}"
    textColor: "{colors.foreground}"
  diff-hunk-header:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.link}"
    typography: "{typography.caption}"
  syntax-keyword:
    backgroundColor: "{colors.code}"
    textColor: "{colors.syntax-keyword}"
  syntax-string:
    backgroundColor: "{colors.code}"
    textColor: "{colors.syntax-string}"
  syntax-variable:
    backgroundColor: "{colors.code}"
    textColor: "{colors.syntax-variable}"
  syntax-comment:
    backgroundColor: "{colors.code}"
    textColor: "{colors.syntax-comment}"
  brand-mark:
    backgroundColor: "{colors.sidebar-primary}"
    textColor: "{colors.sidebar-primary-foreground}"
    rounded: "{rounded.2xl}"
    size: "{spacing.control}"
  divider:
    backgroundColor: "{colors.border}"
  floating-edge:
    backgroundColor: "{colors.floating-ring}"
  sidebar-divider:
    backgroundColor: "{colors.sidebar-border}"
  focus-ring:
    backgroundColor: "{colors.ring}"
  tab-indicator:
    backgroundColor: "{colors.ring}"
  sidebar-focus-ring:
    backgroundColor: "{colors.sidebar-ring}"
  usage-meter:
    backgroundColor: "{colors.chart-1}"
  usage-meter-secondary:
    backgroundColor: "{colors.chart-2}"
  usage-meter-ok:
    backgroundColor: "{colors.chart-3}"
  usage-meter-warning:
    backgroundColor: "{colors.chart-4}"
  usage-meter-critical:
    backgroundColor: "{colors.chart-5}"
---

# Alex — Reef

The visual system for Alex, a coding agent harness. It is written for
Tailwind CSS v4 and follows the scales that Tailwind and shadcn/ui made
standard: colors are background/foreground theme variables, every size is a
step on Tailwind's scale, and corners come from a radius scale built on one
`--radius`. It does not depend on any component library; the components below
are described by role, not by library. Where the Reef prototype
(`@docs/prototypes/new-conversation-reef.html`) uses an in-between value
(13.5px text, 30px controls, 7px corners), this document rounds it to the
nearest standard step, and the standard wins.

## Overview

Reef is a quiet tool for long working sessions. People keep Alex open all day
beside an editor and a terminal, so the interface should read as calm,
precise and dense without feeling cramped. It is dark-only.

- **Personality:** technical and composed, not playful. Color is rare and
  always means something: blue is the action or the focus, amber is "this
  needs you", green and red are added and removed lines.
- **Structure:** three flush columns divided by 1px hairlines: conversations,
  the work, and files and changes. Nothing floats except menus, dialogs,
  sheets, tooltips and toasts.
- **Density:** compact standard sizes (`h-8` controls, `text-sm` body,
  monospace metadata). Density rises toward the edges (sidebar and side panel)
  and falls toward the center, where the new-conversation screen stays
  spacious.
- **Audience:** developers who switch between conversations, projects,
  branches and diffs quickly, mostly with the keyboard, sometimes from a phone.
- **Theming:** components read colors, radii and fonts from the theme
  variables below, so Reef changes in one place.

## Colors

Color names follow the standard Tailwind theming convention of surface and
`-foreground` pairs (`--background`, `--primary`, `--sidebar-accent`…), so each
token is both a CSS variable and a utility class (`bg-background`,
`text-muted-foreground`, `ring-ring`). Alex adds a few semantic extensions after the chart colors.

- **Abyss (`background` #0a0f1d, `foreground` #e8edff):** the main column and
  the base text color.
- **Trench (`sidebar` #0c1222):** the sidebar, the side panel and mobile
  sheets. One step lighter than the main column so the work stays central.
- **Current (`card`, `popover` #10172a):** anything you type into or that
  floats: the composer, inputs, the commit box, menus, dialogs and toasts.
- **Shelf (`secondary`, `muted` #161e35):** secondary buttons, key caps,
  badges and diff hunk headers. `muted-foreground` (#8391b9) is metadata,
  placeholders, section labels and line numbers.
- **Hover (`accent` #151c30, `sidebar-accent` #161d32):** the hover and
  focus wash for menu items, ghost buttons and sidebar rows: 7% blue-white
  over the surface below.
- **Hairlines (`border` #161e35):** divides columns and sections. It is
  decorative, so it may stay faint.
- **Field boundary (`input` #566394):** outlines inputs, the composer, the
  commit box and unchecked switches. A field's edge must reach 3:1 against
  both `card` and `background`; #566394 gives 3.1:1 and 3.3:1. Don't dim it.
- **Floating edge (`floating-ring`, white at 8%):** the 1px ring around menus,
  popovers, dialogs, tooltips, sheets and toasts.
- **Deep Reef (`primary` #3a68e8, `primary-foreground` white):** the default
  button, send, switches, checked states and the brand mark
  (`sidebar-primary`). It keeps a white label above 4.5:1.
- **Reef Blue (`ring` #5b8cff):** focus rings, the active tab indicator, the
  composer's focus border. Never a fill behind text: white on #5b8cff is only
  3.2:1.
- **Shallow Blue (`link` #8aadff):** blue text: links, diff hunk ranges,
  "not pushed", Alex as a commit author and the running status dot.
- **Selection (`selection` #172341):** the selected file in the tree and other
  selected rows; Reef Blue at 14% over Trench.
- **Secondary text (`subtle-foreground` #aeb8d8):** idle controls and
  secondary lines, between `foreground` and `muted-foreground`.
- **Faint (`faint` #3d4870):** non-text marks only: settled status rings and
  inactive meter bars.
- **Signal Amber (`attention` #ffb86b, `attention-muted` #2e292c):**
  conversations that need you: dot, reason line, count badge and the 2px rule
  on the row. Modified files share the hue (`modified`).
- **Diff hues:** `added` (#6ee7a8) and `removed` (#ff8a9a) for status letters
  and +/− counts; `added-muted` (#0f1b22) and `removed-muted` (#191521) tint
  whole diff lines. `destructive` shares the removed hue.
- **Ink (`code` #080c18):** behind diffs and file views, darker than
  everything so code reads as its own surface.
- **Syntax:** keywords #8aadff, strings #9fdcb8, variables and symbols #ffc58f,
  comments italic #6c7aa3. Everything else is `subtle-foreground`.
- **Charts (`chart-1`…`chart-5`):** blue, light blue, green, amber, red, in
  that order, for usage meters and any data display.
- **Overlay (`overlay`):** behind dialogs and the phone drawer, about
  `bg-black/65`.

## Typography

Geist is `--font-sans`; Geist Mono is `--font-mono`. Every style is a Tailwind
text step with its paired line height, and only weights 400, 500 and 600
(`font-normal`, `font-medium`, `font-semibold`) appear.

| Token            | Tailwind classes                               | Use                                                  |
| ---------------- | ---------------------------------------------- | ---------------------------------------------------- |
| `display`        | `text-4xl font-semibold tracking-tight`        | The new-conversation question                        |
| `display-mobile` | `text-3xl font-semibold tracking-tight`        | The same question below `md`                         |
| `title`          | `text-base leading-none font-medium`           | Dialog, sheet and popover titles                     |
| `heading`        | `text-sm font-semibold`                        | A commit's subject, settings section titles          |
| `body-lg`        | `text-base`                                    | Inputs and the composer below `md` (no iOS zoom)     |
| `body`           | `text-sm`                                      | Default UI text, rows, menus, inputs from `md` up    |
| `caption`        | `text-xs`                                      | Secondary lines, hints, toasts, tooltips             |
| `label`          | `text-sm font-medium`                          | Buttons and tabs                                     |
| `label-sm`       | `text-xs font-medium`                          | Badges, key caps, xs buttons, menu group headings    |
| `overline`       | `text-xs font-medium uppercase tracking-wider` | Sidebar and panel section labels (NEEDS YOU, STAGED) |
| `shortcut`       | `text-xs tracking-widest`                      | Shortcuts shown inside menus                         |
| `mono`           | `font-mono text-xs tabular-nums`               | Paths, branches, SHAs, times, counts, ahead/behind   |
| `code`           | `font-mono text-xs/5`                          | Diffs and file views, never wrapped                  |

Inputs and the composer use `text-base md:text-sm`.

## Layout & Spacing

Spacing is Tailwind's scale: multiples of `--spacing` (0.25rem). Use the steps
1, 1.5, 2, 2.5, 3, 4, 6 and 8 (4–32px); the named tokens (`xs`…`2xl`) are
1, 2, 3, 4, 6 and 8. The one exception is the composer's 1.25 (5px) inset,
which keeps its corners concentric. Don't use arbitrary values.

- **Breakpoint:** one, Tailwind's `md` (48rem, 768px). Below it is the phone
  layout.
- **Sidebar:** `--sidebar-width` 16rem (18rem as a mobile sheet). A brand row with Add project and New conversation, then
  Needs you, Working (collapsible) and Settled (collapsible, no paging), then
  Settings in the footer. There is no search field in the sidebar.
- **Main column:** fluid. A `h-12` top bar holds the sidebar and panel
  toggles. Below it, the new-conversation hero is centered and `max-w-2xl`
  (42rem): question, composer, then the checkout/worktree and branch
  selectors.
- **Side panel:** `w-88` (22rem), resizable from `w-72` (18rem) to
  `max-w-4xl` (56rem). Files and Changes tabs. A file, a diff or a commit
  opens as a view stacked inside the panel with a Back button; going back
  restores the list and its scroll position.
- **Controls:** standard sizes: `h-8` default, `h-7` sm, `h-6` xs, `h-9` lg;
  icon buttons `size-8`, `size-7`, `size-6`. Rows are `h-8`.
- **Scroll containers:** the sidebar list, the side panel body, menus, sheets
  and dialogs set `overscroll-contain`, so scrolling past their end never
  scrolls the page behind.
- **Floating widths:** popovers `w-72`, the model picker `w-80`, picker and
  form dialogs `max-w-lg` (32rem).
- **Phones (below `md`):** the sidebar becomes a left sheet and the side panel
  a bottom sheet (88dvh); a badge on the top bar's panel button counts
  changes. The composer sits at the bottom with the question centered above
  it. Popovers become bottom sheets, settings goes full screen, and touch
  targets use `pointer-coarse:min-h-11` (44px). Pad for safe-area insets.

## Elevation & Depth

Reef is flat. Borders carry structure; shadows don't, because depth shadows
vanish on a dark background.

1. **Base:** `background` and `sidebar`, separated by `border-r`/`border-l`
   in `border`.
2. **Inset:** `card` for fields and the composer, edged in `input`.
3. **Floating:** menus, popovers, dialogs, tooltips, sheets and toasts sit on
   `popover` with one white ring, `box-shadow: 0 0 0 1px` in
   `floating-ring`, and keep `border: 1px solid transparent` underneath so
   forced-colors mode still draws an edge. No drop shadows.
4. **Modal:** dialogs and the phone drawer dim everything behind with
   `overlay`, which fades with the surface it belongs to.

Focus is `focus-visible:border-ring focus-visible:ring-3
focus-visible:ring-ring/30`. Panels and rows never get shadows.

## Shapes

Corners follow the shadcn/ui radius convention: one `--radius` and a scale of
multiples of it. Reef sets `--radius: 0.25rem`, which keeps every corner
tight:

| Token  | Formula        | Size   | Used by                                         |
| ------ | -------------- | ------ | ----------------------------------------------- |
| `sm`   | `radius × 0.6` | 2.4px  | Small marks                                     |
| `md`   | `radius × 0.8` | 3.2px  | Checkbox                                        |
| `lg`   | `radius`       | 4px    | Key caps                                        |
| `xl`   | `radius × 1.4` | 5.6px  | Menu items, sidebar rows, change rows, tooltips |
| `2xl`  | `radius × 1.8` | 7.2px  | Buttons, inputs, badges, tabs, switches         |
| `3xl`  | `radius × 2.2` | 8.8px  | Popovers, picker dialogs, toasts                |
| `4xl`  | `radius × 2.6` | 10.4px | The composer, dialogs, bottom sheets' top       |
| `full` | `9999px`       |        | Status dots                                     |

**Nested corners are concentric.** Where a surface holds a control at an
even inset, the outer radius is the inner radius plus the inset plus any
border. The composer (`4xl`, 10.4px) holds its model picker, voice and send
buttons at a 5px inset (`composer-inset`), so those buttons use `xl` (5.6px)
rather than the usual `2xl`. Menus (`3xl` with `p-1` around `xl` items) already
fit within a pixel. Past a 24px inset, treat the layers as separate surfaces.

**Icons** are Lucide at `size-4` (`size-3` inside xs buttons), drawn with
`absoluteStrokeWidth` so the stroke is the same on screen at every size:
1.5px next to regular text, 2px next to `font-medium` labels and on
standalone icon buttons. Icons use `currentColor` and take their state from
text color and opacity. One icon library per surface.

**Optical alignment:** a button with a text label and an icon gets 2px less
padding on the icon's side (`ps-3 pe-2.5` for a trailing icon) — "Push ↑2",
"Current checkout ⌄", "View changes ›", "Add ⌘↵". Judge the result by eye.

## Motion & Micro-interaction

Motion follows one order of decisions: should it animate at all, what is it
for, then which properties, curve and duration. Many moments in Alex are
frequent, so the most common answer is "no animation".

**Curves.** Tailwind's built-in curves are too weak. Override them in the
theme and add a drawer curve:

```css
@theme {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
}
```

Entering and exiting use `--ease-out`; something moving on screen uses
`--ease-in-out`; hover and color changes use plain `ease`; constant motion
(spinners) uses `linear`. Never `ease-in` on UI.

**Frequency gate.**

- **Never animated:** anything opened or closed from the keyboard (Settings
  ⌘,, Add project ⌘⇧N, a picker opened with keys, Esc), switching tabs,
  opening a stacked panel view, showing a row's hover actions, the desktop
  sidebar toggle and column resizing. They change instantly.
- **Near-imperceptible:** row and button hover change `background-color` and
  `color` only, 150ms `ease`.
- **Standard:** menus, pickers, tooltips, dialogs, sheets and toasts opened
  with the pointer or by the system.
- **First load only:** the new-conversation hero animates when the app first
  opens, not every time a new conversation starts.

**Recipes.** Always transitions (with `@starting-style` for elements that
mount), never keyframes, so an open interrupted by a close reverses from where
it is. Name the properties; never `transition-all`.

| Moment                                  | Properties                                                             | Duration and curve                                             | Exit                           |
| --------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------ |
| Button press                            | `scale` to 0.97, never when disabled                                   | 160ms `--ease-out`                                             | Releases the same way          |
| Hover                                   | `background-color`, `color`                                            | 150ms `ease`                                                   | Same                           |
| Tooltip                                 | `opacity`, `scale` from 0.97, from the trigger                         | 125ms `--ease-out`; once one is open, neighbors open instantly | Same, reversed                 |
| Menu, picker, popover                   | `opacity`, `scale` from 0.95, `transform-origin` at the trigger        | 200ms `--ease-out`                                             | Same, reversed                 |
| Dialog                                  | `opacity`, `scale` from 0.96, centered; overlay `opacity` with it      | 250ms `--ease-out`                                             | Same, reversed                 |
| Phone sheet and drawer                  | `translate` from 100% of its own size; overlay `opacity`               | 500ms `--ease-drawer`                                          | Leaves the way it came         |
| Toast                                   | `opacity`, `translate` from -100% (they live at the top)               | 400ms `ease`                                                   | Leaves upward, the way it came |
| Collapsible section                     | `height` and `opacity` (the one tolerated layout property)             | 200ms `--ease-out`                                             | Same                           |
| Hero, first load                        | `opacity`, `translate` 8px up; title, composer, selectors 50ms apart   | 300ms `--ease-out`                                             | —                              |
| Icon swap (voice ↔ stop, copy ↔ copied) | `opacity`, `scale` from 0.25, `blur` from 4px; both icons stay mounted | 300ms `cubic-bezier(0.2, 0, 0, 1)`                             | Same, reversed                 |
| Working status dot                      | `opacity` pulse                                                        | 2s `ease-in-out`, repeating                                    | —                              |
| Spinner                                 | `rotate`                                                               | 1s `linear`, repeating                                         | —                              |

Collapsible sections open as a whole; their rows never stagger in.

**Reduced motion.** Under `prefers-reduced-motion: reduce`, drop scale,
translate and blur but keep the change legible: surfaces cross-fade their
`opacity` over 200ms `ease`, and the pulse holds still at full color. Use
`motion-safe:` for movement in Tailwind.

**Hover on touch.** Hover styles apply only on devices that can hover
(Tailwind v4's `hover:` already does this). Controls that draw their own
pressed state set `-webkit-tap-highlight-color: transparent`.

Every animated change also leaves a static cue: a color, an icon or a label.
Motion is never the only signal.

## Voice & Content Strategy

- **Tone:** plain, specific and calm. Say what happened and what to do next.
  No exclamation marks and no filler.
- **Capitalization:** sentence case everywhere: "Add project", "Stage all",
  "Current checkout". Section labels are uppercase by style (`uppercase`), not
  typed in capitals.
- **Terminology:** "conversation" (never "thread" or "chat"), "project",
  "checkout", "worktree", "branch", "staged", "changes", "commit". Alex
  speaks about itself in the third person ("Alex will work in a scratch
  folder").
- **Actions:** a verb naming the outcome: "Commit", "Commit all" (when nothing
  is staged), "Push ↑2", "Pull ↓1", "Select existing project". Icon-only
  actions carry the same verb as their accessible name and tooltip ("Stage",
  "Unstage", "Discard changes", "Discard all changes").
- **Empty states:** say what would be here: "Nothing is waiting on you.",
  "Nothing running right now.", "Working tree clean", "No directories found."
- **Errors:** what failed, then the way out: "alex is already a project."
  with a "Select existing project" button.
- **Feedback:** a short toast confirms work that leaves the screen:
  "Discarded changes to index.css", "Committed a41c9e2 · Add palette tokens…",
  "Pushed 2 commits to origin/main".
- **Numbers and time:** relative short ages ("now", "4m", "3h", "2d", "1w");
  SHAs at 7 characters; line counts as `+42 −18` with a true minus sign;
  shortcuts as symbols (⌘↵, ⇧↵, ⌫, Esc) in key caps.

## Components

Components are described by role. The full screen is drawn in
`@docs/prototypes/new-conversation-reef.html` (its sizes predate this
document; where they differ, this document wins).

### Sidebar

A 16rem column on `sidebar`. Section labels use `overline` in
`muted-foreground` with a count on the right; the Needs you count uses the
attention badge. Conversation rows (`sidebar-row`: `rounded-xl`, `px-3 py-2`)
have two lines: the project in `mono` and the title in `body`, with the age at
the top right. Needs you rows get an amber dot, a 2px amber left rule and an
amber reason line ("Asked which Apple team to sign with"). Working rows have a
pulsing `link` dot; Settled rows a `faint` ring. Working and Settled collapse
with a chevron that rotates 90°.

### New-conversation hero

The question uses `display`; the project name is a button underlined at
`decoration-ring/60` that opens the project picker. With no project the
question is "What should we build?" and the line below offers "Choose a
project". The composer is a text area on `card`, `rounded-4xl`, edged in
`input`, with a footer divided by `border-t` and inset 5px: the model picker
(a ghost button showing the model name and its thinking level in
`muted-foreground`), voice mode (icon button) and send (`primary` icon
button), all `rounded-xl` so their corners nest in the composer's. Under it, small ghost buttons:
"Current checkout / New worktree" on the left, the branch in `mono` on the
right.

### Buttons

- **Primary** (`primary`): at most one per view (Commit, Add).
- **Secondary** (`secondary`): Push, Pull, Select existing project.
- **Ghost:** toolbar actions and pickers; `accent` on hover.
- **Icon:** `size-8`, `size-7` or `size-6`, always with a tooltip naming the
  action.
- **Pressed:** scales to 0.97 over 160ms `--ease-out`.
- **Disabled:** `opacity-50`, no hover change and no press scale.

### Menus, pickers and dialogs

Pickers open as menus from their trigger, with a check icon on the current
value. The model picker (`w-80`) has a search field, models grouped by
provider, each with its thinking level as text and a bar meter, and a footer
of key hints (↑↓ Model · ←→ Thinking · ↵ Use both). Add project is a dialog
that browses folders: a back button, the folder as a `mono` breadcrumb starting at `~/` with a filter field after it, an
Add `⌘↵` button, a Directories list with Git badges, and a key hint footer.
Settings has a `sidebar` navigation column and a scrollable `background`
page separated by a hairline. Groups use `card` and `rounded-2xl`, with
hairlines between rows. On phones the dialog fills the viewport, shows a
list of sections with icons and short descriptions, and opens one page at a
time. Back returns one level; Close dismisses the dialog.

### Changes panel

Two tabs, Files and Changes; the active tab gets a 2px `ring` underline.
Changes shows a sync bar (branch, ↑ahead ↓behind, a `secondary` Push or Pull
button), a commit box (message, a write-message icon button, Commit `⌘↵`),
then Staged, Changes and Commits sections. Change rows (`h-8`, `rounded-xl`)
show name, folder (`caption`, truncated from the start), +/− counts and a
status letter. On hover or focus the counts give way to `size-6` ghost icon
actions: − Unstage, or ↺ Discard and + Stage; on touch the actions are always
visible. Section headers carry − Unstage all, ↺ Discard all and + Stage all.
Discard acts immediately, as in VS Code, and confirms with a toast. Commits
form a timeline: unpushed commits have hollow `ring` dots, pushed ones solid
`muted-foreground` dots.

### Code views

Diffs show two line-number gutters, a sign column and the line. Hunk headers
sit on `muted` with the range in `link`; skipped spans read "73 unchanged
lines". File views show one gutter. Both use `code` on the `code` surface,
scroll sideways and never wrap.

### Toasts

Top center, on `popover` with `rounded-3xl`, the floating ring and a check
icon in `link`; at most three, gone after about 3s. They slide down into
place and leave upward.

## Do's and Don'ts

- Do take colors, radii and fonts from the theme variables; never hard-code a
  hex value or a radius in a component.
- Do stay on Tailwind's scales: `text-xs`/`sm`/`base`/`3xl`/`4xl`, spacing
  steps of 0.25rem, controls at `h-6`/`h-7`/`h-8`/`h-9`. Don't write
  arbitrary values such as `text-[13px]` or `h-[30px]`.
- Do keep one primary button per view; everything else is secondary, ghost or
  an icon.
- Do put white labels on `primary` (#3a68e8) only; `ring` (#5b8cff) is for
  focus and indicators.
- Do use amber only for "needs you" and modified files.
- Do show machine values (paths, SHAs, branches, times, counts) in
  `font-mono tabular-nums`.
- Do open files, diffs and commits as stacked views inside the side panel, not
  inline under the row; large diffs need the room.
- Do use `text-base md:text-sm` for inputs and `pointer-coarse:min-h-11` for
  touch targets.
- Do keep field edges (`input`) at 3:1 against their surroundings.
- Do nest corners: outer radius = inner radius + inset.
- Don't add drop shadows; floating layers get the white ring, panels and rows
  get hairlines and tone.
- Don't add a sidebar search field or a Load more button; Settled scrolls.
- Don't ask before discarding a change; act and confirm with a toast.
- Don't animate anything opened from the keyboard, layout, panel switches or
  tab changes.
- Don't use `ease-in`, `transition-all`, keyframes for open/close, or
  animations longer than 300ms outside sheets and toasts.
- Don't use `faint` for text, and don't introduce new hues or gradients.
