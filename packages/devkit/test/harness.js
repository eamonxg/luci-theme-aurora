import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splice } from "../runtime/splice.js";

const RUNTIME = resolve(import.meta.dirname, "../runtime");

export const routerSource = readFileSync(resolve(RUNTIME, "router.js"), "utf8");
export const patchesSource = readFileSync(
  resolve(RUNTIME, "patches.js"),
  "utf8",
);

// The module returns a class from its top level (LuCI factory shape); the
// factory is built without a Navigation API so __init__ stays inert.
// `extensions` splices patches.js in exactly as the build does.
export function loadRouter({
  tree,
  scriptname = "/cgi-bin/luci",
  extensions = false,
  location = "https://r/cgi-bin/luci/admin/status/overview",
  document: doc,
  runtime = {},
  fetch: fetchResource = globalThis.fetch,
  navigator: connectionInfo = {},
} = {}) {
  const window = {
    location: new URL(location),
    L: {
      env: {
        scriptname,
        base_url: "/luci-static/resources",
        resource_version: "1",
        media: "/luci-static/theme",
      },
      ...runtime,
    },
  };
  const document = doc ?? {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const source = extensions
    ? splice(routerSource, patchesSource)
    : routerSource;
  const router = new Function(
    "window",
    "document",
    "L",
    "E",
    "baseclass",
    "ui",
    "poll",
    "rpc",
    "fetch",
    "navigator",
    source,
  )(
    window,
    document,
    window.L,
    () => ({}),
    { extend: (value) => value },
    {},
    {},
    {},
    fetchResource,
    connectionInfo,
  );

  router.tree = tree;
  return router;
}

// patches.js alone, with its module-scope helpers exposed for assertions.
export function loadPatches({ document: doc } = {}) {
  const listeners = {};
  const document = doc ?? {
    body: { dataset: {} },
    head: { appendChild: (el) => el },
    querySelector: () => null,
    addEventListener: (type, fn) => (listeners[type] = fn),
  };
  const window = { L: { env: { media: "/luci-static/theme" } } };
  const E = (tag, attrs = {}) => ({ tag, ...attrs, addEventListener() {} });
  const exposed = new Function(
    "window",
    "document",
    "RT",
    "E",
    "PATCH_ATTR",
    `${patchesSource}\nreturn { patchPrefixes, patchAssetUrl, installedPatches, applyPatches, mountPatches, unmountPatches };`,
  )(window, document, window.L, E, "data-luci-patch");

  return { ...exposed, listeners, window, document };
}
