import { createRouter } from "./router.js";
import {
  handleShare,
  handleListConfigs,
  handleConfigDetail,
  handleUpdateConfig,
  handleDeleteConfig,
  handleDownload,
  handleReport,
} from "./configs.js";
import { handleCreateDraft, handleDraftAssetPut, handleDraftCommit } from "./drafts.js";
import { handleMe } from "./me.js";
import { handleAssetServe } from "./assets.js";
import {
  handlePendingList,
  handlePendingAsset,
  handleApprove,
  handleReject,
  handleTakedown,
  handleBanDevice,
  handleReportsList,
  handleResolveReport,
} from "./admin.js";
import { handleRestore, handlePurge, handleAdminList, handleAdminDetail, handleEdit } from "./admin-configs.js";
import {
  handleDeviceList,
  handleDeviceDetail,
  handleUnbanDevice,
  handleClearNickname,
} from "./admin-devices.js";
import { handleStats, handleLogList } from "./admin-audit.js";
import { handleNoticesFeed } from "./notices.js";
import { handleNoticeList, handleNoticeCreate, handleNoticeRevoke } from "./admin-notices.js";
import { handleSchemaList, handleSchemaPolicy } from "./admin-schemas.js";
import { jsonResponse, errorResponse, MAX_BODY_BYTES, CORS_HEADERS, withCors } from "./http.js";
import { HttpError } from "./auth.js";
import { r2Key } from "./assets.js";
import { enqueueR2CleanupStatement, drainR2Cleanup } from "./r2-cleanup.js";
import { checkAdminFailLockout, recordAdminAuthFailure } from "./rate-limit.js";

const router = createRouter();

// SHA-256 of the inline screen-picker bootstrap script in site/admin/index.html.
const ADMIN_BOOTSTRAP_HASH = "'sha256-DDzb0/WbwPwuiL3V4X/9j5nlCGau+h8hLwxsRM87Mw8='";
const ADMIN_CSP = [
  "default-src 'self'",
  `script-src 'self' ${ADMIN_BOOTSTRAP_HASH}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

function isSameOriginOnly(pathname) {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/api/v1/admin/") ||
    pathname.startsWith("/c/")
  );
}

function withAdminPageSecurity(response) {
  const headers = new Headers(response.headers);
  const ct = headers.get("content-type") ?? "";
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "no-referrer");
  if (ct.includes("text/html")) {
    headers.set("content-security-policy", ADMIN_CSP);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withAdminApiSecurity(response) {
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.delete("access-control-allow-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const DRAFT_GC_PAGE_SIZE = 200;
const DRAFT_GC_MAX_PAGES = 5;
const R2_CLEANUP_DRAIN_LIMIT = 500;

export async function runScheduledMaintenance(env) {
  let draftsCleaned = 0;
  let draftObjectsDeleted = 0;
  let draftErrors = 0;
  const attemptedKeys = new Set();

  let cursorCreatedAt = null;
  let cursorId = null;

  for (let page = 0; page < DRAFT_GC_MAX_PAGES; page++) {
    let expiredDrafts = [];
    try {
      const query =
        cursorCreatedAt === null
          ? env.DB.prepare(
              `SELECT id, payload, created_at FROM drafts
                WHERE created_at < datetime('now', '-24 hours')
                ORDER BY created_at ASC, id ASC
                LIMIT ?`
            ).bind(DRAFT_GC_PAGE_SIZE)
          : env.DB.prepare(
              `SELECT id, payload, created_at FROM drafts
                WHERE created_at < datetime('now', '-24 hours')
                  AND (created_at > ? OR (created_at = ? AND id > ?))
                ORDER BY created_at ASC, id ASC
                LIMIT ?`
            ).bind(cursorCreatedAt, cursorCreatedAt, cursorId, DRAFT_GC_PAGE_SIZE);

      const res = await query.all();
      expiredDrafts = res.results ?? [];
    } catch (err) {
      console.error("Failed to query expired drafts:", err);
      break;
    }

    if (expiredDrafts.length === 0) break;

    const last = expiredDrafts[expiredDrafts.length - 1];
    cursorCreatedAt = last.created_at;
    cursorId = last.id;

    for (const draft of expiredDrafts) {
      try {
        const keys = new Set();
        try {
          const parsed = JSON.parse(draft.payload);
          if (Array.isArray(parsed?.assets)) {
            for (const item of parsed.assets) {
              if (item?.kind) keys.add(r2Key("draft", draft.id, item.kind));
            }
          }
        } catch {}

        if (typeof env.R2?.list === "function") {
          try {
            const listed = await env.R2.list({ prefix: `draft/${draft.id}/` });
            for (const obj of listed?.objects ?? []) {
              if (obj?.key) keys.add(obj.key);
            }
          } catch (listErr) {
            console.error(`Failed to list R2 prefix draft/${draft.id}/:`, listErr);
          }
        }

        const draftKeys = [...keys];
        await env.DB.batch([
          env.DB.prepare("DELETE FROM drafts WHERE id = ?").bind(draft.id),
          ...draftKeys.map((key) => enqueueR2CleanupStatement(env.DB, key)),
        ]);
        draftsCleaned += 1;

        for (const key of draftKeys) attemptedKeys.add(key);
        if (draftKeys.length > 0) {
          const drained = await drainR2Cleanup(env, draftKeys);
          draftObjectsDeleted += drained.deleted;
        }
      } catch (err) {
        draftErrors += 1;
        console.error(`Failed to GC expired draft ${draft?.id}:`, err);
      }
    }

    if (expiredDrafts.length < DRAFT_GC_PAGE_SIZE) break;
  }

  let countersCleaned = 0;
  try {
    const counterRes = await env.DB.prepare(
      "DELETE FROM ip_counters WHERE day < date('now', '-7 days')"
    ).run();
    countersCleaned = counterRes.meta?.changes ?? 0;
  } catch (err) {
    console.error("Failed to prune stale ip_counters:", err);
  }

  let queueDeleted = 0;
  let queueFailed = 0;
  try {
    const queueRes = await drainR2Cleanup(env, R2_CLEANUP_DRAIN_LIMIT, {
      excludeKeys: attemptedKeys,
    });
    queueDeleted = queueRes.deleted;
    queueFailed = queueRes.failed;
  } catch (err) {
    console.error("Failed to drain r2_cleanup_queue:", err);
  }

  return {
    draftsCleaned,
    draftObjectsDeleted,
    draftErrors,
    countersCleaned,
    queueDeleted,
    queueFailed,
  };
}

router.add("GET", "/api/v1/ping", async (_request, env) => {
  if (!env.TICKET_SECRET) {
    return errorResponse(503, "unhealthy", "Required runtime secret is not configured.");
  }
  const probes = await Promise.allSettled([
    env.DB.prepare("SELECT id, approved_payload FROM configs LIMIT 1").first(),
    env.DB.prepare(
      "SELECT config_id, approved_source_sha256, approved_r2_key FROM assets LIMIT 1"
    ).first(),
    env.R2.head("__health__"),
  ]);
  const failed = probes.find((probe) => probe.status === "rejected");
  if (failed) {
    console.error(failed.reason);
    return errorResponse(503, "unhealthy", "Storage probe failed.");
  }
  return jsonResponse({ pong: true });
});

// The creator profile. No :theme segment -- an account is not per-theme.
// Body is just {device_token, nickname?}; handleMe applies its own small cap.
router.add("POST", "/api/v1/me", (request, env) => handleMe(request, env));

router.add("GET", "/api/v1/notices", handleNoticesFeed);

// Multi-theme ready routing: v1 only accepts "aurora" for every :theme route,
// checked before the handler runs.
function requireAuroraTheme(params) {
  return params.theme !== "aurora"
    ? errorResponse(404, "unknown_theme", "Unknown theme.")
    : null;
}

router.add("GET", "/api/v1/themes/:theme/configs", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleListConfigs(request, env, params);
});

router.add("GET", "/api/v1/themes/:theme/configs/:id", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleConfigDetail(request, env, params);
});

// No :theme segment (contract #8) — mounted at the worker level, already
// covered by run_worker_first's "/assets/*" entry.
router.add("GET", "/assets/:id/:kind", (request, env, params) => handleAssetServe(request, env, params));

// 三段式发布的第一段（drafts.js）。挂在 configs 下而不是 /drafts，因为它
// 需要 :theme；后两段不需要 —— 票据已经把它们绑死在一份具体草稿上。
router.add("POST", "/api/v1/themes/:theme/configs/draft", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleCreateDraft(request, env, params);
});

router.add("POST", "/api/v1/themes/:theme/configs", async (request, env, params) => {
  // Multi-theme ready routing: v1 only accepts "aurora". Checked before any
  // body parsing, per contract.
  if (params.theme !== "aurora") {
    await request.body?.cancel();
    return errorResponse(404, "unknown_theme", "Unknown theme.");
  }

  // 12 MB body cap, enforced from the Content-Length header alone — before
  // the body is read at all.
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    await request.body?.cancel();
    return errorResponse(413, "too_large", "Request body exceeds the maximum size.");
  }

  return handleShare(request, env, params);
});

// #4 PUT: same 12 MB cap as #3 share, since the body carries the same
// shape (full payload + assets).
router.add("PUT", "/api/v1/themes/:theme/configs/:id", async (request, env, params) => {
  if (params.theme !== "aurora") {
    await request.body?.cancel();
    return errorResponse(404, "unknown_theme", "Unknown theme.");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    await request.body?.cancel();
    return errorResponse(413, "too_large", "Request body exceeds the maximum size.");
  }

  return handleUpdateConfig(request, env, params);
});

// 三段式发布的第二段：浏览器直接把资产字节送到这里。没有 :theme 段 ——
// 票据已经把它绑死在一份具体草稿的一个槽上。这里只做粗筛（字体的 8MiB 是
// 所有 kind 里最大的上限），精确的 size/sha256/magic 校验在 handler 里。
router.add("PUT", "/api/v1/drafts/:draft_id/assets/:kind", async (request, env, params) => {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    await request.body?.cancel();
    return errorResponse(413, "too_large", "Request body exceeds the maximum size.");
  }
  return handleDraftAssetPut(request, env, params);
});

// 三段式发布的第三段。body 只有 {device_token}，小到不需要 content-length
// 前置闸 —— commitDraft 自己用 DRAFT_BODY_MAX_BYTES 兜住。
router.add("POST", "/api/v1/drafts/:draft_id/commit", (request, env, params) =>
  handleDraftCommit(request, env, params)
);

// #5 DELETE: body is just {device_token}, handled with the small-body cap
// inside handleDeleteConfig itself — no separate content-length fast path
// needed here.
router.add("DELETE", "/api/v1/themes/:theme/configs/:id", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleDeleteConfig(request, env, params);
});

// POST fallback for OpenWrt 23.05/24.10 uclient-fetch builds lacking `--method=DELETE`.
router.add("POST", "/api/v1/themes/:theme/configs/:id/delete", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleDeleteConfig(request, env, params);
});

router.add("POST", "/api/v1/themes/:theme/configs/:id/download", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleDownload(request, env, params);
});

router.add("POST", "/api/v1/themes/:theme/configs/:id/report", (request, env, params) => {
  const rejected = requireAuroraTheme(params);
  return rejected ?? handleReport(request, env, params);
});

// GET /admin — the static review console (Task 10). The run_worker_first
// table (wrangler config) routes this to the Worker rather than letting the
// SITE assets binding resolve it directly, so it must be served explicitly
// here. The admin page lives at site/admin/index.html (a directory index)
// rather than site/admin.html: the assets binding's default html_handling
// ("auto-trailing-slash") canonicalizes any exact "*.html" filename request
// to its extensionless form via a 307 — for a top-level "admin.html" that
// redirect target is "/admin" itself, which re-enters this very route and
// loops forever. For a directory index the canonical, redirect-free path is
// "/admin/" (with the trailing slash, verified against a local wrangler dev
// run) — bare "/admin" itself gets a 307 to "/admin/" from the assets
// binding, so the trailing slash is added here to serve the content
// directly instead of bouncing the client through that extra redirect.
router.add("GET", "/admin", async (request, env) => {
  const url = new URL(request.url);
  url.pathname = "/admin/";
  return withAdminPageSecurity(await env.SITE.fetch(new Request(url, request)));
});

// GET /c/:id — theme config detail page (Task 11). Mirrors the /admin
// approach (Task 10): the page is a single self-contained static file
// (site/config.html) that fetches its own data client-side from the API, so
// the Worker's only job here is to hand back that file's bytes for any
// config id — valid or not; the 404 for an unknown/removed id is rendered by
// the page itself once its own fetch to the detail API (#2) comes back 404.
//
// Just like /admin, the request to env.SITE can't ask for the exact
// "config.html" filename: the assets binding's html_handling
// ("auto-trailing-slash") 307-redirects an exact "*.html" filename request to
// its extensionless canonical form (here, that form is "/config" itself,
// since config.html is a top-level file rather than a directory index like
// admin's). Rewriting the sub-request's path to that already-canonical
// "/config" serves the file directly with no redirect in the loop at all.
router.add("GET", "/c/:id", (request, env) => {
  const url = new URL(request.url);
  url.pathname = "/config";
  return env.SITE.fetch(new Request(url, request));
});

// #9-#15 — admin/moderation API. Every handler in admin.js calls
// requireAdmin(request, env) as its first step, so no separate gate is
// needed here in the router table.
router.add("GET", "/api/v1/admin/configs", handleAdminList);
router.add("GET", "/api/v1/admin/configs/:id", handleAdminDetail);
router.add("POST", "/api/v1/admin/configs/:id/edit", handleEdit);
router.add("GET", "/api/v1/admin/pending", handlePendingList);
router.add("GET", "/api/v1/admin/assets/:id/:kind", handlePendingAsset);
router.add("POST", "/api/v1/admin/configs/:id/approve", handleApprove);
router.add("POST", "/api/v1/admin/configs/:id/reject", handleReject);
router.add("POST", "/api/v1/admin/configs/:id/takedown", handleTakedown);
router.add("POST", "/api/v1/admin/configs/:id/restore", handleRestore);
router.add("POST", "/api/v1/admin/configs/:id/purge", handlePurge);
router.add("POST", "/api/v1/admin/devices/:device_id/ban", handleBanDevice);
router.add("GET", "/api/v1/admin/devices", handleDeviceList);
router.add("GET", "/api/v1/admin/devices/:id", handleDeviceDetail);
router.add("POST", "/api/v1/admin/devices/:id/unban", handleUnbanDevice);
router.add("POST", "/api/v1/admin/devices/:id/nickname/clear", handleClearNickname);
router.add("GET", "/api/v1/admin/reports", handleReportsList);
router.add("POST", "/api/v1/admin/reports/:rid/resolve", handleResolveReport);
router.add("GET", "/api/v1/admin/stats", handleStats);
router.add("GET", "/api/v1/admin/log", handleLogList);
router.add("GET", "/api/v1/admin/notices", handleNoticeList);
router.add("POST", "/api/v1/admin/notices", handleNoticeCreate);
router.add("POST", "/api/v1/admin/notices/:id/revoke", handleNoticeRevoke);
router.add("GET", "/api/v1/admin/schemas", handleSchemaList);
router.add("POST", "/api/v1/admin/schemas/:theme/:schema", handleSchemaPolicy);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const sameOriginOnly = isSameOriginOnly(url.pathname);
    const isAdminApi = url.pathname.startsWith("/api/v1/admin/");
    const isAdminPage = url.pathname === "/admin" || url.pathname.startsWith("/admin/");

    // CORS preflight, before any routing: public router-facing API routes get
    // wildcard CORS; admin console, admin API, and public HTML pages stay
    // strictly same-origin.
    if (request.method === "OPTIONS") {
      if (sameOriginOnly) {
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (isAdminApi) {
      try {
        await checkAdminFailLockout(env.DB, request);
      } catch (err) {
        if (err instanceof HttpError) {
          return withAdminApiSecurity(errorResponse(err.status, err.code, err.message));
        }
        throw err;
      }
    }

    let matched;
    try {
      matched = router.dispatch(request, env);
    } catch (err) {
      if (err instanceof URIError) {
        const resp = errorResponse(400, "bad_request", "The request path is malformed.");
        return sameOriginOnly ? resp : withCors(resp);
      }
      throw err;
    }
    if (matched) {
      const response = await matched;
      if (isAdminApi) {
        if (response.status === 401) {
          await recordAdminAuthFailure(env.DB, request);
        }
        return withAdminApiSecurity(response);
      }
      return sameOriginOnly ? response : withCors(response);
    }

    if (url.pathname.startsWith("/api/")) {
      const resp = errorResponse(404, "not_found", "The requested resource was not found.");
      return isAdminApi ? withAdminApiSecurity(resp) : withCors(resp);
    }

    const siteResponse = await env.SITE.fetch(request);
    return isAdminPage ? withAdminPageSecurity(siteResponse) : siteResponse;
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledMaintenance(env));
  },
};
