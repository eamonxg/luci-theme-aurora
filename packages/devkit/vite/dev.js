import { exec } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { inlineResourceImports } from "../build/js-bundle.js";

const execAsync = promisify(exec);
const MOCK_BAR_CLIENT = fileURLToPath(
  new URL("../client/mock-bar.js", import.meta.url),
);

const tag = (name) => `${new Date().toLocaleTimeString("en-US")} [${name}]`;

// Snapshot listing + mock-bar injection are shared by the mock plugin (for
// /mocks/ snapshots) and the theme's own /cgi-bin proxy (for live device
// pages), so they live at module scope and injectMockBar is exported.
const MOCK_ROUTE = "/mocks";
const escapeHtml = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mockMeta = new Map();
function listMocks(mocksDir) {
  if (!existsSync(mocksDir)) return [];
  return readdirSync(mocksDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".html"))
    .map((d) => {
      const path = join(mocksDir, d.name);
      const mtimeMs = statSync(path).mtimeMs;
      let meta = mockMeta.get(d.name);
      if (!meta || meta.mtimeMs !== mtimeMs) {
        const page = readFileSync(path, "utf-8").match(/<body\b[^>]*\bdata-page="([^"]*)"/i)?.[1];
        meta = { mtimeMs, page: page || null };
        mockMeta.set(d.name, meta);
      }
      return { file: d.name, page: meta.page, mtimeMs };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** Inject the snapshot list + mock-bar script; also used by the theme proxy for live pages (current=null). */
export function injectMockBar(html, current = null) {
  const payload = JSON.stringify({
    current,
    mocks: listMocks(resolve(process.cwd(), "mocks")).map(({ file, page }) => ({ file, page })),
  }).replace(/</g, "\\u003c");
  const tags =
    `<script data-luci-mock>window.__LUCI_MOCKS__ = ${payload};</script>\n` +
    `    <script data-luci-mock defer src="${MOCK_ROUTE}/__bar.js"></script>\n  `;
  return html.includes("</head>") ? html.replace("</head>", `${tags}</head>`) : html + tags;
}

/**
 * The theme's dev/serve layer — everything `pnpm dev` needs and nothing the
 * build ships: it serves the theme's CSS/JS/patches/assets from source at
 * their /luci-static/ URLs, proxies mock snapshots, syncs .ut templates to a
 * device over ssh, and redirects / to the LuCI entry. None of it touches the
 * build output. Driven by the same luci-theme.config.js the build reads.
 *
 * @param {object} config          luci-theme.config.js
 * @param {string} config.name     media dir / theme name (aurora, shadcn…)
 * @param {string[]} [config.css]  CSS entry stems in src/media (default main, login)
 * @param {string[]} [config.resources] served JS modules under src/resource (menu-<name>…)
 * @param {{dir: string, only?: RegExp}} [config.assets] public dir served at /luci-static/<name>/
 * @param {Record<string,string[]>} [config.patchAliases] built-payload aliases
 * @param {{ sshHost?: string }} [opts] ssh target for ut-sync (root@host)
 */
export function luciDev(config, { sshHost } = {}) {
  const CURRENT_DIR = process.cwd();
  const PROJECT_ROOT = resolve(CURRENT_DIR, "..");
  const name = config.name;
  if (!name) throw new Error("luciDev: config.name is required");

  const cssEntries = config.css ?? ["main", "login"];
  const resources = config.resources ?? [];
  const patchAliases = config.patchAliases ?? {};
  const patchAliasSource = (stem) =>
    Object.entries(patchAliases).find(([, a]) => a.includes(stem))?.[0];

  const PATCH_PUBLIC_PREFIX = `/luci-static/${name}/patches/`;
  const PATCH_SRC_DIR = resolve(CURRENT_DIR, "src/media/patches");
  const JS_PATCH_SRC_DIR = resolve(CURRENT_DIR, "src/resource/patches");
  const ASSET_PUBLIC_PREFIX = `/luci-static/${name}/`;
  const ASSET_SRC_DIR = config.assets
    ? resolve(CURRENT_DIR, config.assets.dir)
    : null;
  const assetOnly = config.assets?.only ?? null;

  // Resolves a request under the theme's public dir, or null when it escapes,
  // is filtered out, or is not a file there.
  const localAsset = (relPath) => {
    if (!ASSET_SRC_DIR) return null;
    let decoded;
    try {
      decoded = decodeURIComponent(relPath);
    } catch {
      return null;
    }
    if (assetOnly && !assetOnly.test(decoded)) return null;
    const file = resolve(ASSET_SRC_DIR, decoded);
    if (!file.startsWith(ASSET_SRC_DIR + sep)) return null;
    return existsSync(file) && statSync(file).isFile() ? decoded : null;
  };

  // ---- local-serve: theme CSS/JS/patches/assets from source ----------------
  const cssRoutes = Object.fromEntries(
    cssEntries.map((e) => [
      `/luci-static/${name}/${e}.css`,
      `/src/media/${e}.css`,
    ]),
  );
  const jsRoutes = Object.fromEntries(
    resources.map((m) => [
      `/luci-static/resources/${m}.js`,
      `src/resource/${m}.js`,
    ]),
  );
  const MEDIA_SRC_DIR = resolve(CURRENT_DIR, "src/media").replace(/\\/g, "/");
  const reloadJsFiles = new Set(
    Object.values(jsRoutes).map((src) =>
      resolve(CURRENT_DIR, src).replace(/\\/g, "/"),
    ),
  );

  const localServe = {
    name: "luci-local-serve",
    apply: "serve",
    enforce: "pre",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();
        const [pathname, search] = req.url.split("?");
        const cssTarget = cssRoutes[pathname];
        if (cssTarget) {
          req.url = cssTarget + (search ? `?${search}` : "");
          return next();
        }
        if (pathname.startsWith(PATCH_PUBLIC_PREFIX) && pathname.endsWith(".css")) {
          const stem = basename(pathname, ".css");
          const source = existsSync(join(PATCH_SRC_DIR, `${stem}.css`))
            ? stem
            : patchAliasSource(stem);
          if (source && existsSync(join(PATCH_SRC_DIR, `${source}.css`))) {
            req.url = `/src/media/patches/${source}.css` + (search ? `?${search}` : "");
            return next();
          }
        }
        if (pathname.startsWith(PATCH_PUBLIC_PREFIX) && pathname.endsWith(".js")) {
          const stem = basename(pathname, ".js");
          const source = existsSync(join(JS_PATCH_SRC_DIR, `${stem}.js`))
            ? stem
            : patchAliasSource(stem);
          if (source && existsSync(join(JS_PATCH_SRC_DIR, `${source}.js`))) {
            try {
              const patchDir = JS_PATCH_SRC_DIR;
              const rawCode = await readFile(join(patchDir, `${source}.js`), "utf-8");
              const code = inlineResourceImports(rawCode, patchDir);
              res.setHeader("Content-Type", "text/javascript");
              res.setHeader("Cache-Control", "no-store");
              res.statusCode = 200;
              res.end(code);
              return;
            } catch (err) {
              console.error(`${tag("Serve")} ${pathname} → cannot read patches/${source}.js: ${err?.message ?? err}`);
            }
          }
        }
        if (pathname.startsWith(ASSET_PUBLIC_PREFIX)) {
          const asset = localAsset(pathname.slice(ASSET_PUBLIC_PREFIX.length));
          if (asset) {
            req.url = `/${name}/${asset}` + (search ? `?${search}` : "");
            return next();
          }
        }
        const jsPath = jsRoutes[pathname];
        if (jsPath) {
          try {
            const fullJsPath = resolve(CURRENT_DIR, jsPath);
            const rawCode = await readFile(fullJsPath, "utf-8");
            const code = inlineResourceImports(rawCode, resolve(fullJsPath, ".."));
            res.setHeader("Content-Type", "text/javascript");
            res.setHeader("Cache-Control", "no-store");
            res.statusCode = 200;
            res.end(code);
            return;
          } catch (err) {
            console.error(`${tag("Serve")} ${pathname} → cannot read ${jsPath}: ${err?.message ?? err}`);
          }
        }
        next();
      });
    },
    handleHotUpdate({ file, server }) {
      const nf = file.replace(/\\/g, "/");
      const isThemeCss = nf.startsWith(MEDIA_SRC_DIR + "/") && nf.endsWith(".css");
      const isJsPatch =
        nf.startsWith(JS_PATCH_SRC_DIR.replace(/\\/g, "/") + "/") && nf.endsWith(".js");
      if (isThemeCss || isJsPatch || reloadJsFiles.has(nf)) {
        console.log(`${tag("Serve")} ${relative(CURRENT_DIR, file)} → full reload`);
        server.ws.send({ type: "full-reload", path: "*" });
        return [];
      }
    },
  };

  // ---- mock pages ----------------------------------------------------------
  const MOCKS_DIR = resolve(CURRENT_DIR, "mocks");
  const MOCKS_STATIC_DIR = join(MOCKS_DIR, "static");
  const MOCK_SAVE_LIMIT = 20 * 1024 * 1024;
  const MOCK_MIME = {
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".map": "application/json; charset=utf-8",
  };
  const mockContentType = (file) =>
    MOCK_MIME[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream";
  const ensureDoctype = (html) =>
    /^\s*<!doctype/i.test(html) ? html : `<!doctype html>\n${html}`;
  const injectHmrClient = (html) => {
    if (html.includes("/@vite/client")) return html;
    const t = `\n    <script type="module" src="/@vite/client"></script>\n`;
    return html.includes("</head>") ? html.replace("</head>", `${t}  </head>`) : t + html;
  };
  const MOCK_RUNTIME_GUARD = `<script>
    (function () {
      var stub = new Proxy(function () {}, {
        get: function () { return stub; },
        apply: function () { return stub; },
        construct: function () { return stub; },
      });
      window.L = stub;
      window.LuCI = stub;
      window.XHR = stub;
    })();
    </script>`;
  const neutralizeLuciRuntime = (html) => {
    const stripped = html.replace(
      /<script\b[^>]*\bsrc="[^"]*(?:\/luci-static\/resources\/(?:luci|cbi|xhr)\.js|\/cgi-bin\/)[^"]*"[^>]*>\s*<\/script>/gi,
      "",
    );
    return stripped.includes("</head>")
      ? stripped.replace(/<head\b[^>]*>/i, (m) => `${m}\n    ${MOCK_RUNTIME_GUARD}`)
      : MOCK_RUNTIME_GUARD + stripped;
  };
  const readRequestBody = (req, limit) =>
    new Promise((resolveBody, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(Object.assign(new Error("body too large"), { statusCode: 413 }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf-8")));
      req.on("error", reject);
    });
  const relTime = (mtimeMs) => {
    const mins = Math.round((Date.now() - mtimeMs) / 60000);
    if (mins < 60) return `${Math.max(mins, 0)}m`;
    if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
    return `${Math.round(mins / (60 * 24))}d`;
  };
  const renderMockIndex = (entries) => {
    const rows = entries.length
      ? entries
          .map((e) => {
            const meta = [e.page ?? "no data-page", relTime(e.mtimeMs)].map(escapeHtml).join(" · ");
            return `<li><a href="${MOCK_ROUTE}/${encodeURIComponent(e.file)}">${escapeHtml(e.file)}<span class="meta">${meta}</span></a></li>`;
          })
          .join("\n      ")
      : `<li class="empty">No snapshots yet — open a page through the dev proxy and press <code>Alt/Option+Shift+S</code>, or drop a page's HTML into <code>.dev/mocks/</code></li>`;
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(name)} mock pages</title>
  <style>
    body{font:15px/1.6 system-ui,-apple-system,sans-serif;max-width:680px;margin:48px auto;padding:0 20px;color:#1a1a1a}
    h1{font-size:20px;margin:0 0 4px}
    p.sub{color:#888;font-size:13px;margin:0 0 24px}
    ul{list-style:none;padding:0;margin:0}
    li{margin:8px 0}
    li a{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:8px 14px;border:1px solid #d0d0d0;border-radius:8px;text-decoration:none;color:#0a7d4b;font-weight:500}
    li a .meta{color:#888;font-size:12px;font-weight:400;white-space:nowrap}
    li a:hover{background:#f5f5f5}
    li.empty{color:#888}
    code{background:#f0f0f0;padding:1px 6px;border-radius:4px;font-size:13px}
    @media(prefers-color-scheme:dark){body{background:#111;color:#eee}li a{border-color:#333;color:#4ade80}li a:hover{background:#1c1c1c}code{background:#222}}
  </style>
</head>
<body>
  <h1>${escapeHtml(name)} mock pages</h1>
  <p class="sub">Saved snapshots served against the live theme. Edit theme CSS/JS → the open page hot-reloads; links between captured pages navigate in place.</p>
  <ul>
      ${rows}
  </ul>
</body>
</html>`;
  };

  const mock = {
    name: "luci-mock-pages",
    apply: "serve",
    enforce: "pre",
    configureServer(server) {
      const sendJson = (res, status, body) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(body));
      };
      const mockMissLogged = new Set();
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();
        const [pathname] = req.url.split("?");
        const inMocks = pathname === MOCK_ROUTE || pathname.startsWith(`${MOCK_ROUTE}/`);
        if (!inMocks && !pathname.startsWith("/luci-static/")) return next();
        try {
          if (pathname === `${MOCK_ROUTE}/__bar.js`) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/javascript; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(await readFile(MOCK_BAR_CLIENT, "utf-8"));
            return;
          }
          if (pathname === `${MOCK_ROUTE}/__save`) {
            if (req.method !== "POST") return sendJson(res, 405, { error: "POST only" });
            if (req.headers["x-luci-capture"] !== "1")
              return sendJson(res, 403, { error: "missing capture header" });
            const html = (await readRequestBody(req, MOCK_SAVE_LIMIT))
              .replace(/<script\b[^>]*\bdata-luci-mock\b[^>]*>[\s\S]*?<\/script>\s*/gi, "")
              .replace(/<script[^>]*\bsrc="\/@vite\/client"[^>]*>\s*<\/script>\s*/gi, "");
            const page = html.match(/<body\b[^>]*\bdata-page="([^"]*)"/i)?.[1] ?? "";
            const safe = page.replace(/[^\w.-]/g, "-").replace(/^\.+/, "");
            const file = `${safe.slice(0, 120) || `snapshot-${Date.now()}`}.html`;
            await mkdir(MOCKS_DIR, { recursive: true });
            await writeFile(join(MOCKS_DIR, file), ensureDoctype(html), "utf-8");
            console.log(`${tag("Mocks")} captured ${file}${page ? ` (${page})` : ""}`);
            return sendJson(res, 200, { file, page: page || null });
          }
          if (pathname === MOCK_ROUTE || pathname === `${MOCK_ROUTE}/`) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(renderMockIndex(listMocks(MOCKS_DIR)));
            return;
          }
          if (inMocks && pathname.endsWith(".html")) {
            const file = resolve(MOCKS_DIR, basename(decodeURIComponent(pathname)));
            if (!file.startsWith(MOCKS_DIR + sep) || !existsSync(file) || !statSync(file).isFile()) {
              res.statusCode = 404;
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.end(`<!doctype html><meta charset="utf-8"><p>Mock not found — <a href="${MOCK_ROUTE}/">back to index</a>`);
              return;
            }
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            const snapshot = await readFile(file, "utf-8");
            res.end(ensureDoctype(injectMockBar(injectHmrClient(neutralizeLuciRuntime(snapshot)), basename(file))));
            return;
          }
          if (pathname.startsWith("/luci-static/")) {
            const file = resolve(MOCKS_STATIC_DIR, decodeURIComponent(pathname.slice(1)));
            if (file.startsWith(MOCKS_STATIC_DIR + sep) && existsSync(file) && statSync(file).isFile()) {
              res.statusCode = 200;
              res.setHeader("Content-Type", mockContentType(file));
              res.setHeader("Cache-Control", "no-store");
              res.end(await readFile(file));
              return;
            }
            const referer = req.headers.referer ?? "";
            if (new URL(referer, "http://_").pathname.startsWith(`${MOCK_ROUTE}/`)) {
              if (!mockMissLogged.has(pathname)) {
                mockMissLogged.add(pathname);
                console.log(`${tag("Mocks")} miss ${pathname} → 404 (mirror it at .dev/mocks/static${pathname} to serve it)`);
              }
              res.statusCode = 404;
              res.setHeader("Cache-Control", "no-store");
              res.end();
              return;
            }
            const deadline = setTimeout(() => {
              if (!res.headersSent && res.writable) {
                console.log(`${tag("Proxy")} ${pathname} → 504 after 5s (router unreachable?)`);
                res.statusCode = 504;
                res.end();
              }
            }, 5000);
            res.on("close", () => clearTimeout(deadline));
          }
          next();
        } catch (err) {
          const status = err?.statusCode ?? (err instanceof URIError ? 400 : 500);
          console.error(`${tag("Mocks")} ${req.url}: ${err?.message ?? err}`);
          if (res.headersSent) {
            res.destroy();
            return;
          }
          if (pathname === `${MOCK_ROUTE}/__save`) sendJson(res, status, { error: String(err?.message ?? err) });
          else {
            res.statusCode = status;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end(status === 400 ? "Bad request" : "Mock route error");
          }
        }
      });
    },
  };

  // ---- ut-sync: push .ut templates to the device over ssh ------------------
  const UT_TEMPLATE_DIR = resolve(PROJECT_ROOT, `ucode/template/themes/${name}`);
  const UT_REMOTE_DIR = `/usr/share/ucode/luci/template/themes/${name}`;
  const SSH_ARGS = "-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5";
  const utTag = () => tag("UT Sync");
  const parseHost = (h) => h.split("@").pop();
  const reportSshError = (err, host) => {
    const h = parseHost(host);
    const stderr = err?.stderr || err?.message || "";
    if (stderr.includes("Host key verification failed") || stderr.includes("REMOTE HOST IDENTIFICATION HAS CHANGED")) {
      console.error(`\n${utTag()} SSH host key mismatch for ${h}.`);
      console.error(`${utTag()} The device may have been reflashed. Run:\n`);
      console.error(`  ssh-keygen -R ${h}\n`);
    } else if (stderr.includes("Permission denied") || stderr.includes("Authentication failed")) {
      console.error(`\n${utTag()} SSH authentication failed for ${host}.`);
      console.error(`${utTag()} Run \`pnpm setup:router\` to configure passwordless login.\n`);
    } else if (stderr.includes("Connection refused") || stderr.includes("Connection timed out") || stderr.includes("No route to host")) {
      console.error(`\n${utTag()} Cannot reach ${h}. Check that the device is online and SSH is enabled.\n`);
    } else {
      console.error(`\n${utTag()} SSH connection failed: ${stderr}\n`);
    }
  };
  const checkSshConnection = async (host) => {
    try {
      await execAsync(`ssh ${SSH_ARGS} "${host}" echo ok`);
      console.log(`${utTag()} SSH connection to ${host} verified.`);
      return true;
    } catch (err) {
      reportSshError(err, host);
      return false;
    }
  };

  const utSync = {
    name: "luci-ut-sync",
    apply: "serve",
    configureServer(server) {
      if (!sshHost) return;
      let dirty = false;
      let flushing = null;
      let timer = null;
      const pending = new Set();
      const pushAll = () =>
        execAsync(
          `tar -C "${UT_TEMPLATE_DIR}" -cf - . | ssh ${SSH_ARGS} "${sshHost}" "mkdir -p '${UT_REMOTE_DIR}' && tar -xf - -C '${UT_REMOTE_DIR}'"`,
        );
      const flush = () => {
        if (!flushing) {
          flushing = (async () => {
            while (dirty) {
              dirty = false;
              const files = [...pending];
              pending.clear();
              const started = Date.now();
              try {
                await pushAll();
                const what = files.length ? files.join(", ") : "all templates";
                console.log(`${utTag()} ${what} → ${sshHost} (${Date.now() - started}ms)`);
                server.ws.send({ type: "full-reload", path: "*" });
              } catch (err) {
                files.forEach((f) => pending.add(f));
                reportSshError(err, sshHost);
                break;
              }
            }
            flushing = null;
          })();
        }
        return flushing;
      };
      const markDirty = () => {
        dirty = true;
        if (timer) clearTimeout(timer);
        timer = setTimeout(flush, 150);
      };
      console.log(`${utTag()} ${relative(PROJECT_ROOT, UT_TEMPLATE_DIR)}/*.ut → ${sshHost}:${UT_REMOTE_DIR}`);
      checkSshConnection(sshHost).then((ok) => {
        if (ok) markDirty();
      });
      server.watcher.add(UT_TEMPLATE_DIR);
      const onTemplateEvent = (file) => {
        if (file.startsWith(UT_TEMPLATE_DIR) && file.endsWith(".ut")) {
          pending.add(basename(file));
          markDirty();
        }
      };
      server.watcher.on("add", onTemplateEvent);
      server.watcher.on("change", onTemplateEvent);
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/cgi-bin") || (!dirty && !flushing)) return next();
        if (timer) clearTimeout(timer);
        console.log(`${utTag()} Holding ${req.url} until templates sync…`);
        flush().then(() => next(), () => next());
      });
    },
  };

  // ---- redirect / → the LuCI entry -----------------------------------------
  const redirect = {
    name: "luci-redirect",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === "/" || req.url === "/index.html") {
          res.writeHead(302, { Location: "/cgi-bin/luci" });
          res.end();
          return;
        }
        next();
      });
    },
  };

  return [redirect, localServe, mock, utSync];
}
