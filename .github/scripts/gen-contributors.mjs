#!/usr/bin/env node
// Generate .github/assets/contributors.svg — a clean, borderless 2x Retina
// circular avatar wall inspired by contrib.rocks / Dify / Element Plus.
//
// Discovers ALL human code contributors across the monorepo without cap:
//   1. All paginated pages of GitHub's /repos/{owner}/{repo}/contributors API
//   2. Merged Pull Request authors (in case git author email wasn't linked)
//   3. Human Co-authored-by trailers in git history (auto-filtered for bots/AI)
//
// Embeds 2x Retina avatars as data URIs (required by GitHub's SVG <img> CSP)
// with an adaptive translucent inner ring that looks crisp on every GitHub
// Light and Dark theme.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const outPath = resolve(repoRoot, ".github/assets/contributors.svg");

const REPO = process.env.GITHUB_REPOSITORY || "eamonxg/openwrt-aurora";
const AVATAR_SIZE = Number(process.env.AVATAR_SIZE || 52);
const GAP = Number(process.env.GAP || 10);
const COLUMNS = Number(process.env.COLUMNS || 12);
const PAD = 1;

// Automated assistant / bot accounts that carry type === "User"
const EXCLUDED = new Set(
  (
    process.env.EXCLUDED ||
    "aurora-assistant,github-actions,renovate,dependabot,claude,copilot"
  )
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

const EXTRA_CONTRIBUTORS = (process.env.EXTRA_CONTRIBUTORS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const AI_OR_BOT_NAME_RE =
  /^(claude|chatgpt|gpt|copilot|github\s*copilot|cursor|gemini|codex|renovate|dependabot|github-actions|aurora-assistant|snyk|codecov|allcontributors|greenkeeper|imgbot)\b/i;
const AI_OR_BOT_EMAIL_RE =
  /@(anthropic\.com|openai\.com|cursor\.com|cursor\.sh|google\.com|dependabot\.com|renovatebot\.com)$|\[bot\]|^noreply@github\.com$/i;
const GITHUB_NOREPLY_RE =
  /^(?:\d+\+)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)@users\.noreply\.github\.com$/i;
const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

const token =
  process.env.GITHUB_TOKEN ||
  process.env.GH_TOKEN ||
  (() => {
    try {
      return execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  })();

function authHeaders() {
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "openwrt-aurora-contributors-svg",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchJson(url, { allow404 = false } = {}) {
  const res = await fetch(url, { headers: authHeaders() });
  if (allow404 && res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${url}`);
  return res.json();
}

async function fetchPaginated(baseUrl) {
  const all = [];
  for (let page = 1; ; page++) {
    const sep = baseUrl.includes("?") ? "&" : "?";
    const batch = await fetchJson(`${baseUrl}${sep}per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

function isBotAccount(user) {
  if (!user?.login) return true;
  const login = user.login.toLowerCase();
  if (user.type === "Bot" || login.endsWith("[bot]")) return true;
  if (EXCLUDED.has(login)) return true;
  if (AI_OR_BOT_NAME_RE.test(login)) return true;
  return false;
}

function discoverGitCoAuthors() {
  let raw = "";
  try {
    raw = execFileSync(
      "git",
      ["log", "--all", "--format=%(trailers:key=Co-authored-by,valueonly)"],
      { cwd: repoRoot, encoding: "utf8" },
    );
  } catch {
    return [];
  }

  const candidates = [];
  const seenLines = new Set();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenLines.has(key)) continue;
    seenLines.add(key);

    const m = trimmed.match(/^([^<]+?)\s*<([^>]+)>$/);
    if (!m) continue;
    const name = m[1].trim();
    const email = m[2].trim();

    if (AI_OR_BOT_NAME_RE.test(name) || AI_OR_BOT_EMAIL_RE.test(email)) {
      continue;
    }
    candidates.push({ name, email });
  }
  return candidates;
}

async function resolveCoAuthorUser({ name, email }, seenLogins) {
  const noreply = email.match(GITHUB_NOREPLY_RE);
  if (noreply) {
    const login = noreply[1];
    if (seenLogins.has(login.toLowerCase())) return null;
    return fetchJson(`https://api.github.com/users/${encodeURIComponent(login)}`, {
      allow404: true,
    });
  }

  if (seenLogins.has(name.toLowerCase())) return null;

  // Try matching public email first
  try {
    const search = await fetchJson(
      `https://api.github.com/search/users?q=${encodeURIComponent(`${email} in:email`)}&per_page=1`,
    );
    if (search?.items?.[0]?.login) {
      return search.items[0];
    }
  } catch {
    // Ignore search rate-limit or visibility restrictions and fall back to handle lookup
  }

  if (GITHUB_LOGIN_RE.test(name)) {
    return fetchJson(`https://api.github.com/users/${encodeURIComponent(name)}`, {
      allow404: true,
    });
  }

  return null;
}

async function fetchAvatarDataUri(avatarUrl, pixelSize) {
  const u = new URL(avatarUrl);
  u.searchParams.set("s", String(pixelSize));
  const res = await fetch(u, {
    headers: { "User-Agent": "openwrt-aurora-contributors-svg" },
  });
  if (!res.ok) throw new Error(`Avatar fetch ${res.status} for ${avatarUrl}`);
  const ct = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${ct};base64,${buf.toString("base64")}`;
}

function escapeXml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const users = [];
const seen = new Set();

function addUser(u) {
  if (!u || isBotAccount(u)) return;
  const key = u.login.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  users.push({ login: u.login, avatar_url: u.avatar_url });
}

// 1. All repository commit contributors (paginated, sorted by contributions desc)
const rawContributors = await fetchPaginated(
  `https://api.github.com/repos/${REPO}/contributors`,
);
for (const u of rawContributors) {
  addUser(u);
}

// 2. Merged PR authors (catches squash-merged contributors with unlinked emails)
const closedPrs = await fetchPaginated(
  `https://api.github.com/repos/${REPO}/pulls?state=closed`,
);
for (const pr of closedPrs) {
  if (pr?.merged_at && pr?.user) {
    addUser(pr.user);
  }
}

// 3. Human Co-authored-by trailers across full git history
for (const candidate of discoverGitCoAuthors()) {
  const resolved = await resolveCoAuthorUser(candidate, seen);
  addUser(resolved);
}

// 4. Optional manual overrides via EXTRA_CONTRIBUTORS
for (const login of EXTRA_CONTRIBUTORS) {
  if (seen.has(login.toLowerCase())) continue;
  const u = await fetchJson(
    `https://api.github.com/users/${encodeURIComponent(login)}`,
    { allow404: true },
  );
  addUser(u);
}

if (users.length === 0) {
  throw new Error("No contributors resolved.");
}

// Fetch 2x Retina avatars in parallel
const retinaPx = AVATAR_SIZE * 2;
const enriched = await Promise.all(
  users.map(async (u) => ({
    ...u,
    dataUri: await fetchAvatarDataUri(u.avatar_url, retinaPx),
  })),
);

const cols = Math.min(COLUMNS, enriched.length);
const rowCount = Math.ceil(enriched.length / COLUMNS);
const step = AVATAR_SIZE + GAP;
const width = cols * AVATAR_SIZE + (cols - 1) * GAP + PAD * 2;
const height = rowCount * AVATAR_SIZE + (rowCount - 1) * GAP + PAD * 2;
const r = AVATAR_SIZE / 2;

const defs = [];
const items = [];

enriched.forEach((u, idx) => {
  const colIdx = idx % COLUMNS;
  const rowIdx = Math.floor(idx / COLUMNS);
  const x = PAD + colIdx * step;
  const y = PAD + rowIdx * step;
  const cx = x + r;
  const cy = y + r;
  const clipId = `a${idx}`;

  defs.push(
    `    <clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`,
  );
  items.push(
    `  <g>\n` +
      `    <title>${escapeXml(u.login)}</title>\n` +
      `    <image x="${x}" y="${y}" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" href="${u.dataUri}"/>\n` +
      `    <circle class="ring" cx="${cx}" cy="${cy}" r="${r - 0.5}"/>\n` +
      `  </g>`,
  );
});

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Contributors: ${escapeXml(enriched.map((u) => u.login).join(", "))}">`,
  `  <style>.ring{fill:none;stroke:rgba(128,128,128,0.22);stroke-width:1}</style>`,
  `  <defs>`,
  ...defs,
  `  </defs>`,
  ...items,
  `</svg>`,
  ``,
].join("\n");

mkdirSync(dirname(outPath), { recursive: true });
const prev = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
if (prev !== svg) {
  writeFileSync(outPath, svg, "utf8");
  console.log(
    `Updated ${outPath} (${enriched.length} contributors: ${enriched.map((u) => u.login).join(", ")}; ${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB)`,
  );
} else {
  console.log(
    `Unchanged ${outPath} (${enriched.length} contributors: ${enriched.map((u) => u.login).join(", ")})`,
  );
}
