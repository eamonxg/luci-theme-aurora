#!/usr/bin/env node
// README "Built for speed" benchmark card, styled after bun.sh's benchmark
// charts: one clean horizontal bar chart per scenario, brand logos per row,
// an "N× slower" callout for the stock theme, and device tabs that auto-cycle
// (IPQ60xx → MT7981 → x86 N100) with bars re-growing on every switch.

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

const DEVICES = ["IPQ60xx", "MT7981", "x86 N100"];

// Milliseconds per device: [IPQ60xx, MT7981, x86 N100] (docs/benchmarks/2027-01-02-*)
const CHARTS = [
  {
    id: "switch",
    series: {
      aurora: [120.8, 75, 65],
      shadcn: [111.8, 89, 59],
      bootstrap: [574.4, 397, 92],
    },
  },
  {
    id: "login",
    series: {
      aurora: [193.9, 127, 46],
      shadcn: [169.6, 97, 48],
      bootstrap: [568.7, 670, 88],
    },
  },
];

const COPY = {
  en: {
    title: "Built for speed",
    sub: "Measured on real OpenWrt routers vs. the stock theme",
    charts: {
      switch: ["Page switch", "click a menu item → page interactive"],
      login: ["Login page", "open router URL → password box ready"],
    },
    names: { aurora: "Aurora", shadcn: "Shadcn", bootstrap: "Default" },
    vers: { aurora: "v1.5", shadcn: "v0.7", bootstrap: "Bootstrap" },
    heroLbl: "faster than stock",
    foot: "Lower is better · tabs cycle through IPQ60xx, MT7981 and x86 N100 · raw data in docs/benchmarks",
  },
  zh: {
    title: "为速度而生",
    sub: "OpenWrt 真机实测 · 对比官方默认主题",
    charts: {
      switch: ["切换页面", "点击菜单 → 新页面可操作"],
      login: ["打开登录页", "输入网址 → 可以输入密码"],
    },
    names: { aurora: "Aurora", shadcn: "Shadcn", bootstrap: "官方默认" },
    vers: { aurora: "v1.5", shadcn: "v0.7", bootstrap: "Bootstrap" },
    heroLbl: "比官方默认快",
    foot: "越短越快 · 标签自动轮播 IPQ60xx / MT7981 / x86 N100 · 原始数据见 docs/benchmarks",
  },
};

const ORDER = ["aurora", "shadcn", "bootstrap"];

function renderPanel(lang, mode) {
  const p = PALETTES[mode];
  const c = COPY[lang];

  const W = 840;
  const pad = 32;
  const barX = 204;
  const barMax = 330;
  const ruleX = 652;
  const barH = 16;
  const rowPitch = 40;

  const chartTop = [112, 284];
  const H = 484;

  const tabs = renderTabs({ x: W - pad - 272, y: 31, tabW: 88, labels: DEVICES, p });

  // Static row labels (logos + names never change between tabs)
  const labelsSvg = CHARTS.map((chart, ci) => {
    const top = chartTop[ci];
    const [title, hint] = c.charts[chart.id];
    const rows = ORDER.map((who, ri) => {
      const ry = top + 28 + ri * rowPitch;
      const nameCls = who === "bootstrap" ? "name-base" : "name";
      return [
        renderLogo(who, pad, ry, 24, p),
        `    <text x="${pad + 34}" y="${ry + 16.5}"><tspan class="${nameCls}">${esc(c.names[who])}</tspan><tspan class="ver mono" dx="7">${esc(c.vers[who])}</tspan></text>`,
      ].join("\n");
    }).join("\n");
    return [
      `    <text x="${pad}" y="${top + 12}"><tspan class="c-title">${esc(title)}</tspan><tspan class="c-hint" dx="10">${esc(hint)}</tspan></text>`,
      rows,
      `    <line x1="${ruleX}" y1="${top + 30}" x2="${ruleX}" y2="${top + 128}" stroke="${p.rule}" stroke-width="1.5"/>`,
    ].join("\n");
  }).join("\n");

  // Per-device animated layers: bars, values, callouts, active tab label
  const slotsSvg = DEVICES.map((_, di) => {
    const clips = [];
    const body = CHARTS.map((chart, ci) => {
      const top = chartTop[ci];
      const vals = ORDER.map((who) => chart.series[who][di]);
      const max = Math.max(...vals);
      const best = Math.min(vals[0], vals[1]);
      const bestWho = vals[0] <= vals[1] ? "aurora" : "shadcn";
      const heroDelay = slotDelay(di, ci * 0.15 + 0.1);
      const hero = [
        `    <g class="hero" style="animation-delay:${heroDelay}s">`,
        `      <text class="hero-num mono" x="${W - pad - 4}" y="${top + 86}" text-anchor="end" fill="url(#heroGrad)">${(vals[2] / best).toFixed(1)}×</text>`,
        `      <text class="hero-lbl" x="${W - pad - 4}" y="${top + 110}" text-anchor="end">${esc(c.heroLbl)}</text>`,
        `    </g>`,
      ].join("\n");
      return hero + "\n" + ORDER.map((who, ri) => {
        const v = chart.series[who][di];
        const ry = top + 28 + ri * rowPitch;
        const by = ry + 4;
        const bw = Math.max(10, Math.round((v / max) * barMax));
        const delay = slotDelay(di, ci * 0.15 + ri * 0.08);
        const label = `${Math.round(v)} ms`;
        const vx = barX + bw + 10;
        const parts = [];

        if (who === "aurora") {
          const clipId = `clip-${di}-${ci}`;
          clips.push(
            `    <clipPath id="${clipId}"><rect x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4"/></clipPath>`,
          );
          parts.push(
            `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by + 3}" width="${bw}" height="${barH - 2}" rx="4" fill="${p.auroraGlow}" filter="url(#barGlow)"/>`,
            `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4" fill="url(#auroraGrad)"/>`,
            `    <g clip-path="url(#${clipId})"><rect class="shimmer" style="animation-delay:${delay}s" x="${barX - 10}" y="${by}" width="80" height="${barH}" fill="url(#shimmerGrad)" opacity="0"/></g>`,
          );
        } else {
          const fill = who === "shadcn" ? p.shadcnBar : p.baseBar;
          parts.push(
            `    <rect class="bar" style="animation-delay:${delay}s" x="${barX}" y="${by}" width="${bw}" height="${barH}" rx="4" fill="${fill}"/>`,
          );
        }

        const isBase = who === "bootstrap";
        parts.push(
          `    <text class="pop mono ${isBase ? "val-base" : "val"}" style="animation-delay:${delay}s" x="${vx}" y="${ry + 16.5}">${esc(label)}</text>`,
        );
        const afterVal = vx + monoWidth(label, 13) + 10;
        if (!isBase && who === bestWho) {
          parts.push(
            `    <g class="pop" style="animation-delay:${delay}s"><path class="spark" d="M${(afterVal + 4.2).toFixed(1)} ${ry + 5}l-4.2 6.2h2.9l-.8 4.8 4.6-6.2h-3l.5-4.8z" fill="${p.spark}"/></g>`,
          );
        }
        return parts.join("\n");
      }).join("\n");
    }).join("\n");

    const hidden = di === 0 ? "" : ` opacity="0"`;
    return {
      clips: clips.join("\n"),
      svg: [
        `  <g class="slot" style="animation-delay:${slotDelay(di)}s"${hidden}>`,
        tabs.active(di),
        body,
        `  </g>`,
      ].join("\n"),
    };
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">`,
    `  <defs>`,
    canvasDefs(W, H, p),
    logoDefs(),
    emblemDefs("bolt"),
    ...slotsSvg.map((s) => s.clips),
    `  </defs>`,
    baseStyle(p, { pillShift: tabs.shift, shimmerTravel: 480 }),
    `  <g clip-path="url(#canvasClip)">`,
    renderBackdrop(W, H, p),
    renderEmblem("bolt", pad, 26),
    `    <text class="h-title" x="${pad + 58}" y="46">${esc(c.title)}</text>`,
    `    <text class="h-sub" x="${pad + 58}" y="66">${esc(c.sub)}</text>`,
    tabs.svg,
    renderSheet(16, 92, W - 32, 344, p),
    `    <line x1="${pad}" y1="${chartTop[1] - 22}" x2="${W - pad}" y2="${chartTop[1] - 22}" stroke="${p.rule}"/>`,
    labelsSvg,
    ...slotsSvg.map((s) => s.svg),
    `    <text class="foot" x="${pad}" y="${H - 22}">${esc(c.foot)}</text>`,
    `  </g>`,
    `  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="15.5" fill="none" stroke="${p.border}"/>`,
    `</svg>`,
    ``,
  ].join("\n");
}

writeVariants("speed", renderPanel);
