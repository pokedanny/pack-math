// Re-prices every card on the wishlist and goals from tcgapi.dev.
// Used by the daily cron Worker (workers/price-refresh) and by
// POST /api/refresh-prices (the "Refresh prices" button).
//
// tcgapi.dev free tier: 100 requests/day, no bulk endpoint, so this makes
// one GET /v1/cards/:id/prices per distinct card. Cloudflare's free plan also
// caps a single invocation at 50 outbound fetches, hence the default limit.

const API = "https://api.tcgapi.dev/v1";
const DEFAULT_LIMIT = 40;
const DEFAULT_STALE_MINUTES = 60;

// Pick the printing that matches what the user saved; otherwise prefer
// "Normal", then any printing with a price.
export function pickPrice(rows, printing) {
  const list = (Array.isArray(rows) ? rows : rows ? [rows] : []).filter(Boolean);
  const priced = list
    .map(r => ({ printing: r.printing, price: Number(r.market_price) || Number(r.low_price) || 0 }))
    .filter(r => r.price > 0);
  if (priced.length === 0) return null;
  return (
    (printing && priced.find(r => r.printing === printing)) ||
    priced.find(r => r.printing === "Normal") ||
    priced[0]
  );
}

export async function refreshPrices(env, options = {}) {
  const limit = options.limit ?? (Number(env.PRICE_REFRESH_LIMIT) || DEFAULT_LIMIT);
  const staleMinutes = options.staleMinutes ?? DEFAULT_STALE_MINUTES;

  // Distinct cards across both tables, least recently checked first, skipping
  // anything checked in the last `staleMinutes` (so button spam costs nothing).
  const { results: cards } = await env.DB.prepare(`
    SELECT card_id, MAX(printing) AS printing, MAX(price) AS old_price, MIN(COALESCE(price_updated_at, '')) AS checked
    FROM (
      SELECT card_id, printing, price, price_updated_at FROM wishlist
      UNION ALL
      SELECT card_id, printing, price, price_updated_at FROM goals
    )
    GROUP BY card_id
    HAVING checked = '' OR checked < datetime('now', ?)
    ORDER BY checked
    LIMIT ?
  `).bind(`-${staleMinutes} minutes`, limit).all();

  const summary = { checked: 0, changed: 0, noPrice: 0, failed: 0, rateLimited: false };

  for (const { card_id, printing, old_price } of cards) {
    let res;
    try {
      res = await fetch(`${API}/cards/${encodeURIComponent(card_id)}/prices`, {
        headers: { "X-API-Key": env.TCGAPI_KEY },
      });
    } catch {
      summary.failed++;
      continue;
    }
    if (res.status === 429) {
      summary.rateLimited = true;
      break;
    }
    if (!res.ok) {
      summary.failed++;
      continue;
    }

    const body = await res.json().catch(() => null);
    const pick = pickPrice(body?.data, printing);
    summary.checked++;

    const stmts = ["wishlist", "goals"].map(table =>
      pick
        ? env.DB.prepare(`
            UPDATE ${table} SET
              previous_price = CASE WHEN ROUND(price, 2) != ROUND(?1, 2) THEN price ELSE previous_price END,
              price = ?1,
              printing = COALESCE(printing, ?2),
              price_updated_at = datetime('now')
            WHERE card_id = ?3
          `).bind(pick.price, pick.printing ?? null, card_id)
        // No price listed right now: keep the old price, but mark it checked
        // so it doesn't jump the queue every run.
        : env.DB.prepare(`UPDATE ${table} SET price_updated_at = datetime('now') WHERE card_id = ?`).bind(card_id)
    );
    await env.DB.batch(stmts);
    if (!pick) summary.noPrice++;
    else if (Math.round(pick.price * 100) !== Math.round((Number(old_price) || 0) * 100)) summary.changed++;
  }

  summary.remaining = Math.max(0, cards.length - summary.checked - summary.failed);
  return summary;
}
