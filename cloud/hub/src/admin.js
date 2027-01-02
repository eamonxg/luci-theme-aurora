// Handlers for /api/v1/admin/* (API contract #9-#15) — every endpoint here
// sits behind requireAdmin (Bearer vs env.ADMIN_TOKEN, see auth.js). This is
// the only place raw, unsanitized asset bytes are ever exposed (#10) or
// where the approve/reject/takedown/ban moderation actions happen.

import { HttpError, requireAdmin } from "./auth.js";
import { logAction } from "./admin-audit.js";
import { canonicalJson, contentHash, sha256Hex } from "./ids.js";
import {
  jsonResponse,
  errorResponse,
  readJsonBounded,
  readOptionalJsonObject,
  readOptionalReason,
} from "./http.js";
import {
  MAGIC_CHECKS,
  r2Key,
  pendingR2Key,
  approvedR2Key,
  contentTypeFor,
  isFormatTrackedKind,
  sniffFormat,
  approveRewritesBytes,
} from "./assets.js";
import { ASSET_SIZE_LIMITS } from "./validate.js";
import { softTakedown } from "./lifecycle.js";
import {
  enqueueR2CleanupGatedStatement,
  enqueueR2CleanupKeys,
  drainR2Cleanup,
} from "./r2-cleanup.js";
import { sanitizeSvg } from "./sanitize-svg.js";

// Approve bodies carry base64 sanitized assets, which since the passthrough
// rule (assets.js, approveRewritesBytes) means SVG only: everything else is
// copied pending/ -> approved/ inside the Worker and never touches this body.
// A config's SVGs cannot come close to the cap, so this is no longer the
// ceiling on FONT_ASSET_LIMIT it once was -- it is just a bound on a body
// that should now always be small.
export const ADMIN_APPROVE_BODY_BYTES = 25 * 1024 * 1024;

async function parseJsonBody(request, maxBytes) {
  const body = await readJsonBounded(request, maxBytes);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "bad_json", "Request body must be a JSON object.");
  }
  return body;
}

function base64ToBytes(b64) {
  let binary;
  try {
    binary = atob(b64);
  } catch {
    throw new HttpError(400, "bad_asset", "Asset data is not valid base64.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// #9 GET /api/v1/admin/pending
// ---------------------------------------------------------------------------

async function listPending(request, env) {
  requireAdmin(request, env);

  // A single join covers every qualifying config in one round trip. Every
  // config whose assets_status is 'pending' has at least one assets row (the
  // share/update flow only ever sets assets_status to 'pending' when at
  // least one asset was queued), so the join never silently drops a config.
  //
  // This lists EVERY asset kind on the config (not just the pending ones) —
  // a config can be in a mixed approved+pending state (an owner PUT can keep
  // an already-approved kind untouched while adding/changing another), and
  // the admin console needs the full picture to render "already approved"
  // tiles alongside the ones still awaiting sanitization. Each item's
  // per-asset `status` tells the console (and approveConfig below) which
  // kinds are actually pending.
  const { results } = await env.DB.prepare(
    `SELECT c.id AS config_id, c.name, c.created_at, d.nickname AS author,
            a.kind AS asset_kind, a.sha256 AS asset_sha256, a.size AS asset_size,
            a.status AS asset_status
       FROM configs c
       JOIN assets a ON a.config_id = c.id
       JOIN devices d ON d.id = c.device_id
      WHERE c.assets_status = 'pending' AND c.status = 'active'
      ORDER BY c.created_at ASC, c.id ASC, a.kind ASC`
  ).all();

  const byConfig = new Map();
  for (const row of results) {
    let entry = byConfig.get(row.config_id);
    if (!entry) {
      entry = {
        config_id: row.config_id,
        name: row.name,
        author: row.author ?? "",
        created_at: row.created_at,
        assets: [],
      };
      byConfig.set(row.config_id, entry);
    }
    entry.assets.push({
      kind: row.asset_kind,
      sha256: row.asset_sha256,
      size: row.asset_size,
      status: row.asset_status,
    });
  }

  return jsonResponse({ items: [...byConfig.values()] });
}

// ---------------------------------------------------------------------------
// #10 GET /api/v1/admin/assets/:id/:kind — raw pending bytes for review
// ---------------------------------------------------------------------------

async function getPendingAsset(request, env, id, kind) {
  requireAdmin(request, env);

  const row = await env.DB
    .prepare(
      "SELECT status, pending_r2_key, approved_r2_key FROM assets WHERE config_id = ? AND kind = ?"
    )
    .bind(id, kind)
    .first();
  if (!row) {
    throw new HttpError(404, "not_found", "Asset not found.");
  }

  // In a mixed approved+pending config (an owner PUT can leave one kind
  // 'approved' while another is freshly 'pending'), an already-approved kind
  // has no pending/ object left — it was deleted the moment it was first
  // approved. Fall back to the approved/ bytes so the console can still
  // preview it; only a kind with no assets row at all is a genuine 404.
  const key =
    row.status === "approved"
      ? approvedR2Key(row, id, kind)
      : pendingR2Key(row, id, kind);
  const object = await env.R2.get(key);
  if (!object) {
    throw new HttpError(404, "not_found", "Asset not found.");
  }

  // The pending object carries the same customMetadata.format the share/
  // update flow wrote for every format-tracked kind, so Content-Type reflects
  // the actual sniffed format rather than assuming the kind's default. The
  // console branches on this header to pick a sanitizer, so a toolbar icon
  // mislabelled here would be an SVG that never went through sanitizeSvg.
  const headers = {
    "content-type": contentTypeFor(kind, object.customMetadata?.format),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };

  return new Response(object.body, { headers });
}

async function cleanupUnreferencedApprovedKeys(env, configId, candidateKeys) {
  const unique = [...new Set((candidateKeys ?? []).filter(Boolean))];
  if (unique.length === 0) return;

  const unreferenced = [];
  for (const key of unique) {
    const ref = await env.DB
      .prepare(
        `SELECT 1 FROM assets
          WHERE config_id = ?
            AND (approved_r2_key = ? OR pending_r2_key = ? OR r2_key = ?)`
      )
      .bind(configId, key, key, key)
      .first();
    if (!ref) unreferenced.push(key);
  }
  if (unreferenced.length === 0) return;

  await enqueueR2CleanupKeys(env.DB, unreferenced);
  await drainR2Cleanup(env, unreferenced);
}

// ---------------------------------------------------------------------------
// #11 POST /api/v1/admin/configs/:id/approve
// ---------------------------------------------------------------------------

async function approveConfig(request, env, id) {
  const actor = requireAdmin(request, env);

  const config = await env.DB
    .prepare(
      `SELECT id, version, payload, content_hash
         FROM configs
        WHERE id = ? AND status = 'active' AND assets_status = 'pending'`
    )
    .bind(id)
    .first();
  if (!config) {
    throw new HttpError(409, "not_pending", "Config is not awaiting asset approval.");
  }

  // Approve operates on PENDING kinds only — a config can be in a mixed
  // approved+pending state (owner PUT kept one kind's sha256 unchanged,
  // which stays 'approved', while adding/changing another, which is fresh
  // 'pending').
  const { results: pendingAssetRows } = await env.DB
    .prepare(
      `SELECT kind, sha256, source_sha256, pending_r2_key, approved_r2_key, approved_sha256
         FROM assets
        WHERE config_id = ? AND status = 'pending'`
    )
    .bind(id)
    .all();
  const pendingByKind = new Map(pendingAssetRows.map((r) => [r.kind, r]));
  const expectedKinds = new Set(pendingAssetRows.map((r) => r.kind));

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > ADMIN_APPROVE_BODY_BYTES) {
    throw new HttpError(413, "too_large", "Request body exceeds the maximum size.");
  }

  const body = await parseJsonBody(request, ADMIN_APPROVE_BODY_BYTES);

  if (body.expected_version !== undefined && body.expected_version !== null) {
    if (!Number.isInteger(body.expected_version)) {
      throw new HttpError(400, "bad_request", "expected_version must be an integer.");
    }
    if (body.expected_version !== config.version) {
      throw new HttpError(409, "version_conflict", "Config was modified since review started.");
    }
  }
  const readVersion = config.version;

  if (!Array.isArray(body.assets)) {
    throw new HttpError(400, "missing_asset", "assets must cover exactly the config's asset kinds.");
  }

  const byKind = new Map();
  for (const entry of body.assets) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof entry.kind !== "string"
    ) {
      throw new HttpError(400, "missing_asset", "Malformed asset entry.");
    }
    if (byKind.has(entry.kind)) {
      throw new HttpError(400, "missing_asset", "Duplicate asset kind in request body.");
    }

    const passthrough = entry.passthrough === true;
    const carriesBytes = typeof entry.data_b64 === "string";
    if (passthrough === carriesBytes || (entry.passthrough !== undefined && !passthrough)) {
      throw new HttpError(
        400,
        "missing_asset",
        `Asset ${entry.kind} must carry either sanitized data_b64 or { passthrough: true }.`
      );
    }

    byKind.set(entry.kind, passthrough ? null : entry.data_b64);
  }

  const sameSize = byKind.size === expectedKinds.size;
  const coversAll = sameSize && [...expectedKinds].every((kind) => byKind.has(kind));
  if (!coversAll) {
    throw new HttpError(400, "missing_asset", "Body must cover exactly the config's pending asset kinds.");
  }

  const resolved = [];
  const retiredKeys = new Set();

  for (const kind of expectedKinds) {
    const pendingRow = pendingByKind.get(kind);
    const currentPendingKey = pendingR2Key(pendingRow, id, kind);
    const object = await env.R2.get(currentPendingKey);
    if (!object) {
      throw new HttpError(
        409,
        "assets_incomplete",
        `Asset ${kind} has no pending bytes to approve.`
      );
    }
    const pendingBytes = new Uint8Array(await object.arrayBuffer());

    const declaredPassthrough = byKind.get(kind) === null;
    const shouldRewrite = approveRewritesBytes(pendingBytes);
    if (shouldRewrite === declaredPassthrough) {
      throw new HttpError(
        400,
        "missing_asset",
        shouldRewrite
          ? `Asset ${kind} is SVG and must carry sanitized data_b64.`
          : `Asset ${kind} is stored as uploaded; send { passthrough: true } and no data_b64.`
      );
    }

    let bytes = shouldRewrite ? base64ToBytes(byKind.get(kind)) : pendingBytes;

    const limit = ASSET_SIZE_LIMITS[kind];
    if (bytes.byteLength > limit) {
      throw new HttpError(400, "bad_asset", `Asset ${kind} exceeds the size limit.`);
    }

    const check = MAGIC_CHECKS[kind];
    if (!check || !check(bytes)) {
      throw new HttpError(400, "bad_asset", `Asset ${kind} failed the magic-byte check.`);
    }

    // Enforce server-side SVG sanitization on every SVG asset before writing
    // approved/ bytes to R2: routers download Hub SVGs into uhttpd's same-origin
    // web root (/www/luci-static/aurora/images/) where no CSP header is served.
    if (shouldRewrite) {
      let rawSvg;
      try {
        rawSvg = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new HttpError(400, "bad_asset", `Asset ${kind} is not valid UTF-8 SVG.`);
      }
      let sanitizedSvg;
      try {
        sanitizedSvg = sanitizeSvg(rawSvg);
      } catch (err) {
        throw new HttpError(
          400,
          "bad_asset",
          `Asset ${kind} failed SVG sanitization: ${err.message}`,
        );
      }
      bytes = new TextEncoder().encode(sanitizedSvg);
      if (bytes.byteLength > limit || !check(bytes)) {
        throw new HttpError(400, "bad_asset", `Asset ${kind} failed post-sanitization checks.`);
      }
    }

    const sha256 = await sha256Hex(bytes);
    const format = sniffFormat(kind, bytes);
    const newApprovedKey = r2Key("approved", id, kind, sha256);

    if (currentPendingKey !== newApprovedKey) {
      retiredKeys.add(currentPendingKey);
    }
    const oldApprovedKey =
      pendingRow.approved_r2_key ||
      (pendingRow.approved_sha256 ? r2Key("approved", id, kind) : null);
    if (oldApprovedKey && oldApprovedKey !== newApprovedKey) {
      retiredKeys.add(oldApprovedKey);
    }

    resolved.push({
      kind,
      bytes,
      size: bytes.byteLength,
      sha256,
      format,
      approvedKey: newApprovedKey,
    });
  }

  // Write content-addressed approved/{id}/{kind}/{sha256} objects before D1
  // commits so no approved row ever points at unwritten bytes, while never
  // clobbering any prior live approved object before the batch succeeds.
  for (const asset of resolved) {
    const options = {};
    if (isFormatTrackedKind(asset.kind)) {
      options.customMetadata = { format: asset.format };
    }
    await env.R2.put(asset.approvedKey, asset.bytes, options);
  }

  const statements = resolved.map((asset) =>
    env.DB.prepare(
      `UPDATE assets
          SET sha256 = ?,
              size = ?,
              status = 'approved',
              r2_key = ?,
              approved_r2_key = ?,
              pending_r2_key = NULL,
              approved_source_sha256 = COALESCE(source_sha256, ?),
              approved_sha256 = NULL,
              approved_size = NULL
        WHERE config_id = ? AND kind = ? AND status = 'pending'
          AND EXISTS (
            SELECT 1 FROM configs
             WHERE id = ? AND version = ? AND status = 'active' AND assets_status = 'pending'
          )`
    ).bind(
      asset.sha256,
      asset.size,
      asset.approvedKey,
      asset.approvedKey,
      asset.sha256,
      id,
      asset.kind,
      id,
      readVersion,
    )
  );

  for (const key of retiredKeys) {
    statements.push(
      enqueueR2CleanupGatedStatement(env.DB, key, {
        id,
        version: readVersion,
        requirePending: true,
      })
    );
  }

  // Final statement: guard the whole batch on configs.version = readVersion AND
  // configs.assets_status = 'pending' and snapshot approved_payload/content_hash.
  statements.push(
    env.DB.prepare(
      `UPDATE configs
          SET assets_status = 'approved',
              assets_reject_reason = NULL,
              approved_payload = payload,
              approved_content_hash = content_hash,
              updated_at = datetime('now')
        WHERE id = ? AND version = ? AND status = 'active' AND assets_status = 'pending'`
    ).bind(id, readVersion)
  );

  const batchResults = await env.DB.batch(statements);
  const finalChanges = batchResults[batchResults.length - 1]?.meta?.changes ?? 0;
  if (finalChanges !== 1) {
    await cleanupUnreferencedApprovedKeys(
      env,
      id,
      resolved.map((a) => a.approvedKey),
    );
    throw new HttpError(409, "version_conflict", "Config was modified concurrently during review.");
  }

  if (retiredKeys.size > 0) {
    await drainR2Cleanup(env, [...retiredKeys]);
  }

  await logAction(env, actor, "approve", "config", id);

  return jsonResponse({ id, approved: true });
}

// ---------------------------------------------------------------------------
// #12 POST /api/v1/admin/configs/:id/reject
// ---------------------------------------------------------------------------

// A rejection the author cannot act on is just a disappearance. The reason
// travels with the row so it can be shown next to their own share, in the
// admin's own words -- English, single language, no code-and-catalogue
// indirection: one person writes these, and the useful half (which image,
// what is wrong with it) could never have been a fixed enum anyway.
const REJECT_REASON_MAX = 500;

function cleanRejectReason(reason) {
  // Control characters out: this string is rendered on someone's router.
  // Both renderers set textContent rather than markup, so nothing here is an
  // escaping concern -- this is about a stray newline or NUL from a paste.
  // eslint-disable-next-line no-control-regex
  return reason.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, REJECT_REASON_MAX);
}

async function rejectConfig(request, env, id) {
  const actor = requireAdmin(request, env);
  const body = await readOptionalJsonObject(request);
  const reason = typeof body.reason === "string" ? cleanRejectReason(body.reason) : "";

  const config = await env.DB
    .prepare(
      `SELECT id, theme, version, payload, content_hash, approved_payload, approved_content_hash
         FROM configs
        WHERE id = ? AND status = 'active' AND assets_status = 'pending'`
    )
    .bind(id)
    .first();
  if (!config) {
    throw new HttpError(409, "not_pending", "Config is not awaiting asset approval.");
  }

  if (body.expected_version !== undefined && body.expected_version !== null) {
    if (!Number.isInteger(body.expected_version)) {
      throw new HttpError(400, "bad_request", "expected_version must be an integer.");
    }
    if (body.expected_version !== config.version) {
      throw new HttpError(409, "version_conflict", "Config was modified since review started.");
    }
  }
  const readVersion = config.version;

  // Read all assets for this config at `readVersion` so we can deterministically
  // compute surviving approved kinds, restored snapshot fields, and retired R2
  // keys inside a single atomic D1 batch.
  const { results: allAssetRows } = await env.DB
    .prepare(
      `SELECT kind, status, sha256, source_sha256, size, r2_key,
              pending_r2_key, approved_r2_key,
              approved_sha256, approved_size, approved_source_sha256
         FROM assets
        WHERE config_id = ?`
    )
    .bind(id)
    .all();

  const pendingRows = allAssetRows.filter((r) => r.status === "pending");
  const alreadyApprovedRows = allAssetRows.filter((r) => r.status === "approved");
  const restorablePendingRows = pendingRows.filter(
    (r) => r.approved_sha256 && Number.isInteger(r.approved_size)
  );
  const deletablePendingRows = pendingRows.filter(
    (r) => !(r.approved_sha256 && Number.isInteger(r.approved_size))
  );

  const survivingApprovedKinds = new Set([
    ...alreadyApprovedRows.map((r) => r.kind),
    ...restorablePendingRows.map((r) => r.kind),
  ]);
  const survivingApprovedCount = survivingApprovedKinds.size;
  const hasPriorApproved = survivingApprovedCount > 0 || config.approved_payload !== null;
  const newStatus = survivingApprovedCount > 0 ? "approved" : "rejected";
  const storedReason = newStatus === "rejected" && reason ? reason : null;

  let restoredPayload = config.payload;
  let restoredContentHash = config.content_hash;
  if (hasPriorApproved && config.approved_payload) {
    let candidatePayload = config.approved_payload;
    let candidateHash = config.approved_content_hash ?? (await sha256Hex(config.approved_payload));
    try {
      const parsed = JSON.parse(config.approved_payload);
      if (
        Array.isArray(parsed.assets) &&
        parsed.assets.some((a) => !survivingApprovedKinds.has(a.kind))
      ) {
        parsed.assets = parsed.assets.filter((a) => survivingApprovedKinds.has(a.kind));
        candidatePayload = canonicalJson(parsed);
        candidateHash = await contentHash(parsed);
      }
    } catch {}

    let canRestoreHash = true;
    if (candidateHash !== config.content_hash) {
      const clash = await env.DB
        .prepare(
          "SELECT id FROM configs WHERE theme = ? AND content_hash = ? AND status = 'active' AND id != ?"
        )
        .bind(config.theme, candidateHash, id)
        .first();
      if (clash) canRestoreHash = false;
    }
    if (canRestoreHash) {
      restoredPayload = candidatePayload;
      restoredContentHash = candidateHash;
    }
  }

  const retiredKeys = new Set();
  const statements = [];

  for (const row of restorablePendingRows) {
    const fallbackApprovedKey = r2Key("approved", id, row.kind);
    const restoredApprovedKey = row.approved_r2_key || fallbackApprovedKey;
    const currentPendingKey = pendingR2Key(row, id, row.kind);
    if (currentPendingKey && currentPendingKey !== restoredApprovedKey) {
      retiredKeys.add(currentPendingKey);
    }

    statements.push(
      env.DB.prepare(
        `UPDATE assets
            SET status = 'approved',
                r2_key = COALESCE(approved_r2_key, ?),
                sha256 = approved_sha256,
                size = approved_size,
                source_sha256 = COALESCE(approved_source_sha256, approved_sha256),
                pending_r2_key = NULL,
                approved_sha256 = NULL,
                approved_size = NULL
          WHERE config_id = ? AND kind = ? AND status = 'pending'
            AND EXISTS (
              SELECT 1 FROM configs
               WHERE id = ? AND version = ? AND status = 'active' AND assets_status = 'pending'
            )`
      ).bind(fallbackApprovedKey, id, row.kind, id, readVersion)
    );
  }

  for (const row of deletablePendingRows) {
    const currentPendingKey = pendingR2Key(row, id, row.kind);
    if (currentPendingKey) retiredKeys.add(currentPendingKey);

    statements.push(
      env.DB.prepare(
        `DELETE FROM assets
          WHERE config_id = ? AND kind = ? AND status = 'pending'
            AND EXISTS (
              SELECT 1 FROM configs
               WHERE id = ? AND version = ? AND status = 'active' AND assets_status = 'pending'
            )`
      ).bind(id, row.kind, id, readVersion)
    );
  }

  for (const key of retiredKeys) {
    statements.push(
      enqueueR2CleanupGatedStatement(env.DB, key, {
        id,
        version: readVersion,
        requirePending: true,
      })
    );
  }

  const nextApprovedPayload = hasPriorApproved ? restoredPayload : null;
  const nextApprovedContentHash = hasPriorApproved ? restoredContentHash : null;

  statements.push(
    env.DB.prepare(
      `UPDATE configs
          SET assets_status = ?,
              assets_reject_reason = ?,
              payload = ?,
              content_hash = ?,
              approved_payload = ?,
              approved_content_hash = ?,
              updated_at = datetime('now')
        WHERE id = ? AND version = ? AND status = 'active' AND assets_status = 'pending'`
    ).bind(
      newStatus,
      storedReason,
      restoredPayload,
      restoredContentHash,
      nextApprovedPayload,
      nextApprovedContentHash,
      id,
      readVersion,
    )
  );

  const batchResults = await env.DB.batch(statements);
  const finalChanges = batchResults[batchResults.length - 1]?.meta?.changes ?? 0;
  if (finalChanges !== 1) {
    throw new HttpError(409, "version_conflict", "Config was modified concurrently during review.");
  }

  if (retiredKeys.size > 0) {
    await drainR2Cleanup(env, [...retiredKeys]);
  }

  await logAction(env, actor, "reject", "config", id, reason);

  return jsonResponse({ id, rejected: true });
}

// ---------------------------------------------------------------------------
// #13 POST /api/v1/admin/configs/:id/takedown
// #14 POST /api/v1/admin/devices/:device_id/ban (shares the same soft step)
// ---------------------------------------------------------------------------

async function takedownConfig(request, env, id, note = "") {
  const actor = requireAdmin(request, env);

  const config = await env.DB.prepare("SELECT id FROM configs WHERE id = ? AND status = 'active'").bind(id).first();
  if (!config) {
    throw new HttpError(404, "not_found", "Config not found.");
  }

  // 只是下架,不销毁字节 —— 永久删除是 admin-configs.js 里独立的一个动作,
  // 且只对已下架的配置开放。
  await softTakedown(env, id, "admin");
  await logAction(env, actor, "takedown", "config", id, note);

  return jsonResponse({ id, removed: true });
}

async function banDevice(request, env, deviceId) {
  const actor = requireAdmin(request, env);

  // 与 purge 同一套可选理由(见 readOptionalReason):不发 body 依然合法。
  const reason = await readOptionalReason(request);

  const device = await env.DB.prepare("SELECT id FROM devices WHERE id = ?").bind(deviceId).first();
  if (!device) {
    throw new HttpError(404, "not_found", "Device not found.");
  }

  await env.DB.prepare("UPDATE devices SET banned = 1 WHERE id = ?").bind(deviceId).run();

  const { results: activeConfigs } = await env.DB.prepare(
    "SELECT id FROM configs WHERE device_id = ? AND status = 'active'"
  )
    .bind(deviceId)
    .all();

  for (const row of activeConfigs) {
    // 'admin',和单条下架同一个答案:级联是封禁带下来的,不是作者自己删的。
    // 标成 'owner' 会让这些配置从作者的「我的分享」里悄悄消失 —— 一个被封的
    // 人至少该看见自己的作品被下架了。
    // eslint-disable-next-line no-await-in-loop
    await softTakedown(env, row.id, "admin");
    // 每条被级联下架的配置各留一条自己的记录,并写明是谁的封禁带下来的。
    // 只在 device 上记一条总数的话,日后翻某一条配置的历史会看到它凭空
    // 消失、没有任何解释。
    // eslint-disable-next-line no-await-in-loop
    await logAction(env, actor, "takedown", "config", row.id, `banned device ${deviceId}`);
  }

  // 级联数量是这条封禁做了什么的事实,理由是为什么做 —— 追加而不是替换,
  // 两者都留下来。
  const cascade = `cascaded takedown of ${activeConfigs.length} config(s)`;
  await logAction(env, actor, "ban", "device", deviceId, reason ? `${cascade}; ${reason}` : cascade);

  return jsonResponse({ device_id: deviceId, banned: true, removed_configs: activeConfigs.length });
}

// ---------------------------------------------------------------------------
// #15 GET /api/v1/admin/reports, POST /api/v1/admin/reports/:rid/resolve
// ---------------------------------------------------------------------------

async function listReports(request, env) {
  requireAdmin(request, env);

  // 举报行只有 config_id 的时候,处理它得先自己去查被举报的是哪份配置。
  // LEFT JOIN 而非 INNER:reports.config_id 上没有外键,历史上可能存在指向
  // 已不存在配置的记录,内连接会把它们静默吞掉 —— 而一条无法解释的举报正是
  // 最需要被看见的。
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.config_id, r.reason, r.ip, r.created_at,
            c.name, c.status AS config_status, c.assets_status,
            d.nickname AS author
       FROM reports r
       LEFT JOIN configs c ON c.id = r.config_id
       LEFT JOIN devices d ON d.id = c.device_id
      WHERE r.resolved = 0
      ORDER BY r.created_at DESC, r.id DESC`
  ).all();

  const items = results.map((row) => ({
    id: row.id,
    config_id: row.config_id,
    reason: row.reason,
    ip: row.ip,
    created_at: row.created_at,
    name: row.name ?? "",
    config_status: row.config_status ?? "missing",
    assets_status: row.assets_status ?? "",
    author: row.author ?? "",
  }));

  return jsonResponse({ items });
}

async function resolveReport(request, env, rid) {
  const actor = requireAdmin(request, env);

  const numericId = Number(rid);
  if (!Number.isInteger(numericId)) {
    throw new HttpError(404, "not_found", "Report not found.");
  }

  const row = await env.DB.prepare("SELECT id FROM reports WHERE id = ?").bind(numericId).first();
  if (!row) {
    throw new HttpError(404, "not_found", "Report not found.");
  }

  await env.DB.prepare("UPDATE reports SET resolved = 1 WHERE id = ?").bind(numericId).run();

  await logAction(env, actor, "resolve_report", "report", String(numericId));

  return jsonResponse({ id: numericId, resolved: true });
}

// ---------------------------------------------------------------------------
// Exported route handlers — each converts HttpError to the standard error
// envelope, same convention as configs.js/assets.js.
// ---------------------------------------------------------------------------

function toErrorResponse(err) {
  if (err instanceof HttpError) {
    return errorResponse(err.status, err.code, err.message);
  }
  console.error(err);
  return errorResponse(500, "internal_error", "Something went wrong.");
}

export async function handlePendingList(request, env) {
  try {
    return await listPending(request, env);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handlePendingAsset(request, env, params) {
  try {
    return await getPendingAsset(request, env, params.id, params.kind);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleApprove(request, env, params) {
  try {
    return await approveConfig(request, env, params.id);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleReject(request, env, params) {
  try {
    return await rejectConfig(request, env, params.id);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleTakedown(request, env, params) {
  try {
    return await takedownConfig(request, env, params.id);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleBanDevice(request, env, params) {
  try {
    return await banDevice(request, env, params.device_id);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleReportsList(request, env) {
  try {
    return await listReports(request, env);
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function handleResolveReport(request, env, params) {
  try {
    return await resolveReport(request, env, params.rid);
  } catch (err) {
    return toErrorResponse(err);
  }
}
