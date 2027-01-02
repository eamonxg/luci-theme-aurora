/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Compact zero-dependency CSS Color 4 engine (OKLab / OKLCH / sRGB / Linear-sRGB
 * / Display-P3 / CIE Lab D50 / CIE LCH D50 / HSL / HWB / XYZ D65 & D50 / Hex /
 * Named keywords) with CSS Color 4 OKLCH deltaEOK chroma gamut mapping.
 *
 * Numerically verified 1:1 against colorjs.io v0.6.1.
 */

// Packed 148 CSS Color 4 named colors ("name:rrggbb|...").
const NAMED_PACKED =
  "aliceblue:f0f8ff|antiquewhite:faebd7|aqua:00ffff|aquamarine:7fffd4|azure:f0ffff|" +
  "beige:f5f5dc|bisque:ffe4c4|black:000000|blanchedalmond:ffebcd|blue:0000ff|" +
  "blueviolet:8a2be2|brown:a52a2a|burlywood:deb887|cadetblue:5f9ea0|chartreuse:7fff00|" +
  "chocolate:d2691e|coral:ff7f50|cornflowerblue:6495ed|cornsilk:fff8dc|crimson:dc143c|" +
  "cyan:00ffff|darkblue:00008b|darkcyan:008b8b|darkgoldenrod:b8860b|darkgray:a9a9a9|" +
  "darkgreen:006400|darkgrey:a9a9a9|darkkhaki:bdb76b|darkmagenta:8b008b|darkolivegreen:556b2f|" +
  "darkorange:ff8c00|darkorchid:9932cc|darkred:8b0000|darksalmon:e9967a|darkseagreen:8fbc8f|" +
  "darkslateblue:483d8b|darkslategray:2f4f4f|darkslategrey:2f4f4f|darkturquoise:00ced1|darkviolet:9400d3|" +
  "deeppink:ff1493|deepskyblue:00bfff|dimgray:696969|dimgrey:696969|dodgerblue:1e90ff|" +
  "firebrick:b22222|floralwhite:fffaf0|forestgreen:228b22|fuchsia:ff00ff|gainsboro:dcdcdc|" +
  "ghostwhite:f8f8ff|gold:ffd700|goldenrod:daa520|gray:808080|green:008000|" +
  "greenyellow:adff2f|grey:808080|honeydew:f0fff0|hotpink:ff69b4|indianred:cd5c5c|" +
  "indigo:4b0082|ivory:fffff0|khaki:f0e68c|lavender:e6e6fa|lavenderblush:fff0f5|" +
  "lawngreen:7cfc00|lemonchiffon:fffacd|lightblue:add8e6|lightcoral:f08080|lightcyan:e0ffff|" +
  "lightgoldenrodyellow:fafad2|lightgray:d3d3d3|lightgreen:90ee90|lightgrey:d3d3d3|lightpink:ffb6c1|" +
  "lightsalmon:ffa07a|lightseagreen:20b2aa|lightskyblue:87cefa|lightslategray:778899|lightslategrey:778899|" +
  "lightsteelblue:b0c4de|lightyellow:ffffe0|lime:00ff00|limegreen:32cd32|linen:faf0e6|" +
  "magenta:ff00ff|maroon:800000|mediumaquamarine:66cdaa|mediumblue:0000cd|mediumorchid:ba55d3|" +
  "mediumpurple:9370db|mediumseagreen:3cb371|mediumslateblue:7b68ee|mediumspringgreen:00fa9a|mediumturquoise:48d1cc|" +
  "mediumvioletred:c71585|midnightblue:191970|mintcream:f5fffa|mistyrose:ffe4e1|moccasin:ffe4b5|" +
  "navajowhite:ffdead|navy:000080|oldlace:fdf5e6|olive:808000|olivedrab:6b8e23|" +
  "orange:ffa500|orangered:ff4500|orchid:da70d6|palegoldenrod:eee8aa|palegreen:98fb98|" +
  "paleturquoise:afeeee|palevioletred:db7093|papayawhip:ffefd5|peachpuff:ffdab9|peru:cd853f|" +
  "pink:ffc0cb|plum:dda0dd|powderblue:b0e0e6|purple:800080|rebeccapurple:663399|" +
  "red:ff0000|rosybrown:bc8f8f|royalblue:4169e1|saddlebrown:8b4513|salmon:fa8072|" +
  "sandybrown:f4a460|seagreen:2e8b57|seashell:fff5ee|sienna:a0522d|silver:c0c0c0|" +
  "skyblue:87ceeb|slateblue:6a5acd|slategray:708090|slategrey:708090|snow:fffafa|" +
  "springgreen:00ff7f|steelblue:4682b4|tan:d2b48c|teal:008080|thistle:d8bfd8|" +
  "tomato:ff6347|turquoise:40e0d0|violet:ee82ee|wheat:f5deb3|white:ffffff|" +
  "whitesmoke:f5f5f5|yellow:ffff00|yellowgreen:9acd32";

let NAMED_MAP = null;
function lookupNamed(key) {
  if (!NAMED_MAP) {
    NAMED_MAP = Object.create(null);
    for (const pair of NAMED_PACKED.split("|")) {
      const [k, hex] = pair.split(":");
      NAMED_MAP[k] = "#" + hex;
    }
  }
  return NAMED_MAP[key];
}

// ---- Matrix & math helpers (exact CSS Color 4 / colorjs.io matrices) ----

const mul3 = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

const SRGB_TO_XYZ = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];

const XYZ_TO_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];

const P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
];

const D50_TO_D65 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];

const XYZ_TO_LMS = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];

const LMS_TO_XYZ = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];

const LMS_TO_OKLAB = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.4285922420485799, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];

const OKLAB_TO_LMS = [
  [1, 0.3963377773761749, 0.2158037573099136],
  [1, -0.1055613458156586, -0.0638541728258133],
  [1, -0.0894841775298119, -1.2914855480194092],
];

const D50_WHITE = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
const LAB_E3 = 24 / 116;
const LAB_K = 24389 / 27;

const clamp = (min, v, max) => Math.max(min, Math.min(max, v));
const isNone = (v) => v === null || Number.isNaN(v);
const skipNone = (v) => (isNone(v) ? 0 : v);
const wrapAngle = (a) => ((a % 360) + 360) % 360;

const srgbToLinear1 = (v) => {
  const s = v < 0 ? -1 : 1;
  const a = v * s;
  return a <= 0.04045 ? v / 12.92 : s * ((a + 0.055) / 1.055) ** 2.4;
};

const linearToSrgb1 = (v) => {
  const s = v < 0 ? -1 : 1;
  const a = v * s;
  return a > 0.0031308 ? s * (1.055 * a ** (1 / 2.4) - 0.055) : 12.92 * v;
};

const xyzToOklab = (xyz) => {
  const lms = mul3(XYZ_TO_LMS, xyz);
  return mul3(LMS_TO_OKLAB, [Math.cbrt(lms[0]), Math.cbrt(lms[1]), Math.cbrt(lms[2])]);
};

const oklabToXyz = (lab) => {
  const g = mul3(OKLAB_TO_LMS, [skipNone(lab[0]), skipNone(lab[1]), skipNone(lab[2])]);
  return mul3(LMS_TO_XYZ, [g[0] ** 3, g[1] ** 3, g[2] ** 3]);
};

const srgbToOklab = (rgb) =>
  xyzToOklab(mul3(SRGB_TO_XYZ, [srgbToLinear1(rgb[0]), srgbToLinear1(rgb[1]), srgbToLinear1(rgb[2])]));

const oklabToSrgb = (lab) => {
  const lin = mul3(XYZ_TO_SRGB, oklabToXyz(lab));
  return [linearToSrgb1(lin[0]), linearToSrgb1(lin[1]), linearToSrgb1(lin[2])];
};

const OKLCH_EPS = 0.8 / 100000; // Matches colorjs.io lch.fromBase for oklab refRange [-0.4, 0.4]

const oklabToOklch = ([L, a, b]) => {
  const a0 = skipNone(a);
  const b0 = skipNone(b);
  const achrom = Math.abs(a0) < OKLCH_EPS && Math.abs(b0) < OKLCH_EPS;
  return [
    L,
    achrom ? 0 : Math.sqrt(a0 * a0 + b0 * b0),
    achrom ? null : wrapAngle((Math.atan2(b0, a0) * 180) / Math.PI),
  ];
};

const oklchToOklab = ([L, C, h]) => {
  if (isNone(h)) return [L, 0, 0];
  const c = C < 0 ? 0 : skipNone(C);
  const rad = (h * Math.PI) / 180;
  return [L, c * Math.cos(rad), c * Math.sin(rad)];
};

function hslToSrgb([h, s, l]) {
  h = wrapAngle(skipNone(h));
  s = skipNone(s) / 100;
  l = skipNone(l) / 100;
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function hwbToSrgb([h, w, b]) {
  w = skipNone(w) / 100;
  b = skipNone(b) / 100;
  if (w + b >= 1) {
    const g = w / (w + b);
    return [g, g, g];
  }
  const rgb = hslToSrgb([h, 100, 50]);
  return rgb.map((c) => c * (1 - w - b) + w);
}

function cieLabToXyzD65([L, a, b]) {
  L = skipNone(L);
  a = skipNone(a);
  b = skipNone(b);
  const f1 = (L + 16) / 116;
  const f0 = a / 500 + f1;
  const f2 = f1 - b / 200;
  const xyz50 = [
    (f0 > LAB_E3 ? f0 ** 3 : (116 * f0 - 16) / LAB_K) * D50_WHITE[0],
    (L > 8 ? ((L + 16) / 116) ** 3 : L / LAB_K) * D50_WHITE[1],
    (f2 > LAB_E3 ? f2 ** 3 : (116 * f2 - 16) / LAB_K) * D50_WHITE[2],
  ];
  return mul3(D50_TO_D65, xyz50);
}

// ---- CSS Color 4 parser ----

function parseAngle(tok) {
  if (tok === "none") return null;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(tok);
  if (!m) throw new TypeError(`Invalid angle: ${tok}`);
  const n = Number(m[1]);
  const u = (m[2] || "deg").toLowerCase();
  if (u === "rad") return (n * 180) / Math.PI;
  if (u === "grad") return n * 0.9;
  if (u === "turn") return n * 360;
  return n;
}

function parseNumOrPct(tok, pctScale = 1) {
  if (tok === "none") return null;
  const isPct = tok.endsWith("%");
  const body = isPct ? tok.slice(0, -1) : tok;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(body)) {
    throw new TypeError(`Invalid component: ${tok}`);
  }
  const n = Number(body);
  return isPct ? (n / 100) * pctScale : n;
}

function splitFuncArgs(inner) {
  const s = inner.trim();
  if (!s) throw new TypeError("Empty color function");
  if (s.includes(",")) {
    if (s.includes("/")) throw new TypeError("Cannot mix commas and slash in color()");
    const parts = s.split(",").map((p) => p.trim());
    if (parts.some((p) => !p || /\s/.test(p))) throw new TypeError(`Invalid args: ${inner}`);
    return { commas: true, coords: parts.slice(0, 3), alphaTok: parts[3] };
  }
  const slashParts = s.split("/");
  if (slashParts.length > 2) throw new TypeError(`Invalid alpha syntax: ${inner}`);
  const coords = slashParts[0].trim().split(/\s+/);
  const alphaTok = slashParts[1]?.trim();
  if (slashParts.length === 2 && !alphaTok) throw new TypeError("Missing alpha after /");
  return { commas: false, coords, alphaTok };
}

function parseAlpha(tok) {
  if (tok === undefined) return 1;
  const v = parseNumOrPct(tok, 1);
  return isNone(v) ? 0 : clamp(0, v, 1);
}

/**
 * Parse a CSS Color 4 string into an internal color record:
 * `{ space: "srgb" | "oklab" | "oklch", coords: [c0, c1, c2], alpha: number }`.
 */
export function parseCssColor(input) {
  if (typeof input !== "string") throw new TypeError("Color input must be a string");
  let str = input.trim().toLowerCase();
  if (!str) throw new TypeError("Empty color string");

  if (str === "transparent") return { space: "srgb", coords: [0, 0, 0], alpha: 0 };
  if (/^[a-z]+$/.test(str)) {
    const named = lookupNamed(str);
    if (!named) throw new TypeError(`Unknown color keyword: ${input}`);
    str = named;
  }

  if (str[0] === "#") {
    if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(str)) {
      throw new TypeError(`Invalid hex color: ${input}`);
    }
    let hex = str.slice(1);
    if (hex.length <= 4) hex = hex.replace(/./g, "$&$&");
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { space: "srgb", coords: [r, g, b], alpha: a };
  }

  const fnMatch = /^([a-z0-9-]+)\(([^()]*)\)$/.exec(str);
  if (!fnMatch) throw new TypeError(`Unsupported color format: ${input}`);
  const [, fn, rawInner] = fnMatch;

  if (fn === "color") {
    const slashParts = rawInner.trim().split("/");
    if (slashParts.length > 2 || rawInner.includes(",")) {
      throw new TypeError(`Invalid color() syntax: ${input}`);
    }
    const tokens = slashParts[0].trim().split(/\s+/);
    if (tokens.length !== 4) throw new TypeError(`Invalid color() args: ${input}`);
    const [spaceId, c0, c1, c2] = tokens;
    const alpha = parseAlpha(slashParts[1]?.trim());
    const vals = [c0, c1, c2].map((t) => skipNone(parseNumOrPct(t, 1)));
    if (spaceId === "srgb") return { space: "srgb", coords: vals, alpha };
    if (spaceId === "srgb-linear") {
      return { space: "srgb", coords: vals.map(linearToSrgb1), alpha };
    }
    if (spaceId === "display-p3") {
      const lin = vals.map(srgbToLinear1);
      return { space: "oklab", coords: xyzToOklab(mul3(P3_TO_XYZ, lin)), alpha };
    }
    if (spaceId === "display-p3-linear") {
      return { space: "oklab", coords: xyzToOklab(mul3(P3_TO_XYZ, vals)), alpha };
    }
    if (spaceId === "xyz-d65" || spaceId === "xyz") {
      return { space: "oklab", coords: xyzToOklab(vals), alpha };
    }
    if (spaceId === "xyz-d50") {
      return { space: "oklab", coords: xyzToOklab(mul3(D50_TO_D65, vals)), alpha };
    }
    throw new TypeError(`Unsupported color() space: ${spaceId}`);
  }

  const { commas, coords, alphaTok } = splitFuncArgs(rawInner);
  if (coords.length !== 3) throw new TypeError(`Expected 3 channels in ${fn}()`);
  const alpha = parseAlpha(alphaTok);

  if (fn === "rgb" || fn === "rgba") {
    if (commas) {
      const isPct = coords.map((t) => t.endsWith("%"));
      if (isPct[0] !== isPct[1] || isPct[0] !== isPct[2] || coords.includes("none")) {
        throw new TypeError(`Invalid legacy ${fn}() channels`);
      }
    }
    const rgb = coords.map((t) =>
      t.endsWith("%") ? skipNone(parseNumOrPct(t, 1)) : skipNone(parseNumOrPct(t, 255)) / 255,
    );
    return { space: "srgb", coords: rgb, alpha };
  }

  if (fn === "hsl" || fn === "hsla") {
    if (commas && (!coords[1].endsWith("%") || !coords[2].endsWith("%") || coords.includes("none"))) {
      throw new TypeError(`Invalid legacy ${fn}() channels`);
    }
    const h = parseAngle(coords[0]);
    const s = parseNumOrPct(coords[1], 100);
    const l = parseNumOrPct(coords[2], 100);
    return { space: "srgb", coords: hslToSrgb([h, s, l]), alpha };
  }

  if (fn === "hwb") {
    if (commas) throw new TypeError("hwb() does not accept commas");
    const h = parseAngle(coords[0]);
    const w = parseNumOrPct(coords[1], 100);
    const b = parseNumOrPct(coords[2], 100);
    return { space: "srgb", coords: hwbToSrgb([h, w, b]), alpha };
  }

  if (fn === "oklab") {
    if (commas) throw new TypeError("oklab() does not accept commas");
    const L = parseNumOrPct(coords[0], 1);
    const a = parseNumOrPct(coords[1], 0.4);
    const b = parseNumOrPct(coords[2], 0.4);
    return { space: "oklab", coords: [L, a, b], alpha };
  }

  if (fn === "oklch") {
    if (commas) throw new TypeError("oklch() does not accept commas");
    const L = parseNumOrPct(coords[0], 1);
    const C = parseNumOrPct(coords[1], 0.4);
    const h = parseAngle(coords[2]);
    return { space: "oklch", coords: [L, C, h], alpha };
  }

  if (fn === "lab") {
    if (commas) throw new TypeError("lab() does not accept commas");
    const L = parseNumOrPct(coords[0], 100);
    const a = parseNumOrPct(coords[1], 125);
    const b = parseNumOrPct(coords[2], 125);
    return { space: "oklab", coords: xyzToOklab(cieLabToXyzD65([L, a, b])), alpha };
  }

  if (fn === "lch") {
    if (commas) throw new TypeError("lch() does not accept commas");
    const L = parseNumOrPct(coords[0], 100);
    const C = Math.max(0, skipNone(parseNumOrPct(coords[1], 150)));
    const h = parseAngle(coords[2]);
    const rad = isNone(h) ? 0 : (h * Math.PI) / 180;
    const a = isNone(h) ? 0 : C * Math.cos(rad);
    const b = isNone(h) ? 0 : C * Math.sin(rad);
    return { space: "oklab", coords: xyzToOklab(cieLabToXyzD65([L, a, b])), alpha };
  }

  throw new TypeError(`Unsupported color function: ${fn}()`);
}

// ---- Conversions & CSS Color 4 Gamut Mapping ----

function asOklab(c) {
  if (c.space === "oklab") return [c.coords[0], c.coords[1], c.coords[2]];
  if (c.space === "oklch") return oklchToOklab(c.coords);
  return srgbToOklab(c.coords);
}

function asOklch(c) {
  if (c.space === "oklch") return [c.coords[0], c.coords[1], c.coords[2]];
  return oklabToOklch(asOklab(c));
}

function asRawSrgb(c) {
  if (c.space === "srgb") return [c.coords[0], c.coords[1], c.coords[2]];
  return oklabToSrgb(asOklab(c));
}

const inSrgbGamut = (rgb) =>
  rgb[0] >= 0 && rgb[0] <= 1 && rgb[1] >= 0 && rgb[1] <= 1 && rgb[2] >= 0 && rgb[2] <= 1;

const clipSrgb = (rgb) => [clamp(0, rgb[0], 1), clamp(0, rgb[1], 1), clamp(0, rgb[2], 1)];

function deltaEOK(lab1, lab2) {
  const dL = lab1[0] - lab2[0];
  const da = lab1[1] - lab2[1];
  const db = lab1[2] - lab2[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** CSS Color 4 Section 13.2 binary-search OKLCH chroma gamut mapping into sRGB. */
function gamutMapToSrgb(c) {
  const rawRgb = asRawSrgb(c);
  if (inSrgbGamut(rawRgb)) return rawRgb;

  const [L, C, h] = asOklch(c);
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];

  const JND = 0.02;
  const EPS = 0.0001;
  let min = 0;
  let max = skipNone(C);
  let minInGamut = true;

  let curLab = oklchToOklab([L, max, h]);
  let clipped = clipSrgb(oklabToSrgb(curLab));
  if (deltaEOK(srgbToOklab(clipped), curLab) < JND) return clipped;

  while (max - min > EPS) {
    const chroma = (min + max) / 2;
    curLab = oklchToOklab([L, chroma, h]);
    const candidateRgb = oklabToSrgb(curLab);
    if (minInGamut && inSrgbGamut(candidateRgb)) {
      min = chroma;
    } else {
      clipped = clipSrgb(candidateRgb);
      const E = deltaEOK(srgbToOklab(clipped), curLab);
      if (E < JND) {
        if (JND - E < EPS) break;
        minInGamut = false;
        min = chroma;
      } else {
        max = chroma;
      }
    }
  }
  return clipped;
}

// ---- Serialization (matches colorjs.io serializeNumber & hex serializer) ----

function toPrecisionNum(n, precision) {
  if (n === 0) return 0;
  const integer = ~~n;
  let digits = 0;
  if (integer && precision) digits = ~~Math.log10(Math.abs(integer)) + 1;
  const mul = 10 ** (precision - digits);
  return Math.floor(n * mul + 0.5) / mul;
}

function fmtNum(n, precision, unit = "") {
  if (isNone(n)) return "none";
  return +toPrecisionNum(n, precision) + unit;
}

export function formatOklch(c, precision = 4) {
  const [L, C, h] = asOklch(c);
  const alphaStr = c.alpha < 1 ? ` / ${fmtNum(c.alpha, precision)}` : "";
  return `oklch(${fmtNum(skipNone(L) * 100, precision, "%")} ${fmtNum(C, precision)} ${fmtNum(h, precision)}${alphaStr})`;
}

export function formatHex(c, { collapse = true, includeAlpha = true } = {}) {
  const rgb = gamutMapToSrgb(c);
  const channels = [rgb[0], rgb[1], rgb[2]];
  if (includeAlpha && c.alpha < 1) channels.push(c.alpha);
  const bytes = channels.map((v) => Math.round(clamp(0, v, 1) * 255));
  const canCollapse = collapse && bytes.every((b) => b % 17 === 0);
  const hex = bytes
    .map((b) => (canCollapse ? (b / 17).toString(16) : b.toString(16).padStart(2, "0")))
    .join("");
  return "#" + hex;
}

// ---- High-level Color micro-object & public helpers ----

export class MicroColor {
  constructor(input) {
    if (input instanceof MicroColor) {
      this.space = input.space;
      this.coords = [input.coords[0], input.coords[1], input.coords[2]];
      this.alpha = input.alpha;
    } else if (input && typeof input === "object" && Array.isArray(input.coords)) {
      this.space = input.space;
      this.coords = [input.coords[0], input.coords[1], input.coords[2]];
      this.alpha = input.alpha ?? 1;
    } else {
      const parsed = parseCssColor(input);
      this.space = parsed.space;
      this.coords = parsed.coords;
      this.alpha = parsed.alpha;
    }
  }

  to(targetSpace) {
    if (targetSpace === "oklch") {
      return new MicroColor({ space: "oklch", coords: asOklch(this), alpha: this.alpha });
    }
    if (targetSpace === "oklab") {
      return new MicroColor({ space: "oklab", coords: asOklab(this), alpha: this.alpha });
    }
    if (targetSpace === "srgb") {
      return new MicroColor({ space: "srgb", coords: asRawSrgb(this), alpha: this.alpha });
    }
    throw new TypeError(`Unsupported target space: ${targetSpace}`);
  }

  toString(opts = {}) {
    if (opts.format === "hex") {
      return formatHex(this, { collapse: opts.collapse ?? true });
    }
    return formatOklch(this, opts.precision ?? 4);
  }

  static mix(a, b, p) {
    const c1 = new MicroColor(a);
    const c2 = new MicroColor(b);
    const lab1 = asOklab(c1);
    const lab2 = asOklab(c2);
    const interp = (x, y) => (isNone(x) ? y : isNone(y) ? x : x + (y - x) * p);
    const mixedLab = [
      interp(lab1[0], lab2[0]),
      interp(lab1[1], lab2[1]),
      interp(lab1[2], lab2[2]),
    ];
    return new MicroColor({
      space: "oklch",
      coords: oklabToOklch(mixedLab),
      alpha: interp(c1.alpha, c2.alpha),
    });
  }
}

/** Serialize any CSS Color 4 expression to runtime #hex / #hex8 (gamut-mapped). */
export function toHex(value) {
  return formatHex(new MicroColor(value), { collapse: true, includeAlpha: true });
}

/** Serialize any CSS Color 4 expression to 6-digit opaque #rrggbb for <input type="color">. */
export function toPickerHex(value) {
  return formatHex(new MicroColor(value), { collapse: false, includeAlpha: false });
}
