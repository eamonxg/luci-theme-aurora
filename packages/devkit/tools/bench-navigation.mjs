#!/usr/bin/env node
// A local overlay against a real LuCI device. No files/configuration are
// written to the device. Use a disposable session and never save/apply forms.
// See docs/performance-analysis-2026-11-03.md for scope and interpretation.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { minify } from "terser";
import { splice } from "../runtime/splice.js";

const host = new URL(process.env.LUCI_URL || "http://192.168.1.1");
const cookieName = process.env.COOKIE_NAME || "sysauth_http";
const cookieValue = process.env.COOKIE_VALUE;
if (!cookieValue) throw new Error("COOKIE_VALUE is required (never printed)");
const runs = Math.max(3, Number(process.env.RUNS) || 10);
const hoverMs = Math.max(0, Number(process.env.HOVER_MS ?? 250));
const warmRevisit = process.env.WARM_REVISIT === "1";
const settleMs = Math.max(0, Number(process.env.SETTLE_MS) || 0);
const realClick = process.env.REAL_CLICK === "1";
const timeoutMs = Number(process.env.TIMEOUT_MS ?? 30000);
if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
  throw new Error("TIMEOUT_MS must be a positive integer");
const theme = process.env.THEME || "aurora";
if (!/^[a-z0-9-]+$/.test(theme)) throw new Error("Invalid THEME");
const startPath = process.env.START_PATH || "/cgi-bin/luci/admin/system/admin";
const paths = (process.env.PAGES ||
  "admin/network/network,admin/status/channel_analysis,admin/system/system")
  .split(",").filter(Boolean).map(p => `/cgi-bin/luci/${p}`);
const playwrightPath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(playwrightPath
  ? pathToFileURL(playwrightPath).href : "playwright");
const root = resolve(import.meta.dirname, "../../..");
const baseRef = process.env.BASE_REF || "HEAD";
const before = file => execFileSync("git", ["show", `${baseRef}:${file}`],
  { cwd: root, encoding: "utf8" });
const sourcePath = "packages/devkit/runtime/";
const sources = {
  before: splice(before(`${sourcePath}router.js`), before(`${sourcePath}patches.js`)),
  after: splice(await readFile(resolve(root, sourcePath, "router.js"), "utf8"),
    await readFile(resolve(root, sourcePath, "patches.js"), "utf8")),
};
const code = {};
for (const mode of ["before", "after"])
  code[mode] = (await minify(sources[mode], {
    parse: { bare_returns: true }, compress: { directives: false, passes: 2 },
    mangle: true, format: { comments: false },
  })).code;

// Confirm the server's actual response is empty, rather than assuming that
// English has no installed catalogue. The template uses its filesystem probe.
const initial = await fetch(new URL(startPath, host), {
  headers: { cookie: `${cookieName}=${cookieValue}` },
  signal: AbortSignal.timeout(timeoutMs),
});
const initialHtml = await initial.text();
if (!initial.ok || !initialHtml.includes(`menu-${theme}`))
  throw new Error("Session, START_PATH or installed THEME does not match");
const translationPath = initialHtml.match(/<script src="([^"]*\/translations\/[^"?]+)"/);
let emptyCatalog = false;
if (translationPath) {
  const response = await fetch(new URL(translationPath[1], host), {
    headers: { cookie: `${cookieName}=${cookieValue}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  emptyCatalog = response.ok && /^\s*window\.TR\s*=\s*\{\s*\};?\s*$/.test(await response.text());
}

let mode = "before";
let proxyError = null;
const server = createServer(async (req, res) => {
  try {
    const upstreamUrl = new URL(req.url, host);
    if (upstreamUrl.origin !== host.origin) throw new Error("Unexpected upstream origin");
    if (upstreamUrl.pathname === `/luci-static/resources/router-${theme}.js`) {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "public, max-age=3600" });
      res.end(code[mode]);
      return;
    }
    const headers = { ...req.headers, host: host.host,
      cookie: `${cookieName}=${cookieValue}`, "accept-encoding": "identity" };
    delete headers.connection;
    delete headers["content-length"];
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const response = await fetch(upstreamUrl, {
      method: req.method, headers, redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      ...(body.length ? { body } : {}),
    });
    const out = Object.fromEntries(response.headers);
    delete out["content-encoding"];
    delete out["content-length"];
    delete out["transfer-encoding"];
    delete out["set-cookie"];
    if (out.location?.startsWith(host.origin)) out.location = out.location.slice(host.origin.length);
    let bytes = Buffer.from(await response.arrayBuffer());
    if (out["content-type"]?.includes("text/html") && mode === "after") {
      let html = bytes.toString("utf8");
      const serial = new RegExp(`L\\.require\\('menu-${theme}'\\)\\.then\\(\\(\\) => \\{ if \\(window\\.navigation\\) L\\.require\\('router-${theme}'\\); \\}\\)`);
      if (!serial.test(html) && html.includes(`menu-${theme}`))
        throw new Error("Device footer differs: adapt the exact overlay before benchmarking");
      html = html.replace(serial, `L.require('menu-${theme}'); if (window.navigation) L.require('router-${theme}')`);
      if (emptyCatalog && translationPath)
        html = html.replace(`<script src="${translationPath[1]}"></script>`, "<script>window.TR={};</script>");
      bytes = Buffer.from(html);
    }
    res.writeHead(response.status, out);
    res.end(bytes);
  } catch (error) {
    proxyError = error.message;
    res.writeHead(502); res.end("Benchmark overlay failed");
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true,
  ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}) });
const samples = [];
const errors = [];
const median = values => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push({ mode, message: error.message }));
  await page.addInitScript(() => {
    window.__bench = {};
    const record = () => {
      const marks = window.__bench;
      if (!marks.menu && document.querySelector('#sidebar-list a[href], #sidebar-nav a[href]')) marks.menu = performance.now();
      if (!marks.router && document.getElementById('luci-nav-status')) marks.router = performance.now();
      if (!marks.view && document.querySelector('#view > :not(.spinning):not(script)')) marks.view = performance.now();
    };
    const observer = new MutationObserver(record);
    observer.observe(document, { childList: true, subtree: true });
    addEventListener('load', record, { once: true });
  });
  await page.goto(origin + startPath, { waitUntil: "load" });
  await page.waitForFunction(() => window.__bench.router && window.__bench.view,
    null, { timeout: 30000 });
  if (settleMs) await page.waitForTimeout(settleMs);
  return { context, page };
}
try {
  // Alternate order to reduce bias from device load, heat and filesystem cache.
  for (let run = 0; run < runs; run++) {
    for (mode of (run % 2 ? ["after", "before"] : ["before", "after"])) {
      const { context, page } = await open();
      const boot = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const resources = performance.getEntriesByType("resource");
        return { ...window.__bench, ttfb: nav.responseStart,
          dcl: nav.domContentLoadedEventEnd,
          menuRequests: resources.filter(r => new URL(r.name).pathname.endsWith('/admin/menu')).length,
          modules: resources.filter(r => /\/(menu|router)-[^/]+\.js/.test(new URL(r.name).pathname))
            .map(r => ({ name: new URL(r.name).pathname, start: r.startTime, duration: r.duration })),
          translation: resources.filter(r => r.name.includes('/translations/'))
            .map(r => ({ duration: r.duration, bytes: r.encodedBodySize })) };
      });
      samples.push({ mode, run, scenario: "boot", ...boot });
      await context.close();
      for (const path of paths) {
        const { context, page } = await open();
        const resultPromise = page.evaluate(async ({ path, theme, hoverMs, warmRevisit, startPath, realClick }) => {
          const router = await L.require(`router-${theme}`);
          const anchor = document.createElement('a'); anchor.href = path;
          anchor.id = 'luci-bench-target';
          anchor.textContent = 'Benchmark navigation';
          if (realClick) Object.assign(anchor.style, {
            position: 'fixed', right: '0', bottom: '0', zIndex: '2147483647',
            background: 'white', color: 'black', padding: '8px',
          });
          document.body.appendChild(anchor);
          performance.clearResourceTimings();
          const intentStart = performance.now();
          const intentEvents = [];
          for (const type of ['pointerover', 'pointerdown', 'focusin', 'click'])
            anchor.addEventListener(type, () => intentEvents.push({ type, time: performance.now() }));
          if (hoverMs) {
            anchor.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
            await new Promise(resolve => setTimeout(resolve, hoverMs));
          }
          const prewarm = performance.getEntriesByType('resource').filter(r => r.startTime >= intentStart).map(r => ({
            name: new URL(r.name).pathname, duration: r.duration, transferred: r.transferSize,
          }));
          window.__benchDocument = true;
          let started;
          if (realClick) {
            const clicked = new Promise((resolve, reject) => {
              navigation.addEventListener('navigatesuccess', resolve, { once: true });
              navigation.addEventListener('navigateerror', reject, { once: true });
            });
            anchor.addEventListener('pointerdown', () => { started = performance.now(); }, { once: true });
            window.__benchClickReady = true;
            await clicked;
          } else {
            if (!hoverMs)
              anchor.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
            started = performance.now();
            await navigation.navigate(path).finished;
          }
          const elapsed = performance.now() - started;
          anchor.remove();
          const result = { elapsed, sameDocument: window.__benchDocument === true,
            page: document.body.dataset.page, prewarm,
            intentEvents: intentEvents.map(e => ({ type: e.type, relativeToClick: e.time - started })),
            activeAfterCold: router.warmActive ?? null,
            queuedAfterCold: router.warmQueue?.length ?? null,
            // These started during intent but completed after the click, so
            // neither the earlier prewarm snapshot nor foreground contains them.
            overlapping: performance.getEntriesByType('resource')
              .filter(r => r.startTime >= intentStart && r.startTime < started && r.responseEnd >= started)
              .map(r => ({ name: new URL(r.name).pathname, duration: r.duration,
                transferred: r.transferSize, startBeforeClick: started - r.startTime,
                endAfterClick: r.responseEnd - started })),
            foreground: performance.getEntriesByType('resource').filter(r => r.startTime >= started)
              .map(r => ({ name: new URL(r.name).pathname, duration: r.duration,
                transferred: r.transferSize, startAfterClick: r.startTime - started,
                endAfterClick: r.responseEnd - started })) };
          if (warmRevisit) {
            await navigation.navigate(startPath).finished;
            const warmStarted = performance.now();
            await navigation.navigate(path).finished;
            result.warmElapsed = performance.now() - warmStarted;
            result.warmSameDocument = window.__benchDocument === true;
            result.warmPage = document.body.dataset.page;
            result.warmForeground = performance.getEntriesByType('resource').filter(r => r.startTime >= warmStarted)
              .map(r => ({ name: new URL(r.name).pathname, duration: r.duration, transferred: r.transferSize }));
          }
          result.activePrewarm = router.warmActive ?? null;
          result.queuedPrewarm = router.warmQueue?.length ?? null;
          return result;
        }, { path, theme, hoverMs, warmRevisit, startPath, realClick });
        // Observe evaluation rejection immediately, including while waiting
        // for the click target. A stuck RPC/navigation must reach cleanup.
        const clickPromise = realClick ? (async () => {
          await page.waitForFunction(() => window.__benchClickReady, null, { timeout: timeoutMs });
          await page.locator('#luci-bench-target').click({ timeout: timeoutMs });
        })() : Promise.resolve();
        let timer, result;
        try {
          [result] = await Promise.race([
            Promise.all([resultPromise, clickPromise]),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error(`Navigation timed out on ${path}`)), timeoutMs);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
        const expectedPage = path.slice("/cgi-bin/luci/".length).replaceAll("/", "-");
        if (!result.sameDocument || result.page !== expectedPage)
          throw new Error(`Navigation mismatch or MPA fallback on ${path}`);
        if (warmRevisit && (!result.warmSameDocument || result.warmPage !== expectedPage))
          throw new Error(`Warm navigation mismatch or MPA fallback on ${path}`);
        samples.push({ mode, run, scenario: path, ...result });
        await context.close();
      }
      process.stderr.write(`Completed ${mode} ${run + 1}/${runs}\n`);
    }
  }
  if (proxyError) throw new Error(proxyError);
  const summary = [];
  for (const scenario of ["boot", ...paths]) {
    for (const mode of ["before", "after"]) {
      const group = samples.filter(s => s.scenario === scenario && s.mode === mode);
      const fields = scenario === "boot" ? ["ttfb", "dcl", "menu", "router", "view"] :
        ["elapsed", ...(warmRevisit ? ["warmElapsed"] : [])];
      summary.push({ scenario, mode, n: group.length,
        ...Object.fromEntries(fields.map(f => [f, Number(median(group.map(s => s[f])).toFixed(1))])) });
    }
  }
  console.log(JSON.stringify({ date: new Date().toISOString(), browser: browser.version(),
    baseRef, baseCommit: execFileSync('git', ['rev-parse', baseRef], { cwd: root, encoding: 'utf8' }).trim(),
    routerSha256: Object.fromEntries(Object.entries(code).map(([name, value]) =>
      [name, createHash('sha256').update(value).digest('hex')])),
    theme, emptyCatalog, hoverMs, warmRevisit, settleMs, realClick, timeoutMs,
    scope: "Real device via loopback proxy; router/footer/empty-catalog overlay; no deployment", summary, errors, samples }, null, 2));
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
