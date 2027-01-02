import { env, SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { makeToken, makePayload, makeAsset, PNG_1X1_BASE64 } from "../helpers.js";

function bytesOf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function newDraft(assetKind = "favicon_png") {
  const asset = await makeAsset(assetKind);
  const res = await SELF.fetch("https://hub.test/api/v1/themes/aurora/configs/draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      device_token: makeToken(),
      name: "Draft " + Math.random(),
      description: "",
      payload: makePayload({
        assets: [asset.manifest],
        colors: {
          light_bg: "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0"),
        },
      }),
    }),
  });
  return { draft: await res.json(), asset };
}

async function newDraftWithBytes(assetKind, base64) {
  const asset = await makeAsset(assetKind, base64);
  const res = await SELF.fetch("https://hub.test/api/v1/themes/aurora/configs/draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      device_token: makeToken(),
      name: "Draft " + Math.random(),
      description: "",
      payload: makePayload({
        assets: [asset.manifest],
        colors: {
          light_bg: "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0"),
        },
      }),
    }),
  });
  const draft = await res.json();
  return { draft, asset, entry: draft.assets[0] };
}

const put = (url, ticket, body) =>
  SELF.fetch("https://hub.test" + url, {
    method: "PUT",
    headers: { Authorization: "Bearer " + ticket, "content-type": "application/octet-stream" },
    body,
  });

// A PNG whose IHDR claims a size the store will not take. Only the header
// matters -- the gate never decodes -- so these carry no image data at all,
// which is also the point: materialising 9000x4000 pixels to prove a header
// check works would be silly.
const PNG_9000X4000 = "iVBORw0KGgoAAAANSUhEUgAAIygAAA+gCAAAAACyQOg7AAAAAElFTkSuQmCC";
const PNG_5000X5000 = "iVBORw0KGgoAAAANSUhEUgAAE4gAABOICAAAAAB489gXAAAAAElFTkSuQmCC";
const PNG_7680X4320 = "iVBORw0KGgoAAAANSUhEUgAAHgAAABDgCAAAAACT+ktPAAAAAElFTkSuQmCC";

describe("PUT /drafts/:id/assets/:kind", () => {
  it("stores bytes that match the ticket", async () => {
    const { draft } = await newDraft();
    const entry = draft.assets[0];
    const res = await put(entry.url, entry.ticket, bytesOf(PNG_1X1_BASE64));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: "favicon_png", received: entry.size });

    // head() 而不是 get()：这里只关心元数据，而一个没被排空的 R2 body 流会
    // 让 miniflare 的 isolated storage 在 teardown 时撞上一个还开着的 sqlite
    // 连接（"Expected .sqlite, got …-shm"）。
    const stored = await env.R2.head(`draft/${draft.draft_id}/favicon_png`);
    expect(stored).not.toBeNull();
    expect(stored.size).toBe(entry.size);
    expect(stored.customMetadata.sha256).toBe(entry.sha256);
  });

  it("rejects bytes whose hash does not match the ticket", async () => {
    const { draft } = await newDraft();
    const entry = draft.assets[0];
    const wrong = bytesOf(PNG_1X1_BASE64);
    wrong[wrong.length - 1] ^= 0xff;
    const res = await put(entry.url, entry.ticket, wrong);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("asset_mismatch");
  });

  it("rejects a ticket issued for another kind", async () => {
    const { draft } = await newDraft();
    const entry = draft.assets[0];
    const res = await put(
      `/api/v1/drafts/${draft.draft_id}/assets/logo_svg`,
      entry.ticket,
      bytesOf(PNG_1X1_BASE64)
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("bad_ticket");
  });

  it("rejects a missing Authorization header", async () => {
    const { draft } = await newDraft();
    const res = await SELF.fetch("https://hub.test" + draft.assets[0].url, {
      method: "PUT",
      body: bytesOf(PNG_1X1_BASE64),
    });
    expect(res.status).toBe(403);
  });

  it("rejects bytes that fail the magic-byte check", async () => {
    // 这份草稿的 manifest 声明 logo_svg，但 makeAsset 给的仍是 PNG 字节 ——
    // 所以 hash/size 会对上、magic 检查会挂，正好验证两者的先后顺序。
    const { draft } = await newDraft("logo_svg");
    const entry = draft.assets[0];
    const res = await put(entry.url, entry.ticket, bytesOf(PNG_1X1_BASE64));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("bad_asset");
  });
  // Nothing downstream re-encodes these bytes any more, so this is the only
  // place a decompression bomb is stopped -- and it is stopped while the
  // sharer is still standing in front of the picker.
  it("413 asset_too_large for a background over the 8192x8192 limit", async () => {
    const { draft } = await newDraft("login_bg");
    const entry = draft.assets[0];
    const res = await put(entry.url, entry.ticket, bytesOf(PNG_1X1_BASE64));
    expect(res.status).toBe(200);

    const big = await newDraftWithBytes("login_bg", PNG_9000X4000);
    const bigRes = await put(big.entry.url, big.entry.ticket, bytesOf(PNG_9000X4000));
    expect(bigRes.status).toBe(413);
    const body = await bigRes.json();
    expect(body.error.code).toBe("asset_too_large");
    // The message has to name the numbers, or it is not actionable.
    expect(body.error.message).toMatch(/9000x4000.*8192x8192/);
  });

  it("holds an icon to the tighter 4096x4096 limit a background is spared", async () => {
    const icon = await newDraftWithBytes("favicon_png", PNG_5000X5000);
    const iconRes = await put(icon.entry.url, icon.entry.ticket, bytesOf(PNG_5000X5000));
    expect(iconRes.status).toBe(413);
    expect((await iconRes.json()).error.message).toMatch(/5000x5000.*4096x4096/);

    // The very same pixels are fine in a slot meant for a wallpaper.
    const bg = await newDraftWithBytes("main_bg", PNG_5000X5000);
    const bgRes = await put(bg.entry.url, bg.entry.ticket, bytesOf(PNG_5000X5000));
    expect(bgRes.status).toBe(200);
  });

  it("takes a real 8K wallpaper, which is the whole reason backgrounds get 8192", async () => {
    const bg = await newDraftWithBytes("main_bg", PNG_7680X4320);
    const res = await put(bg.entry.url, bg.entry.ticket, bytesOf(PNG_7680X4320));
    expect(res.status).toBe(200);
  });

  it("400 bad_asset for bytes that pass the magic sniff but have no readable header", async () => {
    // PNG signature, then nothing: the sniff is happy, the header is not
    // there, and a file that will not say how big it is does not get stored.
    const headerless = "iVBORw0KGgo=";
    const draft = await newDraftWithBytes("favicon_png", headerless);
    const res = await put(draft.entry.url, draft.entry.ticket, bytesOf(headerless));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("bad_asset");
  });

  it("cancels a streaming body without Content-Length and returns 413 payload_too_large when bytes exceed the ticket cap (#13)", async () => {
    const { draft } = await newDraft();
    const entry = draft.assets[0]; // 68-byte ticket cap

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(64));
        controller.enqueue(new Uint8Array(64)); // 128 > 68 -> immediate cancel + 413!
        controller.close();
      },
    });

    const res = await SELF.fetch("https://hub.test" + entry.url, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + entry.ticket,
        "content-type": "application/octet-stream",
      },
      body: stream,
      duplex: "half",
    });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("payload_too_large");
  });

  it("short-circuits idempotently without rewriting R2 when an already-uploaded slot is replayed (#13)", async () => {
    const { draft } = await newDraft();
    const entry = draft.assets[0];
    const pngBytes = bytesOf(PNG_1X1_BASE64);

    const first = await put(entry.url, entry.ticket, pngBytes);
    expect(first.status).toBe(200);

    // Delete the R2 object behind the Worker's back: if replay short-circuits
    // from draft.uploaded without touching R2, R2 stays empty after the replay!
    await env.R2.delete(`draft/${draft.draft_id}/favicon_png`);

    const replay = await put(entry.url, entry.ticket, pngBytes);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ kind: "favicon_png", received: entry.size });
    expect(await env.R2.head(`draft/${draft.draft_id}/favicon_png`)).toBeNull();
  });

  it("enforces MAX_DRAFT_TOTAL_BYTES (24 MiB) across a draft's assets and uploaded slots, plus draft_upload IP rate limit (#13)", async () => {
    // 1) createDraft rejects 4 x 7 MiB = 28 MiB > 24 MiB
    const sevenMiB = 7 * 1024 * 1024;
    const res = await SELF.fetch("https://hub.test/api/v1/themes/aurora/configs/draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        device_token: makeToken(),
        name: "Over24MiB",
        description: "",
        payload: makePayload({
          colors: { light_bg: "#123450" },
          assets: [
            { kind: "login_bg", sha256: "a".repeat(64), size: sevenMiB },
            { kind: "main_bg", sha256: "b".repeat(64), size: sevenMiB },
            { kind: "font_sans", sha256: "c".repeat(64), size: sevenMiB },
            { kind: "font_mono", sha256: "d".repeat(64), size: sevenMiB },
          ],
        }),
      }),
    });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("payload_too_large");

    // 2) putDraftAsset also enforces MAX_DRAFT_TOTAL_BYTES across draft.uploaded slots directly
    const { draft } = await newDraft();
    const entry = draft.assets[0];
    await env.DB
      .prepare("UPDATE drafts SET uploaded = ? WHERE id = ?")
      .bind(JSON.stringify({ login_bg: { sha256: "a".repeat(64), size: 24 * 1024 * 1024 } }), draft.draft_id)
      .run();
    const slotBudgetRes = await put(entry.url, entry.ticket, bytesOf(PNG_1X1_BASE64));
    expect(slotBudgetRes.status).toBe(413);
    expect((await slotBudgetRes.json()).error.code).toBe("payload_too_large");

    // 3) putDraftAsset enforces draft_upload IP rate limit (300/day)
    const ip = "198.51.100.201";
    const today = new Date().toISOString().slice(0, 10);
    await env.DB
      .prepare("INSERT INTO ip_counters (ip, bucket, day, count) VALUES (?, 'draft_upload', ?, 300)")
      .bind(ip, today)
      .run();
    const rateRes = await SELF.fetch("https://hub.test" + entry.url, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + entry.ticket,
        "content-type": "application/octet-stream",
        "CF-Connecting-IP": ip,
      },
      body: bytesOf(PNG_1X1_BASE64),
    });
    expect(rateRes.status).toBe(429);
    expect((await rateRes.json()).error.code).toBe("rate_limited");
  });
});
