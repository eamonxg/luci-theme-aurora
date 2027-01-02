// Page-scoped patches across same-document navigations. The theme header
// discovers <media>/patches/<prefix>.css|js at render time, lists every
// installed file in body[data-patches] and marks the ones it linked with
// data-luci-patch; a JS patch registers window.luciPatches[stem] =
// { mount, unmount } and mounts itself once at evaluation. Spliced into the
// router module before its class (runtime/splice.js), so RT, E and
// PATCH_ATTR are in scope; nothing here runs unless the router navigates.
const patchPrefixes = (segs) => {
  const out = [];
  let acc = null;

  for (const seg of segs) out.push((acc = acc == null ? seg : `${acc}-${seg}`));

  return out;
};

// luci.mk appends ?v=PKG_VERSION to the theme's quoted asset URLs at package
// time; the header exposes the same value so links added here match.
const patchAssetUrl = (path) => {
  const v = document.body.dataset.assetVersion;
  return v ? `${path}?v=${v}` : path;
};

const installedPatches = () =>
  (document.body.dataset.patches ?? "").split(/\s+/).filter(Boolean);

const patchRegistry = () => (window.luciPatches ??= {});

let livePatches = new Set();
let pendingPatches = [];

// CSS patches are linked on first use and toggled by `disabled` afterwards;
// JS patches are returned for mounting once the new page is committed.
function applyPatches(segs) {
  const want = new Set(patchPrefixes(segs));
  const media = RT.env.media;
  const pending = [];

  for (const file of installedPatches()) {
    const stem = file.replace(/\.(css|js)$/, "");
    const needed = want.has(stem);

    if (file.endsWith(".css")) {
      let link = document.querySelector(`link[${PATCH_ATTR}="${stem}"]`);
      if (!link && needed) {
        link = E("link", {
          rel: "stylesheet",
          href: patchAssetUrl(`${media}/patches/${stem}.css`),
          [PATCH_ATTR]: stem,
        });
        document.head.appendChild(link);
      } else if (link) link.disabled = !needed;
    } else if (needed) pending.push(stem);
  }

  return pending;
}

function mountPatches(pending) {
  const registry = patchRegistry();
  livePatches = new Set(pending);

  for (const stem of pending) {
    const script = document.querySelector(`script[${PATCH_ATTR}="${stem}"]`);
    if (!script) {
      const el = E("script", {
        src: patchAssetUrl(`${RT.env.media}/patches/${stem}.js`),
        [PATCH_ATTR]: stem,
      });
      // The patch mounts itself on evaluation; if the user has already
      // navigated to a page without it by then, that mount is stale.
      el.addEventListener("load", () => {
        if (!livePatches.has(stem)) patchRegistry()[stem]?.unmount?.();
      });
      document.head.appendChild(el);
    } else registry[stem]?.mount?.();
  }
}

function unmountPatches() {
  livePatches = new Set();
  const registry = patchRegistry();
  for (const stem in registry) registry[stem].unmount?.();
}

document.addEventListener("luci-navigate", (ev) => {
  unmountPatches();
  pendingPatches = applyPatches(ev.detail.request);
});

document.addEventListener("luci-navigated", () => {
  mountPatches(pendingPatches);
  pendingPatches = [];
});
