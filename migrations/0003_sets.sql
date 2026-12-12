-- Cached Pokémon set list for "card name + set" search. Filled and
-- refreshed daily by the search route from tcgapi.dev's public set list.
--   npx wrangler d1 execute pack-math-db --remote --file migrations/0003_sets.sql

CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  release_date TEXT,
  card_count INTEGER,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
