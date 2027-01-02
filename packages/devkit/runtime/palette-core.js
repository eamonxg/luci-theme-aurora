/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Pure, theme-neutral command-palette fuzzy matcher, path segment matcher,
 * ranker, and highlight range splitter shared by LuCI themes.
 */

/**
 * Surrogate-pair-safe fuzzy matcher with adjacency-run and word/path-boundary
 * bonuses. Query `q` must already be lowercased.
 */
export function fuzzyMatch(q, text) {
  if (!q) return { score: 0, ranges: null };
  const low = String(text).toLowerCase();
  let best = null;

  const firstChar = [...q][0];
  if (!firstChar) return null;

  for (
    let from = low.indexOf(firstChar);
    from >= 0;
    from = low.indexOf(firstChar, from + 1)
  ) {
    let ti = from;
    let score = 0;
    let run = 0;
    const ranges = [];

    for (const c of q) {
      if (c === " ") {
        run = 0;
        continue;
      }
      const at = low.indexOf(c, ti);
      if (at < 0) {
        ranges.length = 0;
        break;
      }

      run = at === ti && ranges.length ? run + 1 : 1;
      score +=
        1 +
        run +
        (at === ti && ranges.length ? 4 : 0) +
        (at === 0 || low[at - 1] === " " || low[at - 1] === "/" || low[at - 1] === "-" ? 3 : 0);

      const end = at + c.length;
      const last = ranges[ranges.length - 1];
      if (last && last[1] === at) last[1] = end;
      else ranges.push([at, end]);
      ti = end;
    }

    score -= low.length * 0.02;
    if (ranges.length && (!best || score > best.score)) {
      best = { score, ranges };
    }
  }

  return best;
}

/**
 * Each query word (split on spaces or "/") must match inside one path segment
 * in order so lone tokens do not scatter across unrelated segments.
 */
export function matchPalettePath(q, pathStr) {
  const words = q.split(/[\s/]+/).filter(Boolean);
  if (!words.length) return null;
  const segments = String(pathStr).split("/");
  let at = 0;
  let score = 0;

  for (const word of words) {
    let hit = null;
    for (; at < segments.length; at++) {
      hit = fuzzyMatch(word, segments[at]);
      if (hit) {
        at++;
        break;
      }
    }
    if (!hit) return null;
    score += hit.score;
  }
  return { score };
}

/**
 * Score a palette entry `{ title, parent?, path?, name?, group? }` against
 * lowercased query `q`. When `groupFirst` is true, section group matches
 * outrank raw URL path matches and include `groupRanges` for highlighting.
 */
export function matchPaletteEntry(q, entry, groupFirst = false) {
  if (!q) return { score: 0, ranges: null };

  const title = fuzzyMatch(q, entry.title);
  if (title) return { score: title.score + 12, ranges: title.ranges };

  if (entry.parent) {
    const parent = fuzzyMatch(q, entry.parent);
    if (parent) {
      return {
        score: parent.score + 8,
        ranges: null,
        parentRanges: parent.ranges,
      };
    }

    const words = q.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const head = fuzzyMatch(words.slice(0, i).join(" "), entry.parent);
      const tail = head && fuzzyMatch(words.slice(i).join(" "), entry.title);
      if (tail) {
        return {
          score: head.score + tail.score + 8,
          ranges: tail.ranges,
          parentRanges: head.ranges,
        };
      }
    }
  }

  const pathKey = entry.name ?? entry.path ?? "";
  const groupHit = entry.group ? fuzzyMatch(q, entry.group) : null;
  if (groupFirst && groupHit) {
    return {
      score: groupHit.score + 5,
      ranges: null,
      groupRanges: groupHit.ranges,
    };
  }
  const pathHit = pathKey ? matchPalettePath(q, pathKey) : null;
  if (pathHit) return { score: pathHit.score, ranges: null };
  return groupHit
    ? { score: groupHit.score, ranges: null, groupRanges: groupHit.ranges }
    : null;
}

/**
 * Split `text` by `[start, end]` UTF-16 ranges into `{ text, mark }` segments.
 */
export function splitHighlightRanges(text, ranges) {
  const str = String(text);
  if (!ranges || !ranges.length || str.toLowerCase().length !== str.length) {
    return [{ text: str, mark: false }];
  }
  const out = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) out.push({ text: str.slice(cursor, start), mark: false });
    out.push({ text: str.slice(start, end), mark: true });
    cursor = end;
  }
  if (cursor < str.length) out.push({ text: str.slice(cursor), mark: false });
  return out;
}

/**
 * Parse raw input value for leading command-mode prefix (`>` or full-width `＞`).
 */
export function parsePaletteQuery(rawValue) {
  let q = String(rawValue ?? "").trim().toLowerCase();
  const cmdOnly = q[0] === ">" || q[0] === "＞";
  if (cmdOnly) q = q.slice(1).trim();
  return { q, cmdOnly };
}

const THEME_MODE_LABELS = {
  "zh-hant": "淺色/深色",
  zh: "浅色/深色",
  de: "Hell/Dunkel",
  es: "Claro/Oscuro",
  fr: "Clair/Sombre",
  id: "Terang/Gelap",
  it: "Chiaro/Scuro",
  ja: "ライト/ダーク",
  ko: "라이트/다크",
  nl: "Licht/Donker",
  pl: "Jasny/Ciemny",
  pt: "Claro/Escuro",
  ru: "Светлая/Тёмная",
  tr: "Açık/Koyu",
  uk: "Світла/Темна",
};

/**
 * Resolve localized Light / Dark mode labels from LuCI's active UI language
 * (`L.env.lang` or `<html lang="...">`) so standalone theme packages stay pure
 * without `po/` catalogs or cross-theme `msgctxt` coupling across OpenWrt
 * 23.05, 24.10, 25.12, and SNAPSHOT.
 */
export function getThemeModeLabels(lang) {
  const raw =
    lang && lang !== "auto"
      ? lang
      : globalThis.document?.documentElement?.lang || "";
  const tag = String(raw).trim().toLowerCase().replace(/_/g, "-");
  const key = /^zh-(tw|hk|mo|hant)(\b|-)/.test(tag)
    ? "zh-hant"
    : tag.split("-")[0];
  const [light, dark] = (THEME_MODE_LABELS[key] || "Light/Dark").split("/");
  return { light, dark };
}
