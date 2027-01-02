import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { minify } from "terser";
import { splice } from "../runtime/splice.js";

const RUNTIME = fileURLToPath(new URL("../runtime/", import.meta.url));

// LuCI dependency declarations are string directives: keep them while
// enabling normal compression and local mangling.
const TERSER = {
  parse: { bare_returns: true },
  compress: { directives: false, passes: 2, toplevel: true },
  mangle: { toplevel: true },
  format: { comments: false, beautify: false },
};

/**
 * Ships the shared router as `resources/router-<name>.js`: served unminified
 * from this package in dev (`pnpm dev`), minified into the theme's build
 * output on `vite build`. The theme's footer keeps requiring
 * `router-<name>`; nothing else in the theme names the file.
 *
 * @param {{ name: string, patches?: boolean }} options
 *   name — the theme's media directory name (`aurora`, `shadcn`);
 *   patches — include the page-scoped patch loader (default true).
 */
export function luciRouter({ name, patches = true }) {
  if (!name) throw new Error("luciRouter: `name` is required");
  const publicPath = `/luci-static/resources/router-${name}.js`;
  let outDir;

  const source = async () =>
    splice(
      await readFile(join(RUNTIME, "router.js"), "utf8"),
      patches ? await readFile(join(RUNTIME, "patches.js"), "utf8") : "",
    );

  return {
    name: "luci-router",
    enforce: "pre",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split("?")[0] !== publicPath) return next();
        res.setHeader("Content-Type", "text/javascript");
        res.setHeader("Cache-Control", "no-store");
        res.end(await source());
      });
    },
    async generateBundle() {
      const { code } = await minify(await source(), TERSER);
      const out = join(outDir, "resources", `router-${name}.js`);
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, code, "utf8");
    },
  };
}
