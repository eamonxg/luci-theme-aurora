import assert from "node:assert/strict";
import test from "node:test";
import { splice } from "../runtime/splice.js";

const router = `"use strict";\nconst A = 1;\n\nreturn baseclass.extend({\n  a() { return A; },\n});\n`;

test("extensions land before the class and share its scope", () => {
  const out = splice(router, "const B = 2;");

  assert.ok(out.indexOf("const B = 2;") < out.indexOf("return baseclass.extend("));
  assert.ok(out.startsWith('"use strict";\nconst A = 1;'));
});

test("no extension returns the router untouched", () => {
  assert.equal(splice(router), router);
  assert.equal(splice(router, ""), router);
});

test("a router without the class line is rejected", () => {
  assert.throws(() => splice("const x = 1;", "const y = 2;"), /not found/);
});
