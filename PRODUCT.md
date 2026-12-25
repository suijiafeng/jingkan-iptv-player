# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

- **Personal IPTV viewers (primary):** People playing their own M3U or TXT live channel playlists across phone, browser, and TV who want local-only privacy, zero account walls, zero ads, and fast, reliable channel switching with multi-route failover.
- **Living room families and elders on Android TV:** Household members navigating live TV from a 10-foot viewing distance with a D-pad remote, needing large legible type, unmistakable focus states, and zero learning curve.
- **Self-hosted and LAN Web viewers:** Users running the bundled Express/Vite Web app locally, on a home server/NAS, or via the static preview across desktop split-screen and mobile browsers.

## Product Purpose

静看 TV lets users import, organize, and watch their own M3U/TXT IPTV playlists directly on iOS, Android phones, Android TV, and the Web without built-in streams, accounts, or cloud tracking. Success means opening the app and reaching a playable live channel in seconds—with automatic fallback across alternate routes, persistent favorites and recents, and calm controls that stay out of the broadcast's way.

## Positioning

One privacy-first, zero-bloat IPTV player spanning mobile touchscreens, living-room D-pad TVs, and browsers from a shared playlist/channel model—preserving local-only storage, explicit network/artwork permissions, and deterministic native playback without ever bundling third-party streams or account bloat.

## Operating Context

- **Mobile (iOS & Android):** Single-hand portrait browsing, horizontal tab swiping (`频道 / 收藏 / 最近`), portrait and landscape fullscreen playback, in-app floating window, system Picture-in-Picture, audio-only and background playback, sleep timer, and ADB-based installation of the TV APK over LAN.
- **Android TV:** Leanback full-screen playback by default; Up/Down zaps channels, Left/Right adjusts volume, OK opens the right-side floating channel chooser (auto-hiding after 6 seconds), long-press OK opens route selection or toggles favorites; QR-code LAN transfer lets phones push URLs or UTF-8/GBK playlist files to the TV.
- **Web (`apps/web`):** Desktop docked video stage beside a virtualized channel rail with keyboard shortcuts (`↑/↓`, `Space`, `M`, `F`); compact mobile browser layout with bottom tab bar and floating mini-player dock; local browser storage with JSON backup/restore and optional server proxy for CORS/mixed-content HLS streams.

## Capabilities and Constraints

- **No built-in playlists:** Users supply their own HTTP/HTTPS URLs, local M3U/TXT files (UTF-8 and GBK), pasted text, or QR transfers. Single playlists cap at 8 MiB and 20,000 entries.
- **Explicit network privacy:** Remote playlist fetching, LAN/private-network access, and external channel-logo loading are gated behind user consent and remain toggleable.
- **Native lightweight architecture:** The Expo/React Native app intentionally avoids third-party icon-font or SVG runtime libraries to keep APK size small and 32-bit ARM Android TV builds deterministic; native icons use crisp pre-rendered alpha-mask PNGs (`assets/tv-icons/`) or geometric views.
- **Cross-platform data boundary:** Each platform stores sources, merged channels, favorites, recents, and preferences locally (SQLite on native, browser storage on Web), with portable JSON backup/restore.

## Brand Commitments

- **Name:** 静看 TV (Jingkan TV).
- **Voice:** Quiet, factual, direct, and restrained—never promotional, chatty, or explanatory where the interface itself can speak.
- **Core brand asset:** The geometric play-triangle and fading broadcast-wave mark (`assets/brand.svg`, `assets/tv-brand.svg`, `apps/web/src/assets/mark.svg`).
- **Binding restraint:** Keep the brand accent in the mint/deep-jade family and eliminate decorative chrome (such as broadcast tuning-scale ticks) that distracts focus or causes visual fatigue.

## Evidence on Hand

- Brand assets: `assets/brand.svg`, `assets/tv-brand.svg`, `assets/icon.png`, `assets/tv-icon.png`, `assets/tv-banner.svg`, `apps/web/src/assets/mark.svg`.
- Native icon assets and generator: `assets/tv-icons/*.png` via `scripts/GenerateTvIcons.java`.
- Sample opt-in test playlists (never preloaded): `apps/web/src/domain/samplePlaylists.ts`.
- Product documentation: `README.md`, `README.android-tv.md`, `apps/web/README.md`.
- No external testimonials, user counts, or marketing metrics exist and none should ever be fabricated.

## Product Principles

1. **Broadcast first, chrome second:** The channel and live picture lead; controls recede until needed.
2. **Local privacy by default:** All user playlists, favorites, and history stay on device with explicit opt-in for every network call.
3. **One soul, three ergonomics:** Share one calm visual identity across Web, Mobile, and TV while strictly honoring touch, pointer/keyboard, and 10-foot D-pad interaction laws.
4. **Earn every pixel:** Remove redundant copy, decorative lines, and superfluous badges; every visible element must aid tuning, playback, or trust.
5. **Resilient real-world playback:** Prefer automatic route failover, clear failure recovery, and honest status reporting over opaque errors.

## Accessibility & Inclusion

- **Localization:** Mobile ships 6 languages (Simplified Chinese, Traditional Chinese, English, Spanish, French, Russian) with `Intl` and offline display-name fallbacks; Web ships Simplified Chinese and English. Layouts must tolerate multi-language label expansion.
- **Typography scaling:** Mobile respects OS Dynamic Type / `fontScale` (including dynamic row height and stacked settings rows); Android TV provides Standard and Large text scales plus three overlay opacity tiers for living-room and elder legibility.
- **Assistive tech & keyboard:** Full TalkBack/VoiceOver modal hiding (`accessibilityElementsHidden`), 48dp/44pt touch targets, Web keyboard shortcuts, visible focus outlines, `forced-colors` fallbacks, and `prefers-reduced-motion` support.
