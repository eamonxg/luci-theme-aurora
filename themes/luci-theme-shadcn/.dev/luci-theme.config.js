export default {
  name: "shadcn",
  css: ["main", "login"],
  resources: ["menu-shadcn", "sidebar-shadcn", "palette-shadcn", "login-globe-shadcn"],
  assets: { dir: "public/shadcn", only: /^icons\/[^/]+\.svg$/ },
  patchAliases: {},
};
