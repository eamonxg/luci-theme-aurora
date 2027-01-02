import assert from "node:assert/strict";
import test from "node:test";
import { loadPatches, loadRouter } from "./harness.js";

test("patch prefixes follow the header's segment-boundary rule", () => {
  const { patchPrefixes } = loadPatches();

  assert.deepEqual(patchPrefixes(["admin", "status", "logs", "dmesg"]), [
    "admin",
    "admin-status",
    "admin-status-logs",
    "admin-status-logs-dmesg",
  ]);
});

test("the asset version from the body is appended like luci.mk does", () => {
  const p = loadPatches();

  assert.equal(p.patchAssetUrl("/x.css"), "/x.css");
  p.document.body.dataset.assetVersion = "1.2.3";
  assert.equal(p.patchAssetUrl("/x.css"), "/x.css?v=1.2.3");
});

test("installed patches are enabled by prefix, css linked once, js returned pending", () => {
  const p = loadPatches();
  const appended = [];
  p.document.head.appendChild = (el) => (appended.push(el), el);
  p.document.body.dataset.patches =
    "admin-status.css admin-status-logs.js admin-system.css";

  const pending = p.applyPatches(["admin", "status", "logs", "dmesg"]);

  assert.deepEqual(pending, ["admin-status-logs"]);
  assert.deepEqual(
    appended.map((el) => [el.tag, el["data-luci-patch"], el.href]),
    [["link", "admin-status", "/luci-static/theme/patches/admin-status.css"]],
  );
});

test("a mounted patch is unmounted on the next navigate and mounted on navigated", () => {
  const p = loadPatches();
  const calls = [];
  p.window.luciPatches = {
    "admin-status-logs": {
      mount: () => calls.push("mount"),
      unmount: () => calls.push("unmount"),
    },
  };
  p.document.querySelector = (sel) =>
    sel.includes("script[") ? { tag: "script" } : null;
  p.document.body.dataset.patches = "admin-status-logs.js";

  p.listeners["luci-navigate"]({ detail: { request: ["admin", "status", "logs"] } });
  p.listeners["luci-navigated"]();
  p.listeners["luci-navigate"]({ detail: { request: ["admin", "system"] } });

  assert.deepEqual(calls, ["unmount", "mount", "unmount"]);
});

test("the spliced module still evaluates and exposes the router", () => {
  const router = loadRouter({ tree: {}, extensions: true });

  assert.equal(typeof router.route, "function");
  assert.equal(typeof router.contract, "function");
});
