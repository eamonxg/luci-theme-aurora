// Build-time composition of the router module: extensions are inserted
// before the class the module returns, so they share its scope and ship in
// the same file (one request per page, as before the split). Pure; used by
// the Vite plugin and by the tests, so both see the same source.
const CLASS_LINE = /^return baseclass\.extend\(/m;

export function splice(router, ...extensions) {
  const at = router.search(CLASS_LINE);
  if (at < 0) throw new Error("router.js: `return baseclass.extend(` not found");

  const body = extensions.filter(Boolean).join("\n");
  return body ? `${router.slice(0, at)}${body}\n\n${router.slice(at)}` : router;
}
