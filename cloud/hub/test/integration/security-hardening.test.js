import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../../src/sanitize-svg.js";
import { updateConfigWithAssets, bytesSource } from "../../src/configs.js";
import worker, { runScheduledMaintenance } from "../../src/worker.js";
import { makeAsset, makePayload, PNG_1X1_BASE64 } from "../helpers.js";

const ADMIN_TOKEN = "test-admin-token";
const SHARE_URL = "https://example.com/api/v1/themes/aurora/configs";

function adminFetch(path, init = {}) {
  return SELF.fetch(`https://example.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${ADMIN_TOKEN}`,
      ...(init.headers ?? {}),
    },
  });
}

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function makeToken(seed) {
  return seed.repeat(64).slice(0, 64);
}

describe("SVG CSS escape sanitization & server-side approveConfig enforcement", () => {
  it("strips CSS hex/backslash-escaped url() and @import in <style> and style attributes", () => {
    const cssEscapedImport =
      '<svg xmlns="http://www.w3.org/2000/svg"><style>\\40 import "https://evil.example/x.css"; rect{fill:red}</style><rect width="10" height="10"/></svg>';
    expect(sanitizeSvg(cssEscapedImport)).toContain("<style/>");

    const cssEscapedUrl =
      '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:\\75 rl(https://evil.example/x.svg#a)}</style><rect width="10" height="10"/></svg>';
    expect(sanitizeSvg(cssEscapedUrl)).toContain("<style/>");

    const cssCommentUrl =
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" style="fill:u/**/rl(https://evil.example/a)"/></svg>';
    expect(sanitizeSvg(cssCommentUrl)).not.toContain("evil.example");
  });

  it("sanitizes malicious SVG server-side during POST /api/v1/admin/configs/:id/approve", async () => {
    const dirtySvg =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><style>\\40 import "https://evil.example/pwn.css";</style><circle cx="5" cy="5" r="4"/></svg>';
    const bytes = new TextEncoder().encode(dirtySvg);
    const hash = await sha256Hex(bytes);

    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: makeToken("a1"),
        name: "Server SVG Sanitization",
        payload: makePayload({
          colors: { light_bg: "#310001" },
          assets: [{ kind: "logo_svg", sha256: hash, size: bytes.byteLength }],
        }),
        assets: [{ kind: "logo_svg", data_b64: btoa(dirtySvg) }],
      }),
    });
    expect(shareRes.status).toBe(200);
    const { id } = await shareRes.json();

    // Bypass client-side review.js and submit raw dirty SVG directly to approve API.
    const approveRes = await adminFetch(`/api/v1/admin/configs/${id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assets: [{ kind: "logo_svg", data_b64: btoa(dirtySvg) }] }),
    });
    expect(approveRes.status).toBe(200);

    const served = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(served.status).toBe(200);
    const cleanText = await served.text();
    expect(cleanText).not.toContain("<script");
    expect(cleanText).not.toContain("onload");
    expect(cleanText).not.toContain("evil.example");
    expect(cleanText).toContain('<circle cx="5" cy="5" r="4"/>');
  });
});

describe("R2/D1 approved asset & full config snapshot rollback on update rejection (#10)", () => {
  it("restores payload.assets, content_hash, and normalized SVG source_sha256 when an updated config is rejected", async () => {
    const token = makeToken("b2");
    // Use an SVG with comments/extra whitespace so sanitizeSvg rewrites its bytes,
    // making sanitizedSha256V1 !== rawSha256V1!
    const rawSvgV1 =
      '<svg xmlns="http://www.w3.org/2000/svg"><!-- raw author comment -->   <rect width="8" height="8"/>   </svg>';
    const rawBytesV1 = new TextEncoder().encode(rawSvgV1);
    const rawHashV1 = await sha256Hex(rawBytesV1);
    const sanitizedSvgV1 = sanitizeSvg(rawSvgV1);
    const sanitizedBytesV1 = new TextEncoder().encode(sanitizedSvgV1);
    const sanitizedHashV1 = await sha256Hex(sanitizedBytesV1);
    expect(sanitizedHashV1).not.toBe(rawHashV1);

    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Rollback Test",
        payload: makePayload({
          colors: { light_bg: "#310010" },
          assets: [{ kind: "logo_svg", sha256: rawHashV1, size: rawBytesV1.byteLength }],
        }),
        assets: [{ kind: "logo_svg", data_b64: btoa(rawSvgV1) }],
      }),
    });
    expect(shareRes.status).toBe(200);
    const { id } = await shareRes.json();

    const cfgAfterShare = await env.DB
      .prepare("SELECT payload, content_hash FROM configs WHERE id = ?")
      .bind(id)
      .first();

    const appRes = await adminFetch(`/api/v1/admin/configs/${id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assets: [{ kind: "logo_svg", data_b64: btoa(sanitizedSvgV1) }] }),
    });
    expect(appRes.status).toBe(200);

    // Owner updates v2: changes colors, replaces logo_svg with v2, AND adds a brand-new login_bg.
    const svgV2 = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="4" cy="4" r="3"/></svg>';
    const bytesV2 = new TextEncoder().encode(svgV2);
    const hashV2 = await sha256Hex(bytesV2);
    const bgAssetV2 = await makeAsset("login_bg", PNG_1X1_BASE64);

    const putRes = await SELF.fetch(`${SHARE_URL}/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Rollback Test",
        payload: makePayload({
          colors: { light_bg: "#310099" },
          toolbar: [{ title: "BadLink", url: "https://example.com", enabled: "1" }],
          assets: [
            { kind: "logo_svg", sha256: hashV2, size: bytesV2.byteLength },
            bgAssetV2.manifest,
          ],
        }),
        assets: [
          { kind: "logo_svg", data_b64: btoa(svgV2) },
          bgAssetV2.body,
        ],
      }),
    });
    expect(putRes.status).toBe(200);

    // While v2 is pending, v1's approved generation key in R2 was NEVER overwritten!
    expect(await env.R2.head(`approved/${id}/logo_svg/${sanitizedHashV1}`)).not.toBeNull();
    expect(await env.R2.head(`pending/${id}/logo_svg/${hashV2}`)).not.toBeNull();

    const rejRes = await adminFetch(`/api/v1/admin/configs/${id}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Bad replacement logo and wallpaper." }),
    });
    expect(rejRes.status).toBe(200);

    // Full snapshot rollback: payload, payload.assets, and content_hash match v1!
    const cfg = await env.DB
      .prepare("SELECT assets_status, payload, content_hash, approved_payload, approved_content_hash FROM configs WHERE id = ?")
      .bind(id)
      .first();
    expect(cfg.assets_status).toBe("approved");
    expect(cfg.payload).toBe(cfgAfterShare.payload);
    expect(cfg.content_hash).toBe(cfgAfterShare.content_hash);
    expect(JSON.parse(cfg.payload).colors.light_bg).toBe("#310010");
    expect(JSON.parse(cfg.payload).assets).toEqual([
      { kind: "logo_svg", sha256: rawHashV1, size: rawBytesV1.byteLength },
    ]);

    const row = await env.DB
      .prepare(
        "SELECT status, sha256, source_sha256, size, r2_key, approved_r2_key, pending_r2_key, approved_sha256 FROM assets WHERE config_id = ? AND kind = 'logo_svg'"
      )
      .bind(id)
      .first();
    expect(row).toMatchObject({
      status: "approved",
      sha256: sanitizedHashV1,
      source_sha256: rawHashV1,
      size: sanitizedBytesV1.byteLength,
      r2_key: `approved/${id}/logo_svg/${sanitizedHashV1}`,
      approved_r2_key: `approved/${id}/logo_svg/${sanitizedHashV1}`,
      pending_r2_key: null,
      approved_sha256: null,
    });
    expect(await env.R2.head(`pending/${id}/logo_svg/${hashV2}`)).toBeNull();
    expect(await env.R2.head(`pending/${id}/login_bg/${bgAssetV2.manifest.sha256}`)).toBeNull();

    const liveRes = await SELF.fetch(`https://example.com/assets/${id}/logo_svg`);
    expect(liveRes.status).toBe(200);
    expect(await liveRes.text()).toBe(sanitizedSvgV1);

    // Subsequent author PUT re-sending the original raw SVG bytes recognizes
    // source_sha256 === rawHashV1 and stays 'approved' without re-entering moderation!
    const putColorOnly = await SELF.fetch(`${SHARE_URL}/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Rollback Test",
        payload: makePayload({
          colors: { light_bg: "#310022" },
          assets: [{ kind: "logo_svg", sha256: rawHashV1, size: rawBytesV1.byteLength }],
        }),
        assets: [{ kind: "logo_svg", data_b64: btoa(rawSvgV1) }],
      }),
    });
    expect(putColorOnly.status).toBe(200);
    const cfgV3 = await env.DB
      .prepare("SELECT assets_status FROM configs WHERE id = ?")
      .bind(id)
      .first();
    expect(cfgV3.assets_status).toBe("approved");
  });

  it("backfills approved_payload and legacy R2 key on pre-0012 rows before transitioning to pending", async () => {
    const token = makeToken("b3");
    const pngAsset = await makeAsset("favicon_png", PNG_1X1_BASE64);
    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Legacy Pre0012",
        payload: makePayload({
          colors: { light_bg: "#310030" },
          assets: [pngAsset.manifest],
        }),
        assets: [pngAsset.body],
      }),
    });
    const { id } = await shareRes.json();

    // Simulate a pre-migration-0012 approved row: NULL approved_payload, NULL approved_r2_key,
    // and R2 object living at legacy approved/{id}/favicon_png.
    const pngBytes = Uint8Array.from(atob(PNG_1X1_BASE64), (c) => c.charCodeAt(0));
    await env.R2.put(`approved/${id}/favicon_png`, pngBytes);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE configs SET assets_status = 'approved', approved_payload = NULL, approved_content_hash = NULL WHERE id = ?"
      ).bind(id),
      env.DB.prepare(
        "UPDATE assets SET status = 'approved', r2_key = ?, approved_r2_key = NULL, pending_r2_key = NULL, approved_source_sha256 = NULL WHERE config_id = ? AND kind = 'favicon_png'"
      ).bind(`approved/${id}/favicon_png`, id),
    ]);
    const v1Cfg = await env.DB.prepare("SELECT payload, content_hash FROM configs WHERE id = ?").bind(id).first();

    // Author updates with a new SVG logo + color change; admin rejects it.
    const badSvg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
    const svgAsset = await makeAsset("logo_svg", btoa(badSvg));
    const putRes = await SELF.fetch(`${SHARE_URL}/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Legacy Pre0012",
        payload: makePayload({
          colors: { light_bg: "#310031" },
          assets: [pngAsset.manifest, svgAsset.manifest],
        }),
        assets: [pngAsset.body, svgAsset.body],
      }),
    });
    expect(putRes.status).toBe(200);

    const rejRes = await adminFetch(`/api/v1/admin/configs/${id}/reject`, { method: "POST" });
    expect(rejRes.status).toBe(200);

    const rolledBack = await env.DB.prepare("SELECT payload, content_hash, assets_status FROM configs WHERE id = ?").bind(id).first();
    expect(rolledBack.assets_status).toBe("approved");
    expect(rolledBack.payload).toBe(v1Cfg.payload);
    expect(rolledBack.content_hash).toBe(v1Cfg.content_hash);

    const served = await SELF.fetch(`https://example.com/assets/${id}/favicon_png`);
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(pngBytes);
  });
});

describe("Optimistic concurrency & generation-addressed R2 isolation (#11)", () => {
  it("returns 409 version_conflict when two concurrent updateConfigWithAssets calls race on the same base version and cleans up the loser's R2 key", async () => {
    const token = makeToken("c1");
    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Concurrent Base",
        payload: makePayload({ colors: { light_bg: "#410001" } }),
      }),
    });
    const { id } = await shareRes.json();
    const staleRow = await env.DB.prepare("SELECT * FROM configs WHERE id = ?").bind(id).first();
    expect(staleRow.version).toBe(1);

    const svgA = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
    const svgB = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="2" height="2"/></svg>';
    const bytesA = new TextEncoder().encode(svgA);
    const bytesB = new TextEncoder().encode(svgB);
    const shaA = await sha256Hex(bytesA);
    const shaB = await sha256Hex(bytesB);

    // Winner commits version 1 -> 2.
    const winRes = await updateConfigWithAssets(env, {
      theme: "aurora",
      row: staleRow,
      meta: { name: "Winner", description: "" },
      payload: makePayload({
        colors: { light_bg: "#410002" },
        assets: [{ kind: "logo_svg", sha256: shaA, size: bytesA.byteLength }],
      }),
      sources: [bytesSource("logo_svg", bytesA)],
    });
    expect(winRes.status).toBe(200);

    // Loser races with the stale `version: 1` snapshot: throws 409 version_conflict,
    // preserves Winner's D1 row + R2 object, and cleans up its own unreferenced shaB object!
    await expect(
      updateConfigWithAssets(env, {
        theme: "aurora",
        row: staleRow,
        meta: { name: "Loser", description: "" },
        payload: makePayload({
          colors: { light_bg: "#410003" },
          assets: [{ kind: "logo_svg", sha256: shaB, size: bytesB.byteLength }],
        }),
        sources: [bytesSource("logo_svg", bytesB)],
      })
    ).rejects.toMatchObject({ status: 409, code: "version_conflict" });

    const finalCfg = await env.DB.prepare("SELECT name, version FROM configs WHERE id = ?").bind(id).first();
    expect(finalCfg).toEqual({ name: "Winner", version: 2 });
    expect(await env.R2.head(`pending/${id}/logo_svg/${shaA}`)).not.toBeNull();
    expect(await env.R2.head(`pending/${id}/logo_svg/${shaB}`)).toBeNull();
  });

  it("returns 409 version_conflict on approveConfig/rejectConfig when expected_version is stale or author edited concurrently, leaving newer pending R2 objects intact", async () => {
    const token = makeToken("c2");
    const svgV1 = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="3" height="3"/></svg>';
    const assetV1 = await makeAsset("logo_svg", btoa(svgV1));
    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Concurrent Review",
        payload: makePayload({
          colors: { light_bg: "#410010" },
          assets: [assetV1.manifest],
        }),
        assets: [assetV1.body],
      }),
    });
    const { id } = await shareRes.json();

    // Author edits to v2 while reviewer still holds expected_version: 1.
    const svgV2 = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="9" height="9"/></svg>';
    const assetV2 = await makeAsset("logo_svg", btoa(svgV2));
    const putRes = await SELF.fetch(`${SHARE_URL}/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Concurrent Review v2",
        payload: makePayload({
          colors: { light_bg: "#410011" },
          assets: [assetV2.manifest],
        }),
        assets: [assetV2.body],
      }),
    });
    expect(putRes.status).toBe(200);

    // 1) Explicit expected_version: 1 mismatch on approve & reject -> 409 version_conflict.
    const staleApprove = await adminFetch(`/api/v1/admin/configs/${id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expected_version: 1,
        assets: [{ kind: "logo_svg", data_b64: btoa(svgV1) }],
      }),
    });
    expect(staleApprove.status).toBe(409);
    expect((await staleApprove.json()).error.code).toBe("version_conflict");

    const staleReject = await adminFetch(`/api/v1/admin/configs/${id}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, reason: "Outdated review" }),
    });
    expect(staleReject.status).toBe(409);
    expect((await staleReject.json()).error.code).toBe("version_conflict");

    // 2) Mid-flight race WITHOUT expected_version: simulate author bumping version
    // while approveConfig is reading R2 (before D1 batch commits).
    const svgV3 = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="12" height="12"/></svg>';
    const assetV3 = await makeAsset("logo_svg", btoa(svgV3));
    let injectedRace = false;
    const racingEnv = {
      ...env,
      R2: {
        get: async (key) => {
          const obj = await env.R2.get(key);
          if (!injectedRace) {
            injectedRace = true;
            // Author concurrently commits v3 while admin is reading v2's pending R2 bytes!
            await SELF.fetch(`${SHARE_URL}/${id}`, {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                device_token: token,
                name: "Concurrent Review v3",
                payload: makePayload({
                  colors: { light_bg: "#410012" },
                  assets: [assetV3.manifest],
                }),
                assets: [assetV3.body],
              }),
            });
          }
          return obj;
        },
        put: (k, v, o) => env.R2.put(k, v, o),
        delete: (k) => env.R2.delete(k),
        head: (k) => env.R2.head(k),
      },
    };

    const raceReq = new Request(`https://example.com/api/v1/admin/configs/${id}/approve`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        assets: [{ kind: "logo_svg", data_b64: btoa(svgV2) }],
      }),
    });
    const raceRes = await worker.fetch(raceReq, racingEnv);
    expect(raceRes.status).toBe(409);
    expect((await raceRes.json()).error.code).toBe("version_conflict");

    // Author's v3 stays pending with its newer pending R2 object completely intact!
    const cfgAfterRace = await env.DB.prepare("SELECT version, assets_status FROM configs WHERE id = ?").bind(id).first();
    expect(cfgAfterRace).toEqual({ version: 3, assets_status: "pending" });
    expect(await env.R2.head(`pending/${id}/logo_svg/${assetV3.manifest.sha256}`)).not.toBeNull();
  });
});

describe("Durable r2_cleanup_queue & Cron per-item error isolation (#12)", () => {
  it("records failed R2 deletes in r2_cleanup_queue and drains them on retried /purge or Cron", async () => {
    const token = makeToken("d1");
    const pngAsset = await makeAsset("favicon_png", PNG_1X1_BASE64);
    const shareRes = await SELF.fetch(SHARE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: token,
        name: "Queue Retry",
        payload: makePayload({
          colors: { light_bg: "#510001" },
          assets: [pngAsset.manifest],
        }),
        assets: [pngAsset.body],
      }),
    });
    const { id } = await shareRes.json();
    const pendingKey = `pending/${id}/favicon_png/${pngAsset.manifest.sha256}`;

    await adminFetch(`/api/v1/admin/configs/${id}/takedown`, { method: "POST" });

    // Simulate transient R2 outage during /purge.
    const failingR2Env = {
      ...env,
      R2: {
        get: (k) => env.R2.get(k),
        put: (k, v, o) => env.R2.put(k, v, o),
        head: (k) => env.R2.head(k),
        delete: async () => {
          throw new Error("Simulated R2 delete timeout");
        },
      },
    };
    const purgeReq = new Request(`https://example.com/api/v1/admin/configs/${id}/purge`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const purgeRes1 = await worker.fetch(purgeReq, failingR2Env);
    expect(purgeRes1.status).toBe(200);

    // D1 config is marked purged, R2 object is still there, and r2_cleanup_queue recorded attempts=1!
    const queued = await env.DB
      .prepare("SELECT r2_key, attempts, last_error FROM r2_cleanup_queue WHERE r2_key = ?")
      .bind(pendingKey)
      .first();
    expect(queued).toMatchObject({
      r2_key: pendingKey,
      attempts: 1,
      last_error: expect.stringContaining("Simulated R2 delete timeout"),
    });
    expect(await env.R2.head(pendingKey)).not.toBeNull();

    // Retrying /purge after R2 recovers drains the queued key for this already-purged config!
    const purgeRes2 = await adminFetch(`/api/v1/admin/configs/${id}/purge`, { method: "POST" });
    expect(purgeRes2.status).toBe(200);
    expect(await env.R2.head(pendingKey)).toBeNull();
    expect(
      await env.DB.prepare("SELECT 1 FROM r2_cleanup_queue WHERE r2_key = ?").bind(pendingKey).first()
    ).toBeNull();
  });

  it("isolates per-draft errors and drains r2_cleanup_queue in runScheduledMaintenance", async () => {
    await env.DB.prepare("INSERT INTO devices (id, secret_hash) VALUES ('gciso001', 'h_iso1')").run();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO drafts (id, theme, device_id, name, description, payload, created_at)
         VALUES ('baddraft', 'aurora', 'gciso001', 'Bad', '', '{"assets":[{"kind":"logo_svg"}]}', datetime('now', '-2 days'))`
      ),
      env.DB.prepare(
        `INSERT INTO drafts (id, theme, device_id, name, description, payload, created_at)
         VALUES ('okdraft1', 'aurora', 'gciso001', 'Ok', '', '{"assets":[{"kind":"logo_svg"}]}', datetime('now', '-2 days'))`
      ),
      env.DB.prepare(
        "INSERT INTO ip_counters (ip, bucket, day, count) VALUES ('192.0.2.55', 'report', '2020-01-01', 3)"
      ),
      env.DB.prepare(
        "INSERT INTO r2_cleanup_queue (r2_key, attempts, last_error) VALUES ('pending/orphan1/logo_svg/deadbeef', 1, 'prior error')"
      ),
    ]);
    await env.R2.put("draft/baddraft/logo_svg", "bytes-bad");
    await env.R2.put("draft/okdraft1/logo_svg", "bytes-ok");
    await env.R2.put("pending/orphan1/logo_svg/deadbeef", "orphan-bytes");

    // Simulate R2.list throwing for baddraft AND R2.delete throwing ONLY for baddraft's key.
    const flakyEnv = {
      ...env,
      R2: {
        get: (k) => env.R2.get(k),
        put: (k, v, o) => env.R2.put(k, v, o),
        head: (k) => env.R2.head(k),
        list: async (opts) => {
          if (opts?.prefix?.includes("baddraft")) {
            throw new Error("Simulated R2.list failure");
          }
          return env.R2.list(opts);
        },
        delete: async (key) => {
          if (key.includes("baddraft")) {
            throw new Error("Simulated R2.delete failure");
          }
          return env.R2.delete(key);
        },
      },
    };

    const stats1 = await runScheduledMaintenance(flakyEnv);
    expect(stats1.draftsCleaned).toBe(2);
    expect(stats1.countersCleaned).toBe(1);
    expect(stats1.queueDeleted).toBe(1);

    // okdraft1 and orphan1 were cleaned up despite baddraft failing R2 list & delete!
    expect(await env.R2.head("draft/okdraft1/logo_svg")).toBeNull();
    expect(await env.R2.head("pending/orphan1/logo_svg/deadbeef")).toBeNull();

    // baddraft's R2 key survived in r2_cleanup_queue with attempts=1, ready for the next Cron run.
    const remainingQueue = await env.DB
      .prepare("SELECT attempts, last_error FROM r2_cleanup_queue WHERE r2_key = 'draft/baddraft/logo_svg'")
      .first();
    expect(remainingQueue).toMatchObject({
      attempts: 1,
      last_error: expect.stringContaining("Simulated R2.delete failure"),
    });

    // Next healthy Cron run drains baddraft's queued R2 object cleanly.
    const stats2 = await runScheduledMaintenance(env);
    expect(stats2.queueDeleted).toBe(1);
    expect(await env.R2.head("draft/baddraft/logo_svg")).toBeNull();
  });
});

describe("Admin security headers, same-origin CORS isolation, brute-force lockout, and scheduled GC", () => {
  it("strips wildcard CORS from /admin and /api/v1/admin/* and serves strict CSP matching the inline bootstrap hash", async () => {
    const pageRes = await SELF.fetch("https://example.com/admin", {
      headers: { Origin: "https://evil.example" },
      redirect: "manual",
    });
    expect(pageRes.status).toBe(200);
    expect(pageRes.headers.get("access-control-allow-origin")).toBeNull();
    expect(pageRes.headers.get("x-frame-options")).toBe("DENY");
    expect(pageRes.headers.get("x-content-type-options")).toBe("nosniff");

    const csp = pageRes.headers.get("content-security-policy") ?? "";
    const html = await pageRes.text();
    const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    expect(inlineMatch).not.toBeNull();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inlineMatch[1]));
    const b64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
    expect(csp).toContain(`'sha256-${b64}'`);

    const optRes = await SELF.fetch("https://example.com/api/v1/admin/pending", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    });
    expect(optRes.headers.get("access-control-allow-origin")).toBeNull();

    const apiRes = await adminFetch("/api/v1/admin/pending", {
      headers: { Origin: "https://evil.example" },
    });
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get("access-control-allow-origin")).toBeNull();
    expect(apiRes.headers.get("cache-control")).toBe("no-store");
  });

  it("locks out an IP after 20 failed admin Bearer attempts within 15 minutes", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < 20; i++) {
      const r = await SELF.fetch("https://example.com/api/v1/admin/pending", {
        headers: { Authorization: "Bearer wrong-token", "CF-Connecting-IP": ip },
      });
      expect(r.status).toBe(401);
    }
    const locked = await SELF.fetch("https://example.com/api/v1/admin/pending", {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "CF-Connecting-IP": ip },
    });
    expect(locked.status).toBe(429);
  });

  it("garbage-collects expired drafts (+ R2 draft/ objects) and stale ip_counters", async () => {
    await env.DB.prepare("INSERT INTO devices (id, secret_hash) VALUES ('gcdev001', 'h1')").run();
    await env.DB.prepare(
      `INSERT INTO drafts (id, theme, device_id, name, description, payload, created_at)
       VALUES ('olddraft', 'aurora', 'gcdev001', 'Old', '', '{"assets":[{"kind":"logo_svg"}]}', datetime('now', '-2 days'))`
    ).run();
    await env.R2.put("draft/olddraft/logo_svg", "stale-bytes");
    await env.DB.prepare(
      "INSERT INTO ip_counters (ip, bucket, day, count) VALUES ('192.0.2.9', 'report', '2020-01-01', 5)"
    ).run();

    const stats = await runScheduledMaintenance(env);
    expect(stats.draftsCleaned).toBe(1);
    expect(stats.draftObjectsDeleted).toBeGreaterThanOrEqual(1);
    expect(stats.countersCleaned).toBe(1);
    expect(await env.DB.prepare("SELECT id FROM drafts WHERE id = 'olddraft'").first()).toBeNull();
    expect(await env.R2.head("draft/olddraft/logo_svg")).toBeNull();
  });
});
