CREATE TABLE IF NOT EXISTS wishlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL,
  name TEXT NOT NULL,
  set_name TEXT NOT NULL,
  number TEXT NOT NULL,
  price REAL NOT NULL,
  rarity TEXT NOT NULL,
  image TEXT NOT NULL,
  image_url TEXT,
  printing TEXT,
  previous_price REAL,
  price_updated_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL,
  name TEXT NOT NULL,
  set_name TEXT NOT NULL,
  number TEXT NOT NULL,
  price REAL NOT NULL,
  rarity TEXT NOT NULL,
  image TEXT NOT NULL,
  image_url TEXT,
  printing TEXT,
  previous_price REAL,
  price_updated_at DATETIME,
  saved_amount REAL NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS savings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amount REAL NOT NULL,
  note TEXT NOT NULL,
  -- goals.id this deposit counts toward; NULL if unassigned.
  -- No FOREIGN KEY: deleting a goal must not be blocked by its deposits.
  goal_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Cached Pokémon set list for "card name + set" search (see shared/sets.js).
CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  release_date TEXT,
  card_count INTEGER,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
