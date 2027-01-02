import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeAsset, makePayload, makeToken, PNG_1X1_BASE64, JPEG_1X1_BASE64 } from "../helpers.js";

const SHARE_URL = "https://example.com/api/v1/themes/aurora/configs";

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
const JPEG_BASE64 = JPEG_1X1_BASE64;

const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const SVG_BASE64 = btoa(SVG_TEXT);

const LOGO_SVG_BASE64 = btoa('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>');

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function shareWithAssets(assetSpecs, colorSeed) {
  const assets = [];
  for (const spec of assetSpecs) {
    // eslint-disable-next-line no-await-in-loop
    assets.push(await makeAsset(spec.kind, spec.base64));
  }
  const res = await SELF.fetch(SHARE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      device_token: makeToken(),
      name: "AssetHost",
      payload: makePayload({
        colors: { light_bg: colorSeed },
        assets: assets.map((a) => a.manifest),
      }),
      assets: assets.map((a) => a.body),
    }),
  });
  expect(res.status).toBe(200);
  const id = (await res.json()).id;
  return { id, assets };
}

async function approve(id, kind, bytes, customMetadata) {
  await env.DB.prepare("UPDATE assets SET status = 'approved' WHERE config_id = ? AND kind = ?")
    .bind(id, kind)
    .run();
  await env.R2.put(`approved/${id}/${kind}`, bytes, customMetadata ? { customMetadata } : undefined);
}

describe("GET /assets/:id/:kind", () => {
  it("returns 404 not_found while the asset is pending", async () => {
    const { id } = await shareWithAssets([{ kind: "favicon_png" }], "#100001");

    const res = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("returns 404 not_found for an unknown config id", async () => {
    const res = await SELF.fetch("https://example.com/assets/nonexist/favicon_png");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("serves an approved logo_svg with svg Content-Type, 60s must-revalidate + ETag headers, and CSP/nosniff", async () => {
    const { id, assets } = await shareWithAssets([{ kind: "logo_svg", base64: SVG_BASE64 }], "#100002");
    const bytes = base64ToBytes(SVG_BASE64);
    await approve(id, "logo_svg", bytes);

    const res = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60, must-revalidate");
    expect(res.headers.get("etag")).toBe(`"${assets[0].manifest.sha256}"`);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const body = new Uint8Array(await res.arrayBuffer());
    expect(body).toEqual(bytes);
    expect(assets[0].manifest.kind).toBe("logo_svg");
  });

  it("serves an approved favicon_png with image/png Content-Type, nosniff, ETag, and no CSP header", async () => {
    const { id, assets } = await shareWithAssets([{ kind: "favicon_png" }], "#100003");
    const bytes = base64ToBytes(PNG_1X1_BASE64);
    await approve(id, "favicon_png", bytes);

    const res = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60, must-revalidate");
    expect(res.headers.get("etag")).toBe(`"${assets[0].manifest.sha256}"`);
    expect(res.headers.get("content-security-policy")).toBeNull();
    // Final-review Finding 3: nosniff applies to every /assets/ response, not
    // just logo_svg.
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    // Drain the R2-backed body stream fully — an unconsumed stream can leave
    // the isolated-storage snapshot for this test unable to pop cleanly (see
    // https://developers.cloudflare.com/workers/testing/vitest-integration/known-issues/#isolated-storage).
    await res.arrayBuffer();
  });

  it("returns 304 Not Modified for matching strong, weak, or wildcard If-None-Match before reading R2", async () => {
    const { id, assets } = await shareWithAssets([{ kind: "favicon_png" }], "#100009");
    const sha = assets[0].manifest.sha256;
    const expectedEtag = `"${sha}"`;

    // Mark approved in D1 WITHOUT writing an R2 object at all: proves 304
    // short-circuits from D1 metadata before touching R2!
    await env.DB.prepare("UPDATE assets SET status = 'approved' WHERE config_id = ? AND kind = 'favicon_png'")
      .bind(id)
      .run();

    for (const inm of [expectedEtag, `W/${expectedEtag}`, `"other", W/${expectedEtag}`, "*"]) {
      // eslint-disable-next-line no-await-in-loop
      const res304 = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`, {
        headers: { "If-None-Match": inm, Origin: "http://192.168.1.1" },
      });
      expect(res304.status).toBe(304);
      expect(res304.headers.get("cache-control")).toBe("public, max-age=60, must-revalidate");
      expect(res304.headers.get("etag")).toBe(expectedEtag);
      expect(res304.headers.get("access-control-allow-origin")).toBe("*");
      // eslint-disable-next-line no-await-in-loop
      expect((await res304.arrayBuffer()).byteLength).toBe(0);
    }

    // Now put the R2 object and verify a non-matching If-None-Match falls through to 200.
    const bytes = base64ToBytes(PNG_1X1_BASE64);
    await env.R2.put(`approved/${id}/favicon_png`, bytes);
    const res200 = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`, {
      headers: { "If-None-Match": '"deadbeef"' },
    });
    expect(res200.status).toBe(200);
    expect(res200.headers.get("etag")).toBe(expectedEtag);
    expect(new Uint8Array(await res200.arrayBuffer())).toEqual(bytes);
  });

  it("serves an approved login_bg as image/png or image/jpeg based on stored format metadata", async () => {
    const pngShare = await shareWithAssets([{ kind: "login_bg" }], "#100004");
    await approve(pngShare.id, "login_bg", base64ToBytes(PNG_1X1_BASE64), { format: "png" });

    const pngRes = await SELF.fetch(`https://example.com/assets/${pngShare.id}/login_bg`);
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    await pngRes.arrayBuffer();

    const jpegShare = await shareWithAssets([{ kind: "login_bg", base64: JPEG_BASE64 }], "#100005");
    await approve(jpegShare.id, "login_bg", base64ToBytes(JPEG_BASE64), { format: "jpeg" });

    const jpegRes = await SELF.fetch(`https://example.com/assets/${jpegShare.id}/login_bg`);
    expect(jpegRes.status).toBe(200);
    expect(jpegRes.headers.get("content-type")).toBe("image/jpeg");
    await jpegRes.arrayBuffer();
  });

  it("serves an approved main_bg as image/png or image/jpeg based on stored format metadata", async () => {
    const pngShare = await shareWithAssets([{ kind: "main_bg" }], "#100007");
    await approve(pngShare.id, "main_bg", base64ToBytes(PNG_1X1_BASE64), { format: "png" });

    const pngRes = await SELF.fetch(`https://example.com/assets/${pngShare.id}/main_bg`);
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    await pngRes.arrayBuffer();

    const jpegShare = await shareWithAssets([{ kind: "main_bg", base64: JPEG_BASE64 }], "#100008");
    await approve(jpegShare.id, "main_bg", base64ToBytes(JPEG_BASE64), { format: "jpeg" });

    const jpegRes = await SELF.fetch(`https://example.com/assets/${jpegShare.id}/main_bg`);
    expect(jpegRes.status).toBe(200);
    expect(jpegRes.headers.get("content-type")).toBe("image/jpeg");
    await jpegRes.arrayBuffer();
  });

  it("a rejected/never-approved asset among several stays 404 while its sibling is approved", async () => {
    const { id } = await shareWithAssets(
      [{ kind: "favicon_png" }, { kind: "logo_svg", base64: SVG_BASE64 }],
      "#100006"
    );
    await approve(id, "logo_svg", base64ToBytes(SVG_BASE64));

    const svgRes = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(svgRes.status).toBe(200);
    await svgRes.arrayBuffer();

    const pngRes = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`);
    expect(pngRes.status).toBe(404);
    await pngRes.json();
  });

  it("a removed config's approved asset is no longer served", async () => {
    const token = makeToken();
    const asset = await makeAsset("logo_svg", LOGO_SVG_BASE64);
    const shared = await SELF.fetch("https://example.com/api/v1/themes/aurora/configs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Removable",
        payload: makePayload({ assets: [asset.manifest] }),
        assets: [asset.body],
      }),
    });
    expect(shared.status).toBe(200);
    const { id } = await shared.json();

    // 直接把 assets 行推到 approved 并写好 R2 对象，跳过整套审核流程——
    // 这条用例要验的是配置状态这道闸，不是审核流程本身。
    await env.R2.put(`approved/${id}/logo_svg`, base64ToBytes(LOGO_SVG_BASE64));
    await env.DB.prepare(
      "UPDATE assets SET status = 'approved', r2_key = ? WHERE config_id = ? AND kind = 'logo_svg'"
    ).bind(`approved/${id}/logo_svg`, id).run();

    const before = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(before.status).toBe(200);
    await before.arrayBuffer();

    await env.DB.prepare("UPDATE configs SET status = 'removed' WHERE id = ?").bind(id).run();

    const after = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(after.status).toBe(404);
    await after.json();
  });
});
