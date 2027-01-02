#!/usr/bin/env node
// Removes this theme's build output. Reads the theme name from
// luci-theme.config.js in the current directory (run from .dev/).
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const cfg = (await import(pathToFileURL(resolve(process.cwd(), "luci-theme.config.js")).href)).default;
const root = resolve(process.cwd(), "..");
await rm(resolve(root, `htdocs/luci-static/${cfg.name}`), { recursive: true, force: true });
await rm(resolve(root, "htdocs/luci-static/resources"), { recursive: true, force: true });
await rm(resolve(root, `ucode/template/themes/${cfg.name}`), { recursive: true, force: true });
console.log(`Cleaned build output (${cfg.name}).`);
