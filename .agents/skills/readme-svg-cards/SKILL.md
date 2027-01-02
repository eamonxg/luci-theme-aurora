---
name: readme-svg-cards
description: >-
  Craft and visually verify flagship GitHub README SVG benchmark and metric
  cards (light/dark × bilingual variants) generated from Node scripts. Use when
  designing, updating, or polishing SVG comparison cards for speed, package
  size, CPU, memory, or architecture metrics in any repository README.
---

# Flagship README SVG Benchmark Cards

Design, generate, and visually verify clean, high-signal SVG benchmark cards
that follow "Don't Make Me Think" information hierarchy across light and dark
GitHub themes.

## 1. Information Hierarchy & Ruthless Pruning

- **Top-right 3-KPI pill strip**: Reserve for the 3 highest-impact headline
  outcomes (e.g., Speed + Router CPU + Memory, or Package Size + Render CPU +
  Browser RAM). Never duplicate a metric already repeated in the bars or footer,
  and cut niche single-page sub-metrics when stronger system metrics exist.
- **Left-to-right column grammar (mandatory)**:
  1. Brand/item icon + short name/version on the left.
  2. Proportional horizontal bar track in the middle-left (gradient fill for
     highlighted winners, neutral slate for baseline, mini spark icon on #1).
  3. **All raw data columns grouped side-by-side** (e.g., `IPQ60xx · MT7981 · x86 N100`
     or `APK Size · Unpacked`).
  4. **Comparison / delta badge pill ALWAYS in the rightmost column** (flush to
     right margin), so the reader scans raw data naturally into the highlighted
     conclusion (`5.1×`, `−74%`, `−88.8%`).
- **Optional bottom 3-card impact strip**: When secondary dimensions (like
  client CPU, renderer RAM, and engine script time) complement bar rows, place a
  3-column mini-card row directly above the footer divider using the header
  card's border/surface tokens.

## 2. 4-Variant Generation & GitHub Embedding

- Generate all 4 combinations from a single zero-dependency Node script:
  `{name}-en-light.svg`, `{name}-en-dark.svg`, `{name}-zh-light.svg`,
  `{name}-zh-dark.svg`.
- Embed with `<picture>` + `<source media="(prefers-color-scheme: dark)">` so
  GitHub automatically switches themes.
- Define explicit `light` and `dark` palette maps with verified contrast; never
  rely on transparent-only backgrounds that break in GitHub Dark Dimmed.

## 3. Typography & Layout Guardrails

- Apply `font-variant-numeric: tabular-nums` to all text and use a monospace
  stack for numeric values, headers, versions, and badges.
- Keep ≥ 95–102 px pitch between right-aligned numeric columns (more when
  prefixing headers with mini icons).
- Keep group `title + hint` well left of the first column header (especially in
  English, which runs wider than Chinese), and keep header `subtitle` well left
  of the top-right KPI strip.
- Keep mini-card detail lines concise (use tight arrows like `868→582 ms`) so
  text never touches or overflows the card border.

## 4. Mandatory Visual Verification Gate

Never commit regenerated SVGs without rendering and visually inspecting them:

1. Render at least **ZH light** and **EN dark** (both extremes of width and
   contrast) to scratch PNGs using headless Chrome:
   ```sh
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
     --headless=new --disable-gpu --window-size=880,640 \
     --screenshot=/tmp/card-check.png "file://<abs-path-to-svg>"
   ```
2. Inspect the rendered PNGs with `read_file` and verify:
   - Zero collision between group hints and column headers.
   - Zero clipping of subtitles behind the top-right KPI strip.
   - Zero overflow inside mini-cards or footers.
   - Crisp alignment of right-aligned numbers and flush-right badge pills.
3. Fix any visual flaw in the generator script, re-run, and re-inspect before
   finishing.
