/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineLuciTheme } from "@eamonxg/luci-theme-devkit/vite/theme";
import config from "./luci-theme.config.js";

const require = createRequire(import.meta.url);
const publicTokens = JSON.parse(
  readFileSync(
    require.resolve("@eamonxg/luci-theme-tokens/dist/aurora/public-tokens.json"),
    "utf8",
  ),
);

export default defineLuciTheme(config, {
  // Keep all 53 public :root tokens in main.css so luci-app-aurora-config
  // studio.js can probe every default token from /luci-static/aurora/main.css.
  pruneMainVars: true,
  publicTokens,
  allowedExternalVars: [
    "--fab-n",
    "--fab-i",
    "--fab-icon",
    "--mega-menu-height",
    "--mega-menu-duration",
    "--menu-rows",
    "--page-bg",
    "--page-bg-lqip",
    "--main-bg",
    "--main-bg-lqip",
    "--login-bg",
    "--login-bg-lqip",
    "--zone-color-rgb",
  ],
});
