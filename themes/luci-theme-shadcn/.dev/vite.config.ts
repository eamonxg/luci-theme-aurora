/**
 * Copyright (C) 2025 eamonxg <eamonxiong@gmail.com>
 * Licensed under the Apache License, Version 2.0.
 */
import { defineLuciTheme } from "@eamonxg/luci-theme-devkit/vite/theme";
import config from "./luci-theme.config.js";

export default defineLuciTheme(config, {
  baseOnBuild: "/luci-static/",
  pruneMainVars: true,
  publicTokens: [
    "--breakpoint-md",
    "--radius-base",
    "--font-sans",
    "--font-mono",
    "--spacing",
    "--shadow-sm",
  ],
  allowedExternalVars: ["--zone-color-rgb"],
});
