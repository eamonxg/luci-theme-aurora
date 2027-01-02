#!/usr/bin/env node
// README "Lightweight by design" card, paired with gen-speed.mjs. Bun-style
// auto-cycling tabs switch between .apk size (ghost bar = previous release),
// router CPU and browser JS heap, each as one clean logo-led bar chart.

import {
  PALETTES,
  baseStyle,
  canvasDefs,
  emblemDefs,
  esc,
  logoDefs,
  monoWidth,
  renderBackdrop,
  renderEmblem,
  renderLogo,
  renderSheet,
  renderTabs,
  slotDelay,
  writeVariants,
} from "./bench-svg-kit.mjs";

// GitHub Releases .apk sizes in KiB (docs/benchmarks/2027-01-02-release-compare-resources.json)
const PACKAGES = [
  { who: "aurora", name: "luci-theme-aurora", after: 60.7, before: 180.5, pct: "−66.4%" },
  { who: "shadcn", name: "luci-theme-shadcn", after: 57.4, before: 512.3, pct: "−88.8%" },
  { who: "config", name: "luci-app-aurora-config", after: 95.0, before: 135.2, pct: "−29.8%" },
];

// IPQ60xx ARM router resource runs (docs/benchmarks/2027-01-02-ipq60xx-resources.json)
const THEMES = {
  cpu: { aurora: 1030, shadcn: 1030, bootstrap: 8610 },
  heap: { aurora: 3.92, shadcn: 3.89, bootstrap: 6.09 },
};

const COPY = {
  en: {
    title: "Lightweight by design",
    sub: "Smaller packages, less router CPU and browser memory",
    tabs: [".apk size", "Router CPU", "JS heap"],
    slots: [
      ["Package size", "GitHub Releases, new vs. previous · 828 → 213 KiB total"],
      ["Router CPU time", "IPQ60xx · 14 page switches · uhttpd + rpcd + ubusd"],
      ["Page memory", "GC'd browser JS heap · steady across 30 switches"],
    ],
    names: { aurora: "Aurora", shadcn: "Shadcn", bootstrap: "Default" },
    vers: { aurora: "v1.5", shadcn: "v0.7", bootstrap: "Bootstrap" },
    baseline: "baseline",
    heroes: [
      ["−74%", "smaller in total"],
      ["−88%", "less router CPU"],
      ["−36%", "less JS heap"],
    ],
    foot: "Hatched bars show the previous release · raw data in docs/benchmarks",
  },
  zh: {
    title: "轻量化设计",
    sub: "更小的安装包，更省的路由器 CPU 与浏览器内存",
    tabs: ["安装包", "路由 CPU", "页面内存"],
    slots: [
      ["编译包体积", "GitHub Releases 新版 vs 旧版 · 3 包合计 828 → 213 KiB"],
      ["路由器 CPU 耗时", "IPQ60xx 硬路由 · 连切 14 页 · uhttpd + rpcd + ubusd 累计"],
      ["页面内存", "浏览器 GC 后 JS 堆 · 连切 30 页平稳无泄漏"],
    ],
    names: { aurora: "Aurora", shadcn: "Shadcn", bootstrap: "官方默认" },
    vers: { aurora: "v1.5", shadcn: "v0.7", bootstrap: "Bootstrap" },
    baseline: "基准",
    heroes: [
      ["−74%", "3 包合计瘦身"],
      ["−88%", "路由 CPU 更省"],
      ["−36%", "页面内存更省"],
    ],
    foot: "斜纹条为旧版体积 · 原始数据见 docs/benchmarks",
  },
};

const ORDER = ["aurora", "shadcn", "bootstrap"];

function renderPanel(lang, mode) {
  const p = PALETTES[mode];
  const c = COPY[lang];

  const W = 840;
  const pad = 32;
  const barX = 244;
  const barMax = 280;
  const ruleX = 668;
  const barH = 16;
  const top = 112;
  const rowPitch = 42;
  const H = 324;

  const tabs = renderTabs({ x: W - pad - 272, y: 31, tabW: 88, labels: c.tabs, p });

  const slotHeader = (i) => {
    const [title, hint] = c.slots[i];
    return `    <text x="${pad}" y="${top + 12}"><tspan class="c-title">${esc(title)}</tspan><tspan class="c-hint" dx="10">${esc(hint)}</tspan></text>`;
  };

  const rowY = (ri) => top + 28 + ri * rowPitch;

  // Slot 0 — package size with ghost (previous release) bars
  const maxKib = Math.max(...PACKAGES.map((pkg) => pkg.before));
  const pkgClips = [];
  const pkgSvg = PACKAGES.map((pkg, ri) => {
    const ry = rowY(ri);
    const by = ry + 4;
    const oldW = Math.round((pkg.before / maxKib) * barMax);
    const newW = Math.max(10, Math.round((pkg.after / maxKib) * barMax));
    const delay = slotDelay(0, ri * 0.08);
    const pct = pkg.pct; // byte-exact ratios from the release benchmark
    const newLabel = `${pkg.after.toFixed(1)} KiB`;
    const vx = barX + oldW + 10;
    const fill = pkg.who === "shadcn" ? p.shadcnBar : "url(#auroraGrad)";
    const parts = [
      renderLogo(pkg.who, pad, ry, 24, p),
      `    <text class="pkg mono" x="${pad + 34}" y="${ry + 16.5}">${esc(pkg.name)}</text>`,
      `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${oldW}" height="${barH}" rx="4" fill="${p.ghostFill}"/>`,
      `    <rect class="bar" style="animation-delay:${delay}s" x="${barX + 0.5}" y="${by + 0.5}" width="${oldW - 1}" height="${barH - 1}" rx="4" fill="url(#ghostHatch)" stroke="${p.ghostStroke}" stroke-dasharray="3 2"/>`,
    ];
    if (pkg.who !== "shadcn") {
      const clipId = `clip-pkg-${ri}`;
      pkgClips.push(
        `    <clipPath id="${clipId}"><rect x="${barX}" y="${by}" width="${newW}" height="${barH}" rx="4"/></clipPath>`,
      );
      parts.push(
        `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by + 3}" width="${newW}" height="${barH - 2}" rx="4" fill="${p.auroraGlow}" filter="url(#barGlow)"/>`,
        `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${newW}" height="${barH}" rx="4" fill="${fill}"/>`,
        `    <g clip-path="url(#${clipId})"><rect class="shimmer" style="animation-delay:${delay}s" x="${barX - 10}" y="${by}" width="60" height="${barH}" fill="url(#shimmerGrad)" opacity="0"/></g>`,
      );
    } else {
      parts.push(
        `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${newW}" height="${barH}" rx="4" fill="${fill}"/>`,
      );
    }
    parts.push(
      `    <text class="pop mono val" style="animation-delay:${delay}s" x="${vx}" y="${ry + 16.5}">${esc(newLabel)}</text>`,
      `    <text class="pop mono win" style="animation-delay:${delay}s" x="${(vx + monoWidth(newLabel, 13) + 10).toFixed(1)}" y="${ry + 16}">${esc(pct)}</text>`,
    );
    return parts.join("\n");
  }).join("\n");

  // Slots 1 & 2 — theme comparisons (router CPU, JS heap)
  const themeClips = [];
  const themeSlot = (si, data, fmt) => {
    const max = Math.max(...ORDER.map((who) => data[who]));
    return ORDER.map((who, ri) => {
      const v = data[who];
      const ry = rowY(ri);
      const by = ry + 4;
      const bw = Math.max(10, Math.round((v / max) * barMax));
      const delay = slotDelay(si, ri * 0.08);
      const isBase = who === "bootstrap";
      const label = fmt(v);
      const vx = barX + bw + 10;
      const parts = [
        renderLogo(who, pad, ry, 24, p),
        `    <text x="${pad + 34}" y="${ry + 16.5}"><tspan class="${isBase ? "name-base" : "name"}">${esc(c.names[who])}</tspan><tspan class="ver mono" dx="7">${esc(c.vers[who])}</tspan></text>`,
      ];
      if (who === "aurora") {
        const clipId = `clip-t${si}`;
        themeClips.push(
          `    <clipPath id="${clipId}"><rect x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4"/></clipPath>`,
        );
        parts.push(
          `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by + 3}" width="${bw}" height="${barH - 2}" rx="4" fill="${p.auroraGlow}" filter="url(#barGlow)"/>`,
          `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4" fill="url(#auroraGrad)"/>`,
          `    <g clip-path="url(#${clipId})"><rect class="shimmer" style="animation-delay:${delay}s" x="${barX - 10}" y="${by}" width="80" height="${barH}" fill="url(#shimmerGrad)" opacity="0"/></g>`,
        );
      } else {
        parts.push(
          `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4" fill="${isBase ? p.baseBar : p.shadcnBar}"/>`,
        );
      }
      parts.push(
        `    <text class="pop mono ${isBase ? "val-base" : "val"}" style="animation-delay:${delay}s" x="${vx}" y="${ry + 16.5}">${esc(label)}</text>`,
      );
      const after = (vx + monoWidth(label, 13) + 10).toFixed(1);
      if (!isBase) {
        const pct = `−${Math.round((1 - v / data.bootstrap) * 100)}%`;
        parts.push(
          `    <text class="pop mono win" style="animation-delay:${delay}s" x="${after}" y="${ry + 16}">${esc(pct)}</text>`,
        );
      }
      return parts.join("\n");
    }).join("\n");
  };

  const slots = [
    pkgSvg,
    themeSlot(1, THEMES.cpu, (v) => `${(v / 1000).toFixed(2)} s`),
    themeSlot(2, THEMES.heap, (v) => `${v.toFixed(2)} MiB`),
  ];

  const slotsSvg = slots
    .map((body, i) =>
      [
        `  <g class="slot" style="animation-delay:${slotDelay(i)}s"${i === 0 ? "" : ` opacity="0"`}>`,
        tabs.active(i),
        slotHeader(i),
        `    <g class="hero" style="animation-delay:${slotDelay(i, 0.1)}s">`,
        `      <text class="hero-num mono" x="${W - pad - 4}" y="${top + 90}" text-anchor="end" fill="url(#heroGrad)">${esc(c.heroes[i][0])}</text>`,
        `      <text class="hero-lbl" x="${W - pad - 4}" y="${top + 114}" text-anchor="end">${esc(c.heroes[i][1])}</text>`,
        `    </g>`,
        body,
        `  </g>`,
      ].join("\n"),
    )
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">`,
    `  <defs>`,
    canvasDefs(W, H, p),
    logoDefs(),
    emblemDefs("feather"),
    pkgClips.join("\n"),
    themeClips.join("\n"),
    `  </defs>`,
    baseStyle(p, { pillShift: tabs.shift, shimmerTravel: 420 }),
    `  <g clip-path="url(#canvasClip)">`,
    renderBackdrop(W, H, p),
    renderEmblem("feather", pad, 26),
    `    <text class="h-title" x="${pad + 58}" y="46">${esc(c.title)}</text>`,
    `    <text class="h-sub" x="${pad + 58}" y="66">${esc(c.sub)}</text>`,
    tabs.svg,
    renderSheet(16, 92, W - 32, 180, p),
    `    <line x1="${ruleX}" y1="${top + 30}" x2="${ruleX}" y2="${top + 132}" stroke="${p.rule}" stroke-width="1.5"/>`,
    slotsSvg,
    `    <text class="foot" x="${pad}" y="${H - 22}">${esc(c.foot)}</text>`,
    `  </g>`,
    `  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="15.5" fill="none" stroke="${p.border}"/>`,
    `</svg>`,
    ``,
  ].join("\n");
}

writeVariants("footprint", renderPanel);
