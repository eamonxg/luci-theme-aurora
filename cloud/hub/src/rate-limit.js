// Per-IP anti-abuse rate limiting backed by D1 `ip_counters (ip, bucket, day)`.
// All window keys start with `YYYY-MM-DD` so scheduled GC (`day < date('now', '-7 days')`)
// sweeps both daily and 15-minute window counters in a single statement.

import { HttpError } from "./auth.js";

export const DEVICE_REGISTER_DAILY_LIMIT = 30;
export const DRAFT_CREATE_DAILY_LIMIT = 30;
export const DRAFT_UPLOAD_DAILY_LIMIT = 300;
export const CONFIG_UPDATE_DAILY_LIMIT = 60;
export const NICKNAME_WRITE_DAILY_LIMIT = 20;
export const DOWNLOAD_DAILY_LIMIT = 100;
export const REPORT_DAILY_LIMIT = 20;
export const ADMIN_FAIL_WINDOW_LIMIT = 20;

export function clientIp(request) {
  return request?.headers?.get("CF-Connecting-IP") ?? "unknown";
}

export function todayUtc(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function utcWindow15m(now = new Date()) {
  const iso = now.toISOString();
  const quarter = String(Math.floor(now.getUTCMinutes() / 15) * 15).padStart(2, "0");
  return `${iso.slice(0, 13)}:${quarter}`;
}

export async function enforceIpRateLimit(
  db,
  ip,
  bucket,
  limit,
  windowKey = todayUtc(),
  message = "Too many requests from this IP.",
) {
  if (!db || !ip) return;
  const counter = await db
    .prepare(
      `INSERT INTO ip_counters (ip, bucket, day, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(ip, bucket, day) DO UPDATE SET count = count + 1
         RETURNING count`,
    )
    .bind(ip, bucket, windowKey)
    .first();

  if (counter && counter.count > limit) {
    throw new HttpError(429, "rate_limited", message);
  }
}

export async function checkAdminFailLockout(db, request) {
  if (!db) return;
  const ip = clientIp(request);
  const windowKey = utcWindow15m();
  const row = await db
    .prepare(
      "SELECT count FROM ip_counters WHERE ip = ? AND bucket = 'admin_auth_fail' AND day = ?",
    )
    .bind(ip, windowKey)
    .first();
  if (row && row.count >= ADMIN_FAIL_WINDOW_LIMIT) {
    throw new HttpError(429, "rate_limited", "Too many failed admin authentication attempts.");
  }
}

export async function recordAdminAuthFailure(db, request) {
  if (!db) return;
  const ip = clientIp(request);
  const windowKey = utcWindow15m();
  await db
    .prepare(
      `INSERT INTO ip_counters (ip, bucket, day, count) VALUES (?, 'admin_auth_fail', ?, 1)
         ON CONFLICT(ip, bucket, day) DO UPDATE SET count = count + 1`,
    )
    .bind(ip, windowKey)
    .run();
}
