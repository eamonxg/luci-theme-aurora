#!/usr/bin/env node
// Rebuild sibling themes with this checkout's devkit before it is published.
// Only the installed symlink is replaced temporarily; manifests and locks stay
// untouched. Each original link is restored even when a build fails.
import { spawn } from "node:child_process";
import { lstat, readFile, readlink, symlink, unlink } from "node:fs/promises";
import { resolve } from "node:path";

const packageDir = resolve(import.meta.dirname, "..");
const workspace = resolve(packageDir, "../..");
const themes = process.argv.slice(2);
if (!themes.length) themes.push("aurora", "shadcn");
for (const theme of themes) {
  if (!/^[a-z0-9-]+$/.test(theme)) throw new Error(`Invalid theme: ${theme}`);
  const inMono = resolve(workspace, `themes/luci-theme-${theme}/.dev`);
  const dev = inMono;
  const manifest = JSON.parse(await readFile(resolve(dev, "package.json"), "utf8"));
  const dependency = "@eamonxg/luci-theme-devkit";
  if (!manifest.devDependencies?.[dependency])
    throw new Error(`${theme} does not consume ${dependency}`);
  const link = resolve(dev, "node_modules", dependency);
  if (!(await lstat(link)).isSymbolicLink())
    throw new Error(`${link} must be an installed symlink (run pnpm install first)`);
  const previous = await readlink(link);
  await unlink(link);
  try {
    await symlink(packageDir, link, "dir");
    console.log(`Building ${theme} with local devkit`);
    await new Promise((resolveBuild, reject) => {
      const child = spawn("pnpm", ["build"], { cwd: dev, stdio: "inherit" });
      // Let the child terminate, then restore the link before this process exits.
      const interrupt = () => child.kill("SIGTERM");
      process.on("SIGINT", interrupt);
      process.on("SIGTERM", interrupt);
      const cleanup = () => {
        process.off("SIGINT", interrupt);
        process.off("SIGTERM", interrupt);
      };
      child.once("error", error => { cleanup(); reject(error); });
      child.once("exit", (code, signal) => {
        cleanup();
        code === 0 ? resolveBuild() : reject(new Error(`${theme} build failed (${signal || code})`));
      });
    });
  } finally {
    // Do not replace a dependency another process changed during the build.
    const current = await readlink(link).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (current === packageDir) await unlink(link);
    else if (current !== null) throw new Error(`${link} changed concurrently; restore it manually`);
    await symlink(previous, link, "dir");
  }
}
