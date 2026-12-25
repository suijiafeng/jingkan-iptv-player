---
name: 静看 TV (Jingkan TV)
description: Quiet, privacy-first IPTV player unified across Web, iOS/Android Mobile, and Android TV.
colors:
  light-canvas: "#F6F8F8"
  light-surface: "#FCFDFD"
  light-well: "#F1F5F5"
  light-line: "#D4DFDF"
  light-field-line: "#B8C8C8"
  light-text: "#101E20"
  light-secondary: "#314548"
  light-muted: "#52676B"
  light-accent: "#006B5E"
  light-selected: "#E3F4EF"
  light-ink: "#FCFDFD"
  light-warn: "#8A4F10"
  light-danger: "#B4282A"
  dark-canvas: "#0B1115"
  dark-rail: "#0F171C"
  dark-surface: "#152026"
  dark-well: "#1A272E"
  dark-line: "#24343D"
  dark-field-line: "#2D404B"
  dark-text: "#F1F5F5"
  dark-secondary: "#B8C7CC"
  dark-muted: "#8C9FA6"
  dark-accent: "#8CE7D4"
  dark-selected: "#133130"
  dark-ink: "#092B26"
  dark-warn: "#F0C284"
  dark-danger: "#F59B95"
typography:
  brand-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  heading:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.005em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  data-mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: "'tnum'"
rounded:
  xs: "6px"
  sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
components:
  button-primary-dark:
    backgroundColor: "{colors.dark-accent}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 20px"
    height: "44px"
  button-primary-light:
    backgroundColor: "{colors.light-accent}"
    textColor: "{colors.light-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 20px"
    height: "44px"
  button-secondary-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-text}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
    height: "44px"
  button-secondary-light:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
    height: "44px"
  input-dark:
    backgroundColor: "{colors.dark-well}"
    textColor: "{colors.dark-text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "44px"
  input-light:
    backgroundColor: "{colors.light-well}"
    textColor: "{colors.light-text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "44px"
  channel-row-active-dark:
    backgroundColor: "{colors.dark-selected}"
    textColor: "{colors.dark-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  channel-row-active-light:
    backgroundColor: "{colors.light-selected}"
    textColor: "{colors.light-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  settings-group-light:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-text}"
    rounded: "{rounded.lg}"
    padding: "0px"
  tv-focus-dark:
    backgroundColor: "{colors.dark-accent}"
    textColor: "{colors.dark-ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
---

# Design System: 静看 TV (Jingkan TV)

## Overview

**Creative North Star: "The Quiet Receiver" (静谧接收器)**

静看 TV is designed like a calm, precision-built home television receiver rather than a loud streaming storefront. Across browsers, smartphones, and living-room televisions, the interface stays intentionally spare: bright, crisp, high-boundary daylight surfaces when operating in Light mode; deep obsidian cyan-slate surfaces in Dark mode; and one disciplined signal-mint/deep-jade accent reserved strictly for active playback, selection, focus, and primary confirmation.

Every surface follows **one visual soul with three native ergonomics**. Color hue, border clarity, semantic status vocabulary, role-based corner radii, and 1.6px geometric icon weight stay strictly unified across Web, iOS/Android Mobile, and Android TV. Interaction architecture adapts faithfully to pointer/keyboard, thumb touch, and 10-foot D-pad focus without decorative flourishes, broadcast tuning-scale ticks, or explanatory filler text.

**Key Characteristics:**
- **Unified Cyan-Slate Hue Axis (~185°):** Both Dark and Light neutrals share the same subtle cool-jade undertone so switching themes or devices feels like the same instrument.
- **Crisp Porcelain Light Boundaries:** High-luminance `#FCFDFD` panels sit cleanly against an airy `#F6F8F8` canvas with crisp `1px` hairlines—never hazy gray-on-gray fog and never borderless pure `#FFFFFF` stacks.
- **Zero-Noise Restraint:** No decorative tuning-scale tick bars, no pill boxes around list metadata, no promotional copy, and no side-bars on rounded tabs.
- **Earned Platform Ergonomics:** Desktop docked stage + virtualized rail on Web, inset grouped settings and 48dp touch rows on Mobile, and high-contrast solid D-pad focus slabs with 3-tier overlay opacity on Android TV.

## Colors

All three platforms converge on one bipolar neutral-plus-single-accent palette anchored around hue ~185°. Every text/background pair meets or exceeds WCAG AA (≥ 4.5:1), and primary ink/accent pairs reach 6.1:1 (Light) and 10.8:1 (Dark).

### Primary
- **Signal Mint** (`#8CE7D4`, Dark accent & TV dark focus): Drives primary actions, active channel text, active tabs, and solid TV focus slabs against **Deep Pine Ink** (`#092B26`, 10.8:1 contrast).
- **Deep Jade** (`#006B5E`, Light accent & TV light focus): Drives primary actions, active selections, and TV light focus slabs against **Porcelain Ink** (`#FCFDFD`, 6.1:1 contrast).
- **Soft Jade Selection** (`#E3F4EF` Light / `#133130` Dark): Calm tonal wash for active channel rows, selected group tabs, and active navigation items.

### Neutral (Light — Crisp Porcelain)
- **Porcelain Canvas** (`#F6F8F8`): Outer page canvas behind the Web player, Mobile settings screen, and TV light backdrop—airy without pure-white glare.
- **Crisp Surface** (`#FCFDFD`): Elevated channel rail, top header, Mobile inset settings cards, dialogs, and buttons—ensuring crisp readability and clear separation from the canvas.
- **Recessed Well** (`#F1F5F5`): Search fields and text inputs, always paired with a crisp **Field Border** (`#B8C8C8`).
- **Structural Hairline** (`#D4DFDF`): `1px` architectural dividers between header, player frame, channel rail, and grouped rows.
- **Deep Ink / Secondary / Muted** (`#101E20` / `#314548` / `#52676B`): Three deliberate ink steps (16.3:1 / 9.7:1 / 5.7:1 on `#FCFDFD`), never opacity-faded black.

### Neutral (Dark — Obsidian Slate)
- **Obsidian Canvas** (`#0B1115`): Deep low-glare backdrop and permanent dark video viewport surface across all three platforms (replacing Android TV's previous blue-shifted `#080F18`).
- **Slate Rail** (`#0F171C`): Sidebar rail and translucent TV overlay base (`rgba(15, 23, 28, 0.96–1.0)`).
- **Elevated Slate** (`#152026`): Cards, dialogs, floating mini-player dock, Mobile inset settings groups, and secondary dark buttons.
- **Dark Well** (`#1A272E`): Recessed inputs and toggle tracks, bordered by **Dark Field Border** (`#2D404B`).
- **Dark Hairline** (`#24343D`): Quiet structural borders.
- **Mist Text / Secondary / Muted** (`#F1F5F5` / `#B8C7CC` / `#8C9FA6`): High-legibility dark-room hierarchy.

### Semantic Status
- **Warning Amber** (`#8A4F10` Light / `#F0C284` Dark): Failover notices, temporary unavailability warnings, and caution captions.
- **Signal Crimson** (`#B4282A` Light / `#F59B95` Dark): Destructive confirmations, stream/storage alerts, and TV danger focus states (replacing TV's hardcoded `#FFAAA9` light-mode focus).

### Named Rules

**The Unlit Screen Rule.** Every media viewport—whether in Light or Dark mode—remains a dark obsidian screen (`#0B1115` with `#F1F5F5` ink and `#8CE7D4` controls) across standby, audio-only, buffering, failover, and stream-error states. A television screen never turns glaring white when a broadcast drops. Full-page onboarding follows the user's active light/dark theme.

**The Crisp Edge Rule.** Never place a recessed gray input without a border onto a gray sidebar. Light-mode interactive zones use bright `#FCFDFD` surfaces separated from `#F6F8F8` canvases by `#D4DFDF` hairlines, with inputs framed by `#B8C8C8`.

**The Single-Signal Accent Rule.** Mint/Deep Jade communicates active selection, primary commitment, and current focus only—never decorative dividers, idle borders, or secondary status fills.

## Typography

**Brand & UI Sans:** System humanist sans (`-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif`) carries both brand titles and product UI for maximum legibility, zero web-font flash, and crisp multi-language rendering across CJK, Latin, and Cyrillic scripts.

**Numeric Data Mono:** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` with `tabular-nums` (`font-variant-numeric: tabular-nums`) is reserved exclusively for channel indices (`01`), channel counts, route ratios (`1/2`), stream latencies (`42 ms`), and media clocks—never as decorative labels.

### Hierarchy
- **Brand Title** (`600`, `28px–36px` Web / `28px` Mobile / `32–44px` TV, `1.25` line-height, `-0.015em` tracking): Standalone welcome and startup headings.
- **Heading** (`600`, `18px–20px`, `1.4` line-height): Section titles, channel rail headers, dialog headers, and TV panel titles.
- **Body / Row Title** (`400–500`, `15px–16px` Web & Mobile / `17–18px` TV, `1.5` line-height): Channel names, settings titles, form fields, and primary controls. Active channel titles elevate to `600`.
- **Label / Chip** (`500`, `14px`, `1.4` line-height): Buttons, navigation tabs, and group filter pills.
- **Caption** (`400`, `12px–13px`, `1.45` line-height): Channel group subtitle, route metadata, and helper hints (never smaller than `12px`).

## Layout

- **Web Desktop (`>= 1024px`):** Sticky `64px` top bar (`#FCFDFD` / `#0B1115`) over a two-column docked layout—flexible player stage on the `#F6F8F8` / `#0B1115` canvas beside a `clamp(344px, 28vw, 416px)` virtualized channel rail (`#FCFDFD` / `#0F171C`) bounded by a crisp `1px` left divider.
- **Web Compact (`< 768px`):** Sticky `60px` top bar, full-width 16:9 player, single-column channel list, fixed `64px` bottom navigation bar, and compact floating mini-player dock with safe-area clearance.
- **Mobile (iOS / Android):** Safe-area top text tabs (`频道 / 收藏 / 最近` + `设置`), sticky filter bar (`20px` horizontal inset), virtualized `FlatList` with `fontScale`-aware row heights (`min 56dp`), and inset-grouped settings cards (`16px–20px` inset).
- **Android TV:** Full-screen 16:9 video canvas; channel chooser and settings float on the right (`64%` width when playing, centered when idle) with overscan safe margins and a persistent remote-control hint footer.

### Named Rules

**The Fixed-Rail Alignment Rule.** In lists that have a dedicated fixed-width leading column (such as Web's monospace channel index), active playback may swap that slot's glyph without shifting text. In lists without a fixed leading slot (such as Mobile's channel and favorites rows), never insert a state-only leading icon—keep every row's primary label locked to one strict vertical left axis across idle and playing states.

## Elevation & Depth

靜看 TV favors **tonal layering plus crisp `1px` borders** over drop shadows.
- **Level 0 (Canvas):** `#F6F8F8` Light / `#0B1115` Dark.
- **Level 1 (Rail / Surface / Grouped Card):** `#FCFDFD` Light / `#0F171C–#152026` Dark, bounded by `1px solid` hairline (`#D4DFDF` / `#24343D`), zero shadow.
- **Level 2 (Floating Mini-Dock / Dialog Sheet / TV Overlay):** `#FCFDFD` Light / `#152026` Dark with `1px` border and restrained ambient elevation (`0 8px 28px rgba(16, 30, 32, 0.10)` Light; `0 10px 32px rgba(0, 0, 0, 0.45)` Dark).

## Shapes

Corner radii follow component hierarchy rather than one uniform value:
- **6px (`xs`):** Keyboard shortcut caps (`kbd`) and compact inline status tags.
- **8px (`sm`):** Compact toolbar buttons and group filter pills.
- **10px (`md`):** Primary/secondary buttons, text inputs, channel rows, settings navigation items, and TV focusable rows.
- **14px (`lg`):** Docked video viewport frame, Mobile inset settings groups, cards, and TV floating panels/dialogs.
- **16px (`xl`):** Web modal sheets, mobile bottom sheets (top corners only), and floating mini-player dock.
- **9999px (`full`):** Toggle switch tracks, circular mini-play button, and filter count badges.

## Components

- **Primary Action Button:** Calm, solid commitment. `10px` radius, `44px` min height (`48–52px` on standalone onboarding), `Signal Mint` + `Deep Pine Ink` (Dark) or `Deep Jade` + `Porcelain Ink` (Light). Hover shifts tint smoothly (`160ms ease-out`); `2px` offset focus ring.
- **Secondary / Route Button:** Quiet bordered control. `9px–10px` radius, `Surface` fill (`#FCFDFD` / `#152026`), `1px solid` `Field Border` (`#B8C8C8` / `#2D404B`), `Secondary` text. Never borderless white-on-white.
- **Search & Text Input:** Clear tactile well. `10px` radius, `40px–44px` height, `Well` fill (`#F1F5F5` / `#1A272E`) + `1px solid` `Field Border`, shifting to `Accent` border on focus; paired with crisp vector search and clear icons.
- **Channel Row:** High-scanability horizontal row (`56dp` Mobile, `56px` Web, `44–52dp` TV). Left-aligned primary title + optional single-line muted metadata, right-aligned bare tabular detail (no pill boxes) and crisp vector star icon. Active state uses `Selected` fill (`#E3F4EF` / `#133130`) + `600` `Accent` title; Mobile keeps all three tabs (`频道 / 收藏 / 最近`) strictly left-title / right-star with no shifting leading icon.
- **Group Filter Strip:** Horizontally scrollable single row of `8px` chips with scroll-edge fade affordance when overflowing; active chip uses `Selected` fill + `Accent` `600` label across Web and Mobile.
- **Inset Settings Group (Mobile) & Settings Sections (Web):** Mobile groups rows inside `14px` `#FCFDFD` / `#152026` containers separated by subtle internal hairlines with crisp vector chevrons; Web uses clean section headers, `1px` row dividers, and tonal-selected sidebar links with no vertical side-bar.
- **Player Stage & Standby:** Permanent dark obsidian glass (`#0B1115`, `color-scheme: only dark`). Standby and audio-only screens show centered mark/headphones, concise title/label, and one calm action button (secondary dark fill for "恢复画面" in audio-only mode so listening stays restful).
- **TV Focusable Item:** Unfocused rows stay transparent (`Selected` tint when active); D-pad focus flips to a full solid high-contrast `Accent` slab (`#8CE7D4` Dark / `#006B5E` Light) with inverted `Ink` text. Destructive actions flip to tokenized `Danger` solid fill (`#F59B95` Dark / `#B4282A` Light) with high-contrast ink.

## Do's and Don'ts

### Do:
- **Do** use the unified cyan-slate/porcelain tokens across Web, Mobile, and Android TV (`#F6F8F8` / `#FCFDFD` / `#006B5E` Light; `#0B1115` / `#152026` / `#8CE7D4` Dark).
- **Do** keep every video viewport state (standby, audio-only, loading, failover, stream error) on dark `#0B1115` glass in both Light and Dark themes.
- **Do** frame Light-mode inputs and secondary controls with `#B8C8C8` borders so interactive boundaries read crisply without muddying backgrounds.
- **Do** render all icons with a consistent `1.5px–1.75px` geometric stroke (Lucide on Web; tinted 96×96 alpha-mask PNGs in `assets/tv-icons/` or matching geometric views on Native).
- **Do** preserve `fontScale` Dynamic Type scaling on Mobile, 10-foot D-pad focus memory on TV, and `prefers-reduced-motion` across all three platforms.

### Don't:
- **Don't** render decorative broadcast tuning-scale tick bars (`.tuning-scale`) on onboarding, standby, or audio-only screens—they distract focus and add visual fatigue.
- **Don't** insert a state-only leading icon into a list that has no fixed leading column (such as Mobile channel/favorites rows); keep every row's title locked to one vertical left axis.
- **Don't** use pure `#FFFFFF` simultaneously for canvas, rail, surface, and buttons in Light mode, or dark muddy gray-on-gray without crisp borders.
- **Don't** use Unicode glyphs (`★`, `☆`, `×`, `›`, `▾`) as UI icons on Mobile or Android TV.
- **Don't** attach a vertical side bar (`::before` left stripe) to rounded navigation buttons or wrap channel-row metadata (`2 条线路`, `1080p`, `播放中`) in extra pill boxes.
- **Don't** hardcode theme-agnostic danger colors (such as `#FFAAA9`) or scatter un-tokenized utility reds/ambers across components.
