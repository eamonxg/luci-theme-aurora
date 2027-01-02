import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

// `files` is a whitelist: a module reachable from an entry point but missing
// from it is absent from the published tarball (v1.3.0 shipped that way).
// Directory entries ("aurora/", "dist/") whitelist their whole subtree.
const published = (file) =>
  pkg.files.some((f) => (f.endsWith("/") ? file.startsWith(f) : file === f));

const localImports = (file) => {
  const src = readFileSync(resolve(root, file), "utf8");
  const dir = dirname(file);
  return [...src.matchAll(/from\s+"(\.\.?\/[^"]+)"/g)].map((m) =>
    resolve("/", dir, m[1]).slice(1),
  );
};

test("every module reachable from an entry point is in files", () => {
  const entries = Object.values(pkg.exports)
    .map((p) => p.replace(/^\.\//, ""))
    .filter((p) => p.endsWith(".js"));
  const seen = new Set();
  const queue = [...entries];

  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const dep of localImports(file)) queue.push(dep);
  }

  for (const file of seen) {
    assert.ok(
      published(file),
      `${file} is reachable from an entry point but not covered by package.json "files"`,
    );
  }
});

test("every concrete entry point in exports is itself published", () => {
  for (const target of Object.values(pkg.exports)) {
    const file = target.replace(/^\.\//, "");
    if (!file.endsWith(".js")) continue;
    assert.ok(published(file), `export target not in files: ${file}`);
  }
});
