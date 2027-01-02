// Durable R2 object retirement queue backed by D1 `r2_cleanup_queue`.
//
// Callers enqueue retired R2 keys inside the same D1 batch that deletes or
// transitions the referencing row, then call `drainR2Cleanup` for an immediate
// best-effort `R2.delete`. Any transient R2 failure increments `attempts` and
// records `last_error` so `runScheduledMaintenance` (or a retried `/purge`)
// finishes deleting the orphaned object later.

export function enqueueR2CleanupStatement(db, key) {
  return db
    .prepare(
      `INSERT INTO r2_cleanup_queue (r2_key, created_at, attempts, last_error)
       VALUES (?, datetime('now'), 0, NULL)
       ON CONFLICT(r2_key) DO NOTHING`
    )
    .bind(key);
}

export function enqueueR2CleanupGatedStatement(
  db,
  key,
  { id, version, requirePending = false },
) {
  const pendingClause = requirePending ? " AND assets_status = 'pending'" : "";
  return db
    .prepare(
      `INSERT INTO r2_cleanup_queue (r2_key, created_at, attempts, last_error)
       SELECT ?, datetime('now'), 0, NULL
        WHERE EXISTS (
          SELECT 1 FROM configs
           WHERE id = ? AND version = ? AND status = 'active'${pendingClause}
        )
       ON CONFLICT(r2_key) DO NOTHING`
    )
    .bind(key, id, version);
}

export async function enqueueR2CleanupKeys(db, keys) {
  const unique = [...new Set((keys ?? []).filter(Boolean))];
  if (unique.length === 0) return;
  await db.batch(unique.map((key) => enqueueR2CleanupStatement(db, key)));
}

export async function drainR2Cleanup(env, keysOrLimit = 500, { excludeKeys } = {}) {
  let keys;
  if (Array.isArray(keysOrLimit)) {
    keys = [...new Set(keysOrLimit.filter(Boolean))];
  } else {
    const limit = Number.isInteger(keysOrLimit) && keysOrLimit > 0 ? keysOrLimit : 500;
    const { results } = await env.DB.prepare(
      "SELECT r2_key FROM r2_cleanup_queue ORDER BY attempts ASC, created_at ASC LIMIT ?"
    )
      .bind(limit)
      .all();
    keys = results.map((r) => r.r2_key);
  }

  if (excludeKeys && excludeKeys.size > 0) {
    keys = keys.filter((key) => !excludeKeys.has(key));
  }

  let deleted = 0;
  let failed = 0;

  for (const key of keys) {
    try {
      await env.R2.delete(key);
      await env.DB.prepare("DELETE FROM r2_cleanup_queue WHERE r2_key = ?").bind(key).run();
      deleted += 1;
    } catch (err) {
      failed += 1;
      const message = String(err?.message || err).slice(0, 500);
      try {
        await env.DB.prepare(
          `INSERT INTO r2_cleanup_queue (r2_key, created_at, attempts, last_error)
           VALUES (?, datetime('now'), 1, ?)
           ON CONFLICT(r2_key) DO UPDATE SET
             attempts = r2_cleanup_queue.attempts + 1,
             last_error = excluded.last_error`
        )
          .bind(key, message)
          .run();
      } catch (dbErr) {
        console.error("Failed to update r2_cleanup_queue failure count:", dbErr);
      }
    }
  }

  return { deleted, failed };
}

export async function drainConfigR2Cleanup(env, configId) {
  const { results } = await env.DB.prepare(
    `SELECT r2_key FROM r2_cleanup_queue
      WHERE r2_key LIKE ? OR r2_key LIKE ?`
  )
    .bind(`pending/${configId}/%`, `approved/${configId}/%`)
    .all();
  if (results.length === 0) return { deleted: 0, failed: 0 };
  return drainR2Cleanup(
    env,
    results.map((r) => r.r2_key),
  );
}
