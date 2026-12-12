import { refreshPrices } from "../../shared/refreshPrices.js";
import { getSets, matchSet } from "../../shared/sets.js";

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const fullPath = url.pathname;
  const path = fullPath.replace(/^\/api/, "");

  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { headers });
  }

  // Search cards. Understands "card name + set" ("eevee delta reign"):
  // the set is found in the query and the rest is searched as the name.
  // Response: { results, set: { id, name } | null }
  if (path === "/search" && request.method === "GET") {
    const query = (url.searchParams.get("q") || "").trim();
    if (!query) return new Response(JSON.stringify({ results: [], set: null }), { headers });

    const tcg = (p) =>
      fetch(`https://api.tcgapi.dev/v1${p}`, { headers: { "X-API-Key": env.TCGAPI_KEY } })
        .then(r => r.json())
        .then(b => b.data || [])
        .catch(() => []);
    const byName = (q, extra = "") =>
      tcg(`/search?q=${encodeURIComponent(q)}&game=pokemon&type=Cards&per_page=50${extra}`);

    const match = matchSet(query, await getSets(env).catch(() => []));
    let raw = [];
    let set = null;

    if (match && match.name.length >= 2) {
      // Name within a set. Also filter by set name ourselves in case set_id is ignored.
      const found = await tcg(
        `/search?q=${encodeURIComponent(match.name)}&game=pokemon&type=Cards&per_page=100&set_id=${match.set.id}`
      );
      raw = found.filter(c => c.set_name === match.set.name);
      if (raw.length > 0) set = match.set;
    } else if (match && match.name.length === 0) {
      // Set name only: list the set (100 per page, at most 3 pages).
      for (let page = 1; page <= 3; page++) {
        const cards = await tcg(`/sets/${match.set.id}/cards?type=Cards&per_page=100&page=${page}`);
        raw.push(...cards);
        if (cards.length < 100) break;
      }
      if (raw.length > 0) set = match.set;
    }

    if (!set) {
      // No set in the query, or nothing matched in it: plain name search,
      // plus the "ex" and "gx" variants.
      const [a, b, c] = await Promise.all([byName(query), byName(query + " ex"), byName(query + " gx")]);
      raw = [...a, ...b, ...c];
    }

    const seen = new Set();
    const results = raw
      .filter(card => {
        if (card.product_type && card.product_type !== "Cards") return false;
        if (card.name.startsWith("Code Card")) return false;
        if (seen.has(card.id)) return false;
        seen.add(card.id);
        return true;
      })
      .map(card => ({
        id: String(card.id),
        name: card.name,
        set_name: card.set_name || set?.name,
        number: card.number,
        price: card.market_price || card.low_price || 0,
        rarity: card.rarity || "Unknown",
        image: "🃏",
        image_url: card.image_url,
        printing: card.printing || null,
      }));

    return new Response(JSON.stringify({ results, set: set && { id: set.id, name: set.name } }), { headers });
  }

  // Get wishlist
  if (path === "/wishlist" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT * FROM wishlist ORDER BY created_at DESC").all();
    return new Response(JSON.stringify(results), { headers });
  }

  // Add to wishlist
  if (path === "/wishlist" && request.method === "POST") {
    const card = await request.json();
    await env.DB.prepare(
      "INSERT INTO wishlist (card_id, name, set_name, number, price, rarity, image, image_url, printing, price_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))"
    ).bind(card.card_id || card.id, card.name, card.set_name, card.number, card.price, card.rarity, card.image, card.image_url, card.printing || null).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Delete from wishlist
  if (path.startsWith("/wishlist/") && request.method === "DELETE") {
    const id = path.split("/").pop();
    await env.DB.prepare("DELETE FROM wishlist WHERE id = ?").bind(id).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Get savings
  if (path === "/savings" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT * FROM savings ORDER BY created_at DESC").all();
    return new Response(JSON.stringify(results), { headers });
  }

  // Add savings
  if (path === "/savings" && request.method === "POST") {
    const entry = await request.json();
    await env.DB.prepare(
      "INSERT INTO savings (amount, note, goal_id) VALUES (?, ?, ?)"
    ).bind(entry.amount, entry.note, entry.goal_id || null).run();
    if (entry.goal_id) {
      await env.DB.prepare(
        "UPDATE goals SET saved_amount = saved_amount + ? WHERE id = ?"
      ).bind(entry.amount, entry.goal_id).run();
    }
    return new Response(JSON.stringify({ success: true }), { headers });
  }

// Assign savings to goal
  if (path.startsWith("/savings/") && path.endsWith("/assign") && request.method === "POST") {
    const id = path.split("/")[2];
    const { goal_id, amount } = await request.json();
    await env.DB.prepare("UPDATE savings SET goal_id = ? WHERE id = ?").bind(goal_id, id).run();
    await env.DB.prepare("UPDATE goals SET saved_amount = saved_amount + ? WHERE id = ?").bind(amount, goal_id).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Delete savings entry
  if (path.startsWith("/savings/") && request.method === "DELETE") {
    const id = path.split("/").pop();
    await env.DB.prepare("DELETE FROM savings WHERE id = ?").bind(id).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Get goals
  if (path === "/goals" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT * FROM goals ORDER BY created_at DESC").all();
    return new Response(JSON.stringify(results), { headers });
  }

  // Add goal
  if (path === "/goals" && request.method === "POST") {
    const card = await request.json();
    // Wishlist rows loaded from the DB carry the tcgapi id in card_id (id is the row id).
    const cardId = card.card_id || card.id;
    const existing = await env.DB.prepare("SELECT id FROM goals WHERE card_id = ?").bind(cardId).first();
    if (existing) return new Response(JSON.stringify({ success: true, existing: true }), { headers });
    await env.DB.prepare(
      "INSERT INTO goals (card_id, name, set_name, number, price, rarity, image, image_url, printing, previous_price, price_updated_at, saved_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)"
    ).bind(cardId, card.name, card.set_name, card.number, card.price, card.rarity, card.image, card.image_url, card.printing || null, card.previous_price ?? null, card.price_updated_at || null).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Add savings to goal
  if (path.startsWith("/goals/") && path.endsWith("/deposit") && request.method === "POST") {
    const id = path.split("/")[2];
    const { amount } = await request.json();
    await env.DB.prepare("UPDATE goals SET saved_amount = saved_amount + ? WHERE id = ?").bind(amount, id).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }

  // Delete goal
  if (path.startsWith("/goals/") && request.method === "DELETE") {
    const id = path.split("/").pop();
    await env.DB.prepare("DELETE FROM goals WHERE id = ?").bind(id).run();
    return new Response(JSON.stringify({ success: true }), { headers });
  }
  // Re-price wishlist and goal cards. Called by the Refresh button and daily by workers/price-refresh.
  // Cards checked in the last hour are skipped, so repeated clicks cost no API quota.
  if (path === "/refresh-prices" && request.method === "POST") {
    const summary = await refreshPrices(env);
    return new Response(JSON.stringify(summary), { headers });
  }

  return new Response(JSON.stringify({ error: "Not found", path }), { status: 404, headers });
}