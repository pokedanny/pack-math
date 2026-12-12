// Pokémon set list (cached in D1) and "card name + set" query parsing,
// so a search like "eevee delta reign" becomes name "eevee" in set
// "ME06: Delta Reign".

const SETS_URL = "https://api.tcgapi.dev/v1/games/pokemon/sets"; // public, no API key or quota
const MAX_AGE_HOURS = 24;
const ERA_PREFIX = /^(scarlet (&|and) violet|sword (&|and) shield|sun (&|and) moon|black (&|and) white|x (&|and) y)\s+/i;
const GENERIC = new Set(["base set", "promo cards", "promos", "energies", "trainer kit"]);

// Lowercase, drop apostrophes ("rocket's" -> "rockets"), other punctuation to spaces.
export const normalize = (s) =>
  String(s || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Phrases that identify a set: full name, name without its code prefix, and
// the code itself when it's distinctive ("ME06: Delta Reign" -> "me06 delta reign",
// "delta reign", "me06").
export function setKeys(set, codeCounts) {
  const keys = new Set([normalize(set.name)]);
  const m = String(set.name).match(/^([A-Za-z0-9.-]+):\s*(.+)$/);
  if (m) {
    keys.add(normalize(m[2]));
    const code = normalize(m[1]);
    if (code.length >= 3 && /\d/.test(code) && codeCounts.get(code) === 1) keys.add(code);
  }
  // Without the era prefix: "Scarlet & Violet 151" -> "151".
  const short = normalize((m ? m[2] : set.name).replace(ERA_PREFIX, ""));
  if (short && !GENERIC.has(short)) keys.add(short);
  return [...keys].filter(Boolean);
}

// Find the set named in the query. Only whole-word, whole-phrase matches count,
// so "reign" alone matches nothing. Longest phrase wins, then the newest set.
export function matchSet(query, sets) {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return null;

  const codeCounts = new Map();
  for (const s of sets) {
    const m = String(s.name).match(/^([A-Za-z0-9.-]+):/);
    if (m) codeCounts.set(normalize(m[1]), (codeCounts.get(normalize(m[1])) || 0) + 1);
  }

  let best = null;
  for (const set of sets) {
    for (const key of setKeys(set, codeCounts)) {
      const kw = key.split(" ");
      for (let i = 0; i + kw.length <= words.length; i++) {
        if (kw.every((w, j) => words[i + j] === w)) {
          const better =
            !best ||
            key.length > best.key.length ||
            (key.length === best.key.length && (set.release_date || "") > (best.set.release_date || ""));
          if (better) best = { set, key, start: i, len: kw.length };
        }
      }
    }
  }
  if (!best) return null;

  const rest = [...words.slice(0, best.start), ...words.slice(best.start + best.len)].join(" ");
  return { set: best.set, name: rest };
}

// Cached set list from D1, refreshed from tcgapi.dev when older than a day.
export async function getSets(env) {
  const fresh = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM sets WHERE updated_at > datetime('now', ?)"
  ).bind(`-${MAX_AGE_HOURS} hours`).first();

  if (!fresh || fresh.n === 0) {
    try {
      const all = [];
      for (let page = 1; page <= 10; page++) {
        const res = await fetch(`${SETS_URL}?per_page=100&page=${page}`);
        if (!res.ok) break;
        const body = await res.json();
        all.push(...(body.data || []));
        if (!body.meta?.has_more) break;
      }
      if (all.length > 0) {
        await env.DB.batch(all.map(s =>
          env.DB.prepare(
            "INSERT OR REPLACE INTO sets (id, name, release_date, card_count, updated_at) VALUES (?, ?, ?, ?, datetime('now'))"
          ).bind(s.id, s.name, s.release_date || null, s.card_count ?? null)
        ));
      }
    } catch (e) {
      // Fall back to whatever is cached (possibly stale) rather than failing search.
      console.error("set list refresh failed", e);
    }
  }

  const { results } = await env.DB.prepare("SELECT id, name, release_date, card_count FROM sets").all();
  return results;
}
