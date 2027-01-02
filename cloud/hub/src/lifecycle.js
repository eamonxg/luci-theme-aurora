// 一份配置的下架与销毁,拆成过去被揉在一起的两步。
//
// 管理端的下架/永久删除(admin-configs.js)和 owner 自己的删除(configs.js)
// 都调这里,两条路因此不可能对「removed 到底意味着什么」产生分歧。
//
// 但它们对「是谁干的」必须有分歧 —— 那是 by 参数存在的理由,见下。

import { r2Key } from "./assets.js";
import {
  enqueueR2CleanupStatement,
  drainR2Cleanup,
  drainConfigR2Cleanup,
} from "./r2-cleanup.js";

// 可逆的一步:配置退出所有公开界面,但一个字节都不动。
// 这里不碰 assets 行、不碰 R2 —— 那正是它存在的全部意义。
//
// by 是必填的,不给默认值:两个调用点的答案不同,而一个猜错的默认值会让
// 作者自己删掉的作品以「已被下架」的名义回到他自己的列表里。宁可加参数时
// 漏传就报错,也不要静默地猜。
export async function softTakedown(env, id, by) {
  await env.DB
    .prepare(
      "UPDATE configs SET status = 'removed', removed_by = ?, updated_at = datetime('now') WHERE id = ?"
    )
    .bind(by, id)
    .run();
}

// 不可逆的一步:销毁字节,并盖上 purged_at 的戳,好让之后的恢复能分辨
// 「已下架、资产还在」和「已下架、资产没了」。没有这个戳,一份从来就没有
// 资产的配置和一份资产被销毁的配置长得一模一样,管理端会对后者显示恢复
// 按钮,恢复出来是个空壳。
//
// 退役的 R2 key（包括新一代带 sha256 的 pending_r2_key/approved_r2_key 以及
// 存量无哈希前缀）在删 assets 行的同一个 D1 batch 里写进 r2_cleanup_queue，
// 随后立即做一次尽力删除；即便 R2 瞬时抖动，后续 Cron 或再次调 /purge 也会收尾。
export async function purgeConfig(env, id) {
  const { results: assetRows } = await env.DB
    .prepare(
      "SELECT kind, r2_key, pending_r2_key, approved_r2_key FROM assets WHERE config_id = ?"
    )
    .bind(id)
    .all();

  const retiredKeys = new Set();
  for (const row of assetRows) {
    if (row.pending_r2_key) retiredKeys.add(row.pending_r2_key);
    if (row.approved_r2_key) retiredKeys.add(row.approved_r2_key);
    if (row.r2_key) retiredKeys.add(row.r2_key);
    retiredKeys.add(r2Key("pending", id, row.kind));
    retiredKeys.add(r2Key("approved", id, row.kind));
  }

  const keys = [...retiredKeys];

  // assets_status、assets 行删除和 r2_cleanup_queue 入队在同一个批次里原子提交。
  await env.DB.batch([
    env.DB.prepare("DELETE FROM assets WHERE config_id = ?").bind(id),
    env.DB
      .prepare(
        `UPDATE configs
            SET purged_at = datetime('now'), assets_status = 'none', updated_at = datetime('now')
          WHERE id = ?`
      )
      .bind(id),
    ...keys.map((key) => enqueueR2CleanupStatement(env.DB, key)),
  ]);

  if (keys.length > 0) {
    await drainR2Cleanup(env, keys);
  } else {
    await drainConfigR2Cleanup(env, id);
  }
}
