// 1日に使ってよい量の上限。お金のかかる処理を呼ぶ前に必ず押さえる。

/** 日本時間の日付（YYYY-MM-DD） */
export function toJstDate(nowMs) {
  return new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 使う前に amount を押さえる。上限を超えるなら false を返し、何も足さない。
 * 読んでから書くと、同時に来た要求が両方とも「まだ余っている」と読むので、確かめと足し算を1つの文で行う。
 */
export async function reserveBudget(db, { amount, limit, nowMs }) {
  // 設定の書き忘れや書き間違いで limit が NaN になったとき、上限なしにしない
  if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(amount) || amount <= 0) throw new Error(`上限か量が正しくない: ${limit}, ${amount}`);
  if (amount > limit) return false;
  const row = await db.prepare(`
    INSERT INTO daily_usage (day, used) VALUES (?1, ?2)
    ON CONFLICT (day) DO UPDATE SET used = used + ?2 WHERE used + ?2 <= ?3
    RETURNING used
  `).bind(toJstDate(nowMs), amount, limit).first();
  return row !== null;
}
