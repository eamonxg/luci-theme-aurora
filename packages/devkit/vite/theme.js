/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 *
 * Shared declarative Vite configuration factory for native-CSS LuCI themes in
 * `eamonxg/openwrt-aurora`. Zero Tailwind CSS dependencies; compiles native CSS with
 * LightningCSS (`@custom-media`, private `--_*` AST mangling, dead-var pruning,
 * integrity checks), inlines & minifies LuCI resource JS, compiles `.dev/ucode-src/*.ut`
 * templates, and wires the dev server proxy + mock pages + SSH template sync.
 */
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";
import {
  extractVarReferences,
  LIGHTNINGCSS_TARGETS,
  optimizeCss,
} from "../build/css-optimize.js";
import { minifyLuciJs } from "../build/js-bundle.js";
import { compileUtTemplate } from "../build/ut-compile.js";
import { injectMockBar, luciDev } from "./dev.js";
import { luciRouter } from "./router.js";

const tag = (name) => `${new Date().toLocaleTimeString("en-US")} [${name}]`;

async function removeMacOsMetadata(dir) {
  if (!existsSync(dir)) return;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) await removeMacOsMetadata(p);
    else if (entry.name === ".DS_Store") await rm(p, { force: true });
  }
}

async function compileThemeTemplates(ucodeSrcDir, ucodeOutDir) {
  if (!existsSync(ucodeSrcDir)) return;
  const files = (await readdir(ucodeSrcDir)).filter((f) => f.endsWith(".ut"));
  if (!files.length) return;
  await mkdir(ucodeOutDir, { recursive: true });
  await Promise.all(
    files.map(async (f) => {
      const src = await readFile(join(ucodeSrcDir, f), "utf8");
      const compiled = await compileUtTemplate(src, { filename: f });
      await writeFile(join(ucodeOutDir, f), compiled, "utf8");
    }),
  );
}

/**
 * @param {object} themeConfig  `luci-theme.config.js` default export
 * @param {object} [opts]
 * @param {string[]} [opts.publicTokens]        Public `:root` tokens protected from mangling & pruning
 * @param {string[]} [opts.allowedExternalVars] Runtime/template/JS-injected custom properties
 * @param {boolean}  [opts.pruneMainVars]       Prune unreferenced custom properties in `main.css` (default false)
 * @param {string}   [opts.baseOnBuild]         Vite `base` during `vite build` (e.g. `"/luci-static/"`)
 */
export function defineLuciTheme(
  themeConfig,
  {
    publicTokens = [],
    allowedExternalVars = [],
    pruneMainVars = false,
    baseOnBuild,
  } = {},
) {
  const CURRENT_DIR = process.cwd();
  const PROJECT_ROOT = resolve(CURRENT_DIR, "..");
  const name = themeConfig.name;
  if (!name) throw new Error("defineLuciTheme: themeConfig.name is required");

  const BUILD_OUTPUT = resolve(PROJECT_ROOT, "htdocs/luci-static");
  const PATCH_SRC_DIR = resolve(CURRENT_DIR, "src/media/patches");
  const UCODE_SRC_DIR = resolve(CURRENT_DIR, "ucode-src");
  const UCODE_OUT_DIR = resolve(PROJECT_ROOT, `ucode/template/themes/${name}`);
  const PATCH_ALIASES = themeConfig.patchAliases ?? {};

  function createUtCompilePlugin() {
    return {
      name: "luci-ut-compile",
      async buildStart() {
        await compileThemeTemplates(UCODE_SRC_DIR, UCODE_OUT_DIR);
      },
      configureServer(server) {
        if (!existsSync(UCODE_SRC_DIR)) return;
        compileThemeTemplates(UCODE_SRC_DIR, UCODE_OUT_DIR).catch((err) =>
          console.error(`${tag("UT Compile")} ${err?.message ?? err}`),
        );
        server.watcher.add(UCODE_SRC_DIR);
        const onUtChange = (file) => {
          if (file.startsWith(UCODE_SRC_DIR) && file.endsWith(".ut")) {
            compileThemeTemplates(UCODE_SRC_DIR, UCODE_OUT_DIR)
              .then(() => console.log(`${tag("UT Compile")} ${basename(file)} compiled`))
              .catch((err) =>
                console.error(`${tag("UT Compile")} ${basename(file)}: ${err?.message ?? err}`),
              );
          }
        };
        server.watcher.on("add", onUtChange);
        server.watcher.on("change", onUtChange);
      },
    };
  }

  function createJsCompressPlugin() {
    let outDir;
    return {
      name: "luci-js-compress",
      apply: "build",
      configResolved(cfg) {
        outDir = cfg.build.outDir;
      },
      async generateBundle() {
        const srcDir = resolve(CURRENT_DIR, "src/resource");
        if (!existsSync(srcDir)) return;
        const jsFiles = (await readdir(srcDir, { recursive: true })).filter((f) =>
          f.endsWith(".js"),
        );
        await Promise.all(
          jsFiles.map(async (relPath) => {
            const normalized = relPath.replace(/\\/g, "/");
            const fullPath = join(srcDir, relPath);
            const sourceCode = await readFile(fullPath, "utf8");
            const code = await minifyLuciJs(sourceCode, {
              resolveDir: dirname(fullPath),
              mangleToplevel: false,
            });
            const stem = normalized.startsWith("patches/")
              ? normalized.slice("patches/".length, -".js".length)
              : null;
            const outputPaths = stem
              ? [stem, ...(PATCH_ALIASES[stem] ?? [])].map((p) =>
                  join(outDir, name, "patches", `${p}.js`),
                )
              : [join(outDir, "resources", normalized)];
            for (const outputPath of outputPaths) {
              await mkdir(dirname(outputPath), { recursive: true });
              await writeFile(outputPath, code, "utf8");
            }
          }),
        );
      },
    };
  }

  function createCssPostOptimizePlugin() {
    return {
      name: "luci-css-optimize",
      apply: "build",
      enforce: "post",
      async closeBundle() {
        const themeOutDir = resolve(BUILD_OUTPUT, name);
        const patchesOutDir = join(themeOutDir, "patches");

        // Gather all var(--*) referenced by on-demand patches/*.css so main.css
        // never prunes public or private tokens consumed by page patches.
        const patchRefs = new Set();
        const patchFiles = existsSync(patchesOutDir)
          ? (await readdir(patchesOutDir))
              .filter((f) => f.endsWith(".css"))
              .sort()
          : [];
        for (const f of patchFiles) {
          const patchCss = await readFile(join(patchesOutDir, f), "utf8");
          for (const v of extractVarReferences(patchCss)) patchRefs.add(v);
        }

        const publicAndExternal = new Set([
          ...publicTokens,
          ...allowedExternalVars,
        ]);
        const mainKeepSet = new Set([...publicAndExternal, ...patchRefs]);

        // Optimize main.css FIRST so patches/*.css inherit its exact private
        // variable rename map (`--_au-*` / `--_sh-*`) and declared tokens.
        let mainRenameMap = new Map();
        let declaredInMain = new Set();
        const mainPath = join(themeOutDir, "main.css");
        if (existsSync(mainPath)) {
          const rawMain = await readFile(mainPath, "utf8");
          let rawMap = new Map();
          const optMain = optimizeCss(rawMain, {
            filename: "main.css",
            pruneVars: pruneMainVars,
            keepVars: mainKeepSet,
            protectedVars: publicAndExternal,
            allowedExternalVars: publicAndExternal,
            svgVarPrefix: "--_i",
            onRenameMap: (m) => {
              rawMap = m;
            },
          });
          // Only expose custom properties actually declared in main.css so
          // unresolved typos in patches/*.css are caught by verifyCssOutput.
          declaredInMain = new Set(
            [...optMain.matchAll(/(?<=[{;\s])(--[A-Za-z0-9_-]+)\s*:/g)].map(
              (m) => m[1],
            ),
          );
          mainRenameMap = new Map(
            [...rawMap.entries()].filter(([, short]) =>
              declaredInMain.has(short),
            ),
          );
          await writeFile(mainPath, optMain, "utf8");
        }

        const patchAllowedExternal = new Set([
          ...publicAndExternal,
          ...declaredInMain,
        ]);

        // Optimize patches/*.css with unique SVG custom-property prefixes per
        // patch file (`--_p0i0`, `--_p1i0`, ...) so unlayered `:root` rules in
        // patches never overwrite `@layer tokens` `:root { --_i0 }` in main.css.
        for (const [idx, f] of patchFiles.entries()) {
          const p = join(patchesOutDir, f);
          const raw = await readFile(p, "utf8");
          const opt = optimizeCss(raw, {
            filename: `patches/${f}`,
            pruneVars: false,
            protectedVars: publicAndExternal,
            allowedExternalVars: patchAllowedExternal,
            externalRenameMap: mainRenameMap,
            svgVarPrefix: `--_p${idx}i`,
          });
          await writeFile(p, opt, "utf8");
        }

        // Duplicate CSS patch aliases
        for (const [stem, aliases] of Object.entries(PATCH_ALIASES)) {
          const source = join(patchesOutDir, `${stem}.css`);
          if (!existsSync(source)) continue;
          const css = await readFile(source, "utf8");
          for (const alias of aliases) {
            await writeFile(join(patchesOutDir, `${alias}.css`), css, "utf8");
          }
        }

        // Optimize login.css (always prune unused tokens from the shared token sheet)
        const loginPath = join(themeOutDir, "login.css");
        if (existsSync(loginPath)) {
          const rawLogin = await readFile(loginPath, "utf8");
          const optLogin = optimizeCss(rawLogin, {
            filename: "login.css",
            pruneVars: true,
            keepVars: new Set(),
            protectedVars: publicAndExternal,
            allowedExternalVars: new Set(allowedExternalVars),
            svgVarPrefix: "--_li",
          });
          await writeFile(loginPath, optLogin, "utf8");
        }

        await Promise.all([
          removeMacOsMetadata(resolve(PROJECT_ROOT, "htdocs")),
          removeMacOsMetadata(resolve(PROJECT_ROOT, "ucode")),
        ]);
      },
    };
  }

  return defineConfig(({ mode, command }) => {
    const env = loadEnv(mode, CURRENT_DIR);
    const OPENWRT_RAW = env.VITE_OPENWRT_HOST || "192.168.1.1";
    const OPENWRT = new URL(
      /^https?:\/\//.test(OPENWRT_RAW) ? OPENWRT_RAW : `http://${OPENWRT_RAW}`,
    );
    const OPENWRT_URL = OPENWRT.origin;
    const OPENWRT_SSH_HOST = `root@${OPENWRT.hostname}`;
    const DEV_HOST = env.VITE_DEV_HOST || "127.0.0.1";
    const DEV_PORT = Number(env.VITE_DEV_PORT) || 5173;

    return {
      ...(baseOnBuild
        ? { base: command === "build" ? baseOnBuild : "/" }
        : {}),
      plugins: [
        createUtCompilePlugin(),
        luciRouter({ name }),
        ...luciDev(themeConfig, { sshHost: OPENWRT_SSH_HOST }),
        createJsCompressPlugin(),
        createCssPostOptimizePlugin(),
      ],
      css: {
        transformer: "lightningcss",
        lightningcss: {
          targets: LIGHTNINGCSS_TARGETS,
          drafts: { customMedia: true },
        },
      },
      build: {
        outDir: BUILD_OUTPUT,
        emptyOutDir: false,
        cssTarget: ["chrome120", "edge120", "firefox128", "safari17.2"],
        cssMinify: false,
        rollupOptions: {
          input: {
            main: resolve(CURRENT_DIR, "src/media/main.css"),
            login: resolve(CURRENT_DIR, "src/media/login.css"),
            ...Object.fromEntries(
              (existsSync(PATCH_SRC_DIR) ? readdirSync(PATCH_SRC_DIR) : [])
                .filter((f) => f.endsWith(".css") && !f.startsWith("_"))
                .map((f) => [
                  `patches/${f.slice(0, -4)}`,
                  join(PATCH_SRC_DIR, f),
                ]),
            ),
          },
          output: { assetFileNames: `${name}/[name].[ext]` },
        },
      },
      server: {
        host: DEV_HOST,
        port: DEV_PORT,
        proxy: {
          "/luci-static": {
            target: OPENWRT_URL,
            changeOrigin: true,
            secure: false,
          },
          "/cgi-bin": {
            target: OPENWRT_URL,
            changeOrigin: true,
            secure: false,
            selfHandleResponse: true,
            configure: (proxy) => {
              proxy.on("proxyReq", (proxyReq) => {
                proxyReq.removeHeader("accept-encoding");
              });
              proxy.on("proxyRes", (proxyRes, _req, res) => {
                const status = proxyRes.statusCode ?? 200;
                const ct = proxyRes.headers["content-type"] || "";
                if (!ct.includes("text/html")) {
                  res.writeHead(status, proxyRes.headers);
                  proxyRes.pipe(res);
                  return;
                }
                const chunks = [];
                proxyRes.on("data", (c) => chunks.push(c));
                proxyRes.on("end", () => {
                  let html = Buffer.concat(chunks).toString("utf-8");
                  const client = `<script type="module" src="/@vite/client"></script>`;
                  if (html.includes("</head>") && !html.includes("/@vite/client")) {
                    html = html.replace("</head>", `${client}\n\t</head>`);
                  }
                  if (html.includes("</head>") && !html.includes("/__bar.js")) {
                    html = injectMockBar(html, null);
                  }
                  const { "transfer-encoding": _, ...headers } = proxyRes.headers;
                  res.writeHead(status, {
                    ...headers,
                    "content-length": Buffer.byteLength(html),
                  });
                  res.end(html);
                });
              });
            },
          },
        },
        headers: { "Cache-Control": "no-store" },
      },
      resolve: {
        alias: {
          "@": resolve(CURRENT_DIR, "src"),
          "@assets": resolve(CURRENT_DIR, "src/assets"),
        },
      },
    };
  });
}
