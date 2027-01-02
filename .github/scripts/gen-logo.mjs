#!/usr/bin/env node
// Animated README hero logo lockup (Aurora mark + vector wordmark) in light
// and dark variants. Pure CSS animations (no JS, no external fonts) so GitHub
// renders the flowing Northern Lights gradient, soft ambient halo, levitating
// emblem, specular sweep, and micro-sparkles natively inside <img>/<picture>,
// while staying crisp and static-safe under prefers-reduced-motion.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const assetDir = resolve(here, "../../.github/assets");

// Original Aurora emblem paths (docs/assets/aurora/logo/logo.svg, bbox 279.9..755.6 x 292..708)
const ARCH_D =
  "M314.81 565L421.42 359C435.39 332 456.09 292 512 292C567.91 292 588.61 332 602.58 359L750.86 645.52A42.81 42.81 0 0 1 712.85 708A42.81 42.81 0 0 1 674.83 684.87L586.93 515.02L557.12 517.34L566.12 495.34A9 9 0 0 0 570.37 483.02L531.57 408.06C530.43 405.85 529.28 403.64 527.76 401.69A20 20 0 0 0 512 394A20 20 0 0 0 496.24 401.69C494.72 403.64 493.57 405.85 492.43 408.06L405.47 576.08A11 11 0 0 0 419.84 591.13L414.84 611.13L327.81 597Z";
const FOLDS_D =
  "M331 533.71C310.3 573.71 346 622 411 595C415.79 593.01 420.43 590.91 424.96 588.7M711.6 569.65C689.95 527.82 627.94 553.71 563.81 598.58";
const WAVE_D =
  "M291 611L331 533.71C310.3 573.71 346 622 411 595C498 558.86 540 484 616 484C654 484 676.52 501.87 691.09 530.02L711.6 569.65C687.28 522.65 612 561.14 540 616C462 675.43 402 708 352 708C304.75 708 279.09 683.33 279.93 649.71C280.39 631.5 288.48 615.87 291 611Z";

// Exact vector outlines of "Aurora" (bbox x=[0.84..190.55], y=[-45.45..0.67])
const WORDMARK_PATHS = [
  "M0.84 0L17.09 -45.45L23.94 -45.45L23.94 -37.37L21.58 -37.37L9.35 0ZM9.08 -11.75L11.25 -18.02L32.07 -18.02L34.24 -11.75ZM33.94 0L21.74 -37.37L21.74 -45.45L26.23 -45.45L42.46 0Z",
  "M57.41 0.67Q53.75 0.67 51.17 -0.84Q48.59 -2.34 47.24 -5.14Q45.88 -7.94 45.88 -11.79L45.88 -33.39L53.72 -33.39L53.72 -13.36Q53.72 -9.8 55.39 -7.87Q57.06 -5.94 60.41 -5.94Q62.1 -5.94 63.46 -6.52Q64.81 -7.1 65.79 -8.17Q66.77 -9.23 67.28 -10.73Q67.8 -12.23 67.8 -14.04L67.8 -33.39L75.63 -33.39L75.63 0L67.8 0L67.8 -5.23L67.63 -5.23Q66.76 -3.46 65.34 -2.13Q63.91 -0.8 61.93 -0.06Q59.95 0.67 57.41 0.67Z",
  "M82.62 0L82.62 -33.39L90.45 -33.39L90.45 -27.63L90.62 -27.63Q91.39 -30.64 93.39 -32.35Q95.39 -34.06 98.27 -34.06Q99.02 -34.06 99.67 -33.97Q100.32 -33.87 100.76 -33.75L100.76 -26.67Q100.29 -26.87 99.43 -26.99Q98.58 -27.12 97.57 -27.12Q95.36 -27.12 93.76 -26.21Q92.15 -25.31 91.3 -23.58Q90.45 -21.85 90.45 -19.38L90.45 0Z",
  "M118.86 0.67Q113.95 0.67 110.32 -1.42Q106.69 -3.52 104.7 -7.41Q102.7 -11.31 102.7 -16.69L102.7 -16.75Q102.7 -22.12 104.72 -26Q106.73 -29.88 110.36 -31.97Q113.99 -34.06 118.84 -34.06Q123.71 -34.06 127.34 -31.97Q130.97 -29.89 132.99 -26.01Q135 -22.14 135 -16.75L135 -16.69Q135 -11.28 133 -7.39Q131 -3.51 127.38 -1.42Q123.76 0.67 118.86 0.67ZM118.89 -5.68Q121.38 -5.68 123.2 -6.97Q125.02 -8.26 126.02 -10.73Q127.02 -13.19 127.02 -16.69L127.02 -16.75Q127.02 -20.23 126.01 -22.69Q125 -25.14 123.16 -26.43Q121.32 -27.72 118.84 -27.72Q116.4 -27.72 114.56 -26.42Q112.71 -25.12 111.7 -22.68Q110.68 -20.23 110.68 -16.75L110.68 -16.69Q110.68 -13.19 111.69 -10.73Q112.7 -8.26 114.55 -6.97Q116.39 -5.68 118.89 -5.68Z",
  "M140.62 0L140.62 -33.39L148.45 -33.39L148.45 -27.63L148.62 -27.63Q149.38 -30.64 151.38 -32.35Q153.39 -34.06 156.27 -34.06Q157.02 -34.06 157.67 -33.97Q158.32 -33.87 158.76 -33.75L158.76 -26.67Q158.29 -26.87 157.43 -26.99Q156.58 -27.12 155.57 -27.12Q153.36 -27.12 151.76 -26.21Q150.15 -25.31 149.3 -23.58Q148.45 -21.85 148.45 -19.38L148.45 0Z",
  "M172.49 0.57Q169.17 0.57 166.65 -0.71Q164.13 -1.99 162.72 -4.27Q161.31 -6.55 161.31 -9.52L161.31 -9.57Q161.31 -12.55 162.8 -14.69Q164.29 -16.83 167.13 -18.07Q169.96 -19.31 173.99 -19.56L186.77 -20.33L186.77 -15.16L175.1 -14.41Q172.21 -14.24 170.67 -13.05Q169.13 -11.85 169.13 -9.87L169.13 -9.82Q169.13 -7.77 170.68 -6.6Q172.24 -5.42 174.83 -5.42Q177.08 -5.42 178.86 -6.33Q180.64 -7.24 181.68 -8.82Q182.72 -10.4 182.72 -12.37L182.72 -22.4Q182.72 -24.92 181.13 -26.37Q179.54 -27.83 176.56 -27.83Q173.78 -27.83 172.11 -26.65Q170.44 -25.47 170.05 -23.63L169.98 -23.34L162.72 -23.34L162.75 -23.7Q163.01 -26.68 164.74 -29.02Q166.47 -31.36 169.54 -32.71Q172.6 -34.06 176.84 -34.06Q181.02 -34.06 184.09 -32.68Q187.16 -31.31 188.86 -28.81Q190.55 -26.32 190.55 -22.96L190.55 0L182.72 0L182.72 -5.13L182.55 -5.13Q181.6 -3.39 180.08 -2.1Q178.56 -0.82 176.63 -0.13Q174.71 0.57 172.49 0.57Z",
];

// 10-step soft ribbon crease shadow matching logo.svg's contact shading
const CONTACT_STEPS = [
  [44, 0.008],
  [38, 0.015],
  [32, 0.023],
  [26, 0.032],
  [20, 0.042],
  [15, 0.053],
  [10.5, 0.064],
  [6.5, 0.076],
  [3.5, 0.088],
  [1.5, 0.098],
];

const THEMES = {
  light: {
    // Soft luminous Northern Lights veil tailored for GitHub's white canvas
    haloA: ["#25DE9C", 0.22],
    haloB: ["#1CB7F9", 0.19],
    haloC: ["#7146F1", 0.16],
    // Seamless flowing wordmark spectrum (at t=0: teal A -> sky uro -> violet ra)
    wordStops: [
      "#0EC4AE",
      "#0EBCD4",
      "#1B9DF8",
      "#5264F7",
      "#704AEF",
      "#3692FA",
      "#0EC4AE",
    ],
    // Subtle translucent flow overlay across the A-mark
    markFlowOpacity: 0.48,
    shimmerOpacity: 0.78,
    sparkA: "#10B981",
    sparkB: "#0EA5E9",
    sparkC: "#7C5CFF",
  },
  dark: {
    // Richer Northern Lights glow tailored for GitHub Dark / Dark Dimmed
    haloA: ["#25DE9C", 0.30],
    haloB: ["#1CB7F9", 0.26],
    haloC: ["#7C5CFF", 0.28],
    // Lifted luminous wordmark spectrum for crisp contrast on #0d1117
    wordStops: [
      "#2BE5AA",
      "#18D8DF",
      "#36BFFF",
      "#6B83FF",
      "#9473FF",
      "#3CB8FF",
      "#2BE5AA",
    ],
    markFlowOpacity: 0.52,
    shimmerOpacity: 0.85,
    sparkA: "#34D399",
    sparkB: "#38BDF8",
    sparkC: "#A78BFA",
  },
};

function haloGrad(id, [color, peak]) {
  return [
    `    <radialGradient id="${id}" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="${color}" stop-opacity="${peak}"/>`,
    `      <stop offset="42%" stop-color="${color}" stop-opacity="${(peak * 0.52).toFixed(3)}"/>`,
    `      <stop offset="74%" stop-color="${color}" stop-opacity="${(peak * 0.14).toFixed(3)}"/>`,
    `      <stop offset="100%" stop-color="${color}" stop-opacity="0"/>`,
    `    </radialGradient>`,
  ].join("\n");
}

function renderSpark(cx, cy, r, fill, cls, delay) {
  const ir = (r * 0.26).toFixed(2);
  const d = `M0 ${-r}C${ir} ${-ir} ${ir} ${-ir} ${r} 0C${ir} ${ir} ${ir} ${ir} 0 ${r}C${-ir} ${ir} ${-ir} ${ir} ${-r} 0C${-ir} ${-ir} ${-ir} ${-ir} 0 ${-r}Z`;
  return [
    `  <g transform="translate(${cx}, ${cy})">`,
    `    <path class="${cls}" style="animation-delay:${delay}s" d="${d}" fill="${fill}"/>`,
    `  </g>`,
  ].join("\n");
}

function renderLogo(mode) {
  const t = THEMES[mode];
  const W = 380;
  const H = 108;

  // Seamless 2-period tiled horizontal gradient (period = 240 units) so
  // translateX(0 -> -240) loops continuously with zero jump.
  const wordGradStops = [];
  const baseStops = t.wordStops;
  const segs = baseStops.length - 1;
  for (let rep = 0; rep < 2; rep++) {
    for (let i = 0; i < segs; i++) {
      const pct = ((rep * segs + i) / (segs * 2)) * 100;
      wordGradStops.push(
        `      <stop offset="${pct.toFixed(1)}%" stop-color="${baseStops[i]}"/>`,
      );
    }
  }
  wordGradStops.push(
    `      <stop offset="100%" stop-color="${baseStops[0]}"/>`,
  );

  // Seamless 2-period diagonal flow for the A-mark ribbon
  const markFlowStops = [
    ["0%", "#25DE9C"],
    ["16%", "#0FCECE"],
    ["32%", "#1CB7F9"],
    ["46%", "#7146F1"],
    ["50%", "#25DE9C"],
    ["66%", "#0FCECE"],
    ["82%", "#1CB7F9"],
    ["96%", "#7146F1"],
    ["100%", "#25DE9C"],
  ]
    .map(([off, col]) => `      <stop offset="${off}" stop-color="${col}"/>`)
    .join("\n");

  const wordPathsSvg = WORDMARK_PATHS.map((d) => `      <path d="${d}"/>`).join(
    "\n",
  );
  const contactSvg = CONTACT_STEPS.map(
    ([sw, op]) =>
      `        <use href="#folds" stroke-width="${sw}" stroke-opacity="${op}"/>`,
  ).join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Aurora">`,
    `  <defs>`,
    haloGrad("haloA", t.haloA),
    haloGrad("haloB", t.haloB),
    haloGrad("haloC", t.haloC),
    // Authentic Aurora emblem gradients
    `    <radialGradient id="auLeg" gradientUnits="userSpaceOnUse" cx="557" cy="302" r="426">`,
    `      <stop offset="0" stop-color="#25DE9C"/>`,
    `      <stop offset="0.14" stop-color="#22DBAB"/>`,
    `      <stop offset="0.36" stop-color="#0FCECE"/>`,
    `      <stop offset="0.56" stop-color="#1CB7F9"/>`,
    `      <stop offset="0.72" stop-color="#328CFD"/>`,
    `      <stop offset="0.86" stop-color="#516BFC"/>`,
    `      <stop offset="1" stop-color="#7146F1"/>`,
    `    </radialGradient>`,
    `    <radialGradient id="auCrown" gradientUnits="userSpaceOnUse" cx="359" cy="581" r="290">`,
    `      <stop offset="0" stop-color="#5E47EB"/>`,
    `      <stop offset="0.16" stop-color="#594EED"/>`,
    `      <stop offset="0.4" stop-color="#417CFF"/>`,
    `      <stop offset="0.66" stop-color="#1CB7F9"/>`,
    `      <stop offset="0.88" stop-color="#0FCECE" stop-opacity="0.45"/>`,
    `      <stop offset="1" stop-color="#0FCECE" stop-opacity="0"/>`,
    `    </radialGradient>`,
    `    <linearGradient id="auSweep" gradientUnits="userSpaceOnUse" x1="314" y1="666" x2="690" y2="500">`,
    `      <stop offset="0" stop-color="#14C1C6"/>`,
    `      <stop offset="0.24" stop-color="#1ADDB1"/>`,
    `      <stop offset="0.46" stop-color="#25DE9C"/>`,
    `      <stop offset="0.72" stop-color="#10C9DE"/>`,
    `      <stop offset="1" stop-color="#5190FF"/>`,
    `    </linearGradient>`,
    `    <linearGradient id="auShade" gradientUnits="userSpaceOnUse" x1="328" y1="582" x2="673" y2="552">`,
    `      <stop offset="0" stop-color="#1F125A" stop-opacity="0.30"/>`,
    `      <stop offset="0.5" stop-color="#1B1662" stop-opacity="0.33"/>`,
    `      <stop offset="1" stop-color="#211672" stop-opacity="0.33"/>`,
    `    </linearGradient>`,
    // Flowing Northern Lights ribbons
    `    <linearGradient id="markFlow" x1="0%" y1="0%" x2="100%" y2="0%">`,
    markFlowStops,
    `    </linearGradient>`,
    `    <linearGradient id="wordFlow" x1="0%" y1="0%" x2="100%" y2="0%">`,
    wordGradStops.join("\n"),
    `    </linearGradient>`,
    // Specular sheen sweeping across emblem and wordmark
    `    <linearGradient id="sheen" x1="0%" y1="0%" x2="100%" y2="25%">`,
    `      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>`,
    `      <stop offset="42%" stop-color="#ffffff" stop-opacity="0"/>`,
    `      <stop offset="50%" stop-color="#ffffff" stop-opacity="${t.shimmerOpacity}"/>`,
    `      <stop offset="58%" stop-color="#ffffff" stop-opacity="0"/>`,
    `      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>`,
    `    </linearGradient>`,
    // Emblem geometry & clips
    `    <path id="arch" d="${ARCH_D}"/>`,
    `    <path id="folds" d="${FOLDS_D}"/>`,
    `    <path id="wave" d="${WAVE_D}"/>`,
    `    <clipPath id="archClip"><use href="#arch"/></clipPath>`,
    `    <clipPath id="waveClip"><use href="#wave"/></clipPath>`,
    `    <clipPath id="markClip"><use href="#arch"/><use href="#wave"/></clipPath>`,
    // Vector wordmark clip
    `    <clipPath id="wordClip">`,
    wordPathsSvg,
    `    </clipPath>`,
    `  </defs>`,
    `  <style>`,
    `    .halo-a { animation: haloA 7.2s ease-in-out infinite alternate; }`,
    `    .halo-b { animation: haloB 8.8s ease-in-out infinite alternate; }`,
    `    .halo-c { animation: haloC 10.4s ease-in-out infinite alternate; }`,
    `    .float { animation: float 4.6s ease-in-out infinite; }`,
    `    .mark-flow { animation: markFlow 5.8s linear infinite; }`,
    `    .wave-flow { animation: waveFlow 4.8s linear infinite; }`,
    `    .word-flow { animation: wordFlow 6.4s linear infinite; }`,
    `    .mark-sheen { animation: markSheen 5.4s cubic-bezier(0.4, 0, 0.2, 1) infinite; }`,
    `    .word-sheen { animation: wordSheen 5.4s cubic-bezier(0.4, 0, 0.2, 1) infinite; }`,
    `    .spark { animation: twinkle 3.6s ease-in-out infinite; }`,
    `    @keyframes haloA { from { transform: translate(-10px, -2px); opacity: 0.78; } to { transform: translate(14px, 3px); opacity: 1; } }`,
    `    @keyframes haloB { from { transform: translate(12px, 3px); opacity: 0.82; } to { transform: translate(-14px, -3px); opacity: 1; } }`,
    `    @keyframes haloC { from { transform: translate(8px, -3px); opacity: 0.75; } to { transform: translate(-12px, 3px); opacity: 1; } }`,
    `    @keyframes float { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-2.6px); } }`,
    `    @keyframes markFlow { from { transform: translateX(0px); } to { transform: translateX(-600px); } }`,
    `    @keyframes waveFlow { from { transform: translateX(-600px); } to { transform: translateX(0px); } }`,
    `    @keyframes wordFlow { from { transform: translateX(0px); } to { transform: translateX(-300px); } }`,
    `    @keyframes markSheen { 0%, 6% { transform: translateX(-340px); opacity: 0; } 10% { opacity: 1; } 26% { transform: translateX(620px); opacity: 1; } 30%, 100% { transform: translateX(620px); opacity: 0; } }`,
    `    @keyframes wordSheen { 0%, 20% { transform: translateX(-120px); opacity: 0; } 24% { opacity: 1; } 52% { transform: translateX(250px); opacity: 1; } 56%, 100% { transform: translateX(250px); opacity: 0; } }`,
    `    @keyframes twinkle { 0%, 100% { transform: scale(0.35) rotate(0deg); opacity: 0.2; } 50% { transform: scale(1) rotate(22deg); opacity: 0.95; } }`,
    `    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } .mark-sheen, .word-sheen { opacity: 0 !important; } }`,
    `  </style>`,
    // 1. Drifting Northern Lights aura (bounded strictly inside 380x108 so it never clips)
    `  <g>`,
    `    <ellipse class="halo-a" cx="98" cy="54" rx="76" ry="44" fill="url(#haloA)"/>`,
    `    <ellipse class="halo-b" cx="192" cy="54" rx="88" ry="42" fill="url(#haloB)"/>`,
    `    <ellipse class="halo-c" cx="276" cy="54" rx="78" ry="42" fill="url(#haloC)"/>`,
    `  </g>`,
    // 2. Living Aurora A-mark (scaled 0.135 -> 64.2 x 56.2, centered vertically at y=54.1)
    `  <g transform="translate(54, 26)">`,
    `    <g class="float">`,
    `      <g transform="scale(0.135) translate(-280, -292)">`,
    `        <use href="#arch" fill="url(#auLeg)"/>`,
    `        <use href="#arch" fill="url(#auCrown)"/>`,
    `        <g clip-path="url(#archClip)">`,
    `          <rect class="mark-flow" x="240" y="270" width="1200" height="460" fill="url(#markFlow)" opacity="${t.markFlowOpacity}"/>`,
    `        </g>`,
    `        <g clip-path="url(#archClip)" fill="none" stroke="url(#auShade)" stroke-linecap="round">`,
    contactSvg,
    `        </g>`,
    `        <use href="#wave" fill="url(#auSweep)"/>`,
    `        <g clip-path="url(#waveClip)">`,
    `          <rect class="wave-flow" x="240" y="460" width="1200" height="270" fill="url(#markFlow)" opacity="${t.markFlowOpacity}"/>`,
    `        </g>`,
    `        <g clip-path="url(#markClip)">`,
    `          <rect class="mark-sheen" x="240" y="260" width="260" height="480" fill="url(#sheen)" opacity="0"/>`,
    `        </g>`,
    `      </g>`,
    `    </g>`,
    `  </g>`,
    // 3. Flowing Northern Lights vector wordmark ("Aurora", baseline at y=76.5)
    `  <g transform="translate(134, 76.5)">`,
    `    <g clip-path="url(#wordClip)">`,
    `      <rect class="word-flow" x="-10" y="-50" width="600" height="58" fill="url(#wordFlow)"/>`,
    `      <rect class="word-sheen" x="-10" y="-50" width="110" height="58" fill="url(#sheen)" opacity="0"/>`,
    `    </g>`,
    `  </g>`,
    // 4. Delicate aurora micro-sparkles
    renderSpark(48, 30, 4.4, t.sparkA, "spark", -0.8),
    renderSpark(123, 25, 3.4, t.sparkB, "spark", -1.9),
    renderSpark(331, 35, 3.9, t.sparkC, "spark", -3.1),
    `</svg>`,
    ``,
  ].join("\n");
}

mkdirSync(assetDir, { recursive: true });
for (const mode of ["light", "dark"]) {
  const file = resolve(assetDir, `logo-lockup-${mode}.svg`);
  const svg = renderLogo(mode);
  writeFileSync(file, svg, "utf8");
  console.log(`Wrote ${file} (${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB)`);
}
