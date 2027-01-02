---
name: aurora-promo-film
description: >-
  Project-specific production playbook for filming luci-theme-aurora and
  luci-theme-shadcn promotional videos from live OpenWrt routers using
  video-director (flat-ui-film) and showcase-ui. Use when recording or updating
  theme promo MP4s and README preview-demo.webp assets in openwrt-aurora.
---

# Aurora & Shadcn Promo Film Playbook

Produces beat-locked (`120 BPM`) `1080p60` promotional MP4s and inline GitHub README animated WebPs (`docs/assets/*/preview-demo.webp`) for `luci-theme-aurora` and `luci-theme-shadcn` by combining `video-director` (`flat-ui-film`) with `showcase-ui` depth-of-field close-ups.

## 1. Studio Isolation & Router Targets

- **Zero repo pollution**: Keep Playwright, Python audio libs (`numpy`, `scipy`, `pillow`), `snapshot.json`, raw frames, and intermediate `.mp4` files outside this repository (e.g., `/tmp/aurora-video-studio`). Never add Playwright or video dependencies to `package.json`.
- **Live router targets**:
  - `192.168.1.1` (`Intel N100`, `OpenWrt 25.12.5`) → `luci-theme-aurora` + `luci-app-aurora-config`
  - `192.168.8.1` (`ARMv8 IPQ60xx`, `OpenWrt SNAPSHOT`) → `luci-theme-shadcn`
- **WebGL login capture (macOS)**:
  - Launch system Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`) with `--enable-webgl --ignore-gpu-blocklist --use-gl=angle --use-angle=metal` when capturing Shadcn's 3D dotted globe login (`#login-globe`); Playwright's bundled Chromium headless shell renders the WebGL canvas as a solid black disc.
- **Ephemeral sanitization (never mutate router UCI)**:
  - Inject via Playwright `addInitScript` to hide `.alert-message.warning` (`No password set!`) and third-party test nav links (`footstrap`, `passwall*`), and mask real LAN MAC addresses in DOM text.

## 2. Anti-Jitter Frame-by-Frame Capture Rules

1. **Freeze `L.Poll` before frame capture**: Playwright 2× HiDPI `page.screenshot()` takes ~180–250 ms/frame, so recording 300 frames takes ~70 s of wall-clock time and compresses 12–15 live 5 s `L.Poll` refreshes into 5 s (~12× speedup), causing severe digit, card, and chart Y-axis jitter. Wait for initial Dashboard cards and charts to paint, then call `window.L?.Poll?.stop?.()` (or intercept `/ubus/` with fixed fixtures) before entering the 60 fps screenshot loop. Only allow controlled updates in dedicated realtime-graph clips.
2. **Same-DOM Light/Dark radial wipe**: Never record Light and Dark halves in two separate reloads. Toggle `data-darkmode` (`aurora.theme` / `ShadcnSidebar.applyTheme`) on the **same frozen DOM** so every number, chart curve, and card aligns pixel-for-pixel across the circular wipe boundary.
3. **Tabular numerals**: Apply `font-variant-numeric: tabular-nums` on Dashboard KPI figures during capture if live counters would otherwise shift horizontally.

## 3. Mandatory Shot & Pacing Checklist (120 BPM, 1 bar = 2.0 s)

- **Login Page (`2.5–4.5 s`)**: Hold the full first-paint native HTML login screen cleanly after the window entrance settles before clicking `Log in` (show Aurora's silky aurora curtain login and Shadcn's split-screen 3D dotted globe login + `#login-theme-toggle` Light/Dark preview).
- **Desktop Core Flows (`video-director` `flat-ui-film`)**:
  - Match headline layout (`L` / `R`) to the side where the UI action occurs so `push` zooms never overlap text.
  - Check `T` / `B` headline margins on stills (`render.js ... still`) before full render.
  - Aurora: Silky aurora curtain login → Zero-reload SPA switching → `Theme Marketplace` OKLCH presets → Same-DOM radial Dark Mode wipe (`60.7 KiB`).
  - Shadcn: Split-screen 3D globe login (Light + Dark preview) → `5.1×` faster accordion sidebar & icon-rail collapsed popover → Same-DOM radial Dark Mode wipe from `#theme-toggle-btn` (`57.4 KiB`).
- **Mobile Responsive (`390×844` @ `3×`, `isMobile: true, hasTouch: true`)**:
  - Include a dedicated mobile shot for each theme:
    - Aurora: responsive stat stack, mobile navigation drawer, full-screen `⌘K` (`@media (--max-md)`), and floating shortcut toolbar.
    - Shadcn: topbar `#sidebar-hamburger` → slide-in `#sidebar[data-drawer-open="true"]` → responsive cards & Dark Mode toggle.
- **`showcase-ui` Close-up (`12.0 s` = 6 bars)**:
  - Compensate Shot 3 (footer `<kbd>↵</kbd>`) and Shot 4 (wide center) Y-coordinates when `kit.reflow` shrinks panel height: `deltaH = states.rest.rect.h - states.<filtered>.rect.h`.
  - Pass `until: T.results` to `kit.type` so the typing caret disappears once focus moves to the result list.
  - Strip `.is-selected` and `aria-selected` in `kit.reflow` `prepare` so `kit.glide` owns the highlight surface.
  - Inspect `stills/sheet.png` and verify `check.mjs --dir` reports `0 errors` before rendering.

## 4. Compositing, Audio & GitHub README Delivery

- **Unified `1920×1080` 60 fps BT.709**: Render `showcase-ui` at `--scale 1 --workers 6` and `video-director` at `SC=1` for fast rendering and 1:1 zero-resampling concatenation.
- **Audio Mixing & Audit**: Drop `synth.py` `groove` to `level=0` ambient pad during the 12 s `showcase-ui` segment so `ruido` cues stay audible; delay `showcase-ui` audio (`adelay`), mix, and apply constant linear gain to `-15.0 LUFS` (`peak < -1.0 dBFS`). Verify exact frame count, `0` black frames, `0` single-frame flash spikes, and always remind the user to audit audio by ear.
- **GitHub Dual Delivery**:
  - Inline README previews: Homebrew `ffmpeg` lacks `libwebp`; pipe `ffmpeg` RGB frames into Pillow (`Image.save(..., format="WEBP", save_all=True, quality=72, method=4, loop=0)`) to export `960×540` 16 fps animated WebPs (~3.5–4.0 MiB) to:
    - `docs/assets/aurora/preview/theme/preview-demo.webp`
    - `docs/assets/shadcn/preview/preview-demo.webp`
  - Scored `1080p60` MP4 originals: Archive outside git for GitHub Release / PR video attachment uploads.
  - Final repo verification: Confirm `git status` has zero stray studio files and run `corepack pnpm lint:css && corepack pnpm test`.
