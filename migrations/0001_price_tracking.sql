-- Price tracking for the daily refresh. Run once against the live database:
--   npx wrangler d1 execute pack-math-db --remote --file migrations/0001_price_tracking.sql

ALTER TABLE wishlist ADD COLUMN printing TEXT;
ALTER TABLE wishlist ADD COLUMN previous_price REAL;
ALTER TABLE wishlist ADD COLUMN price_updated_at DATETIME;

ALTER TABLE goals ADD COLUMN printing TEXT;
ALTER TABLE goals ADD COLUMN previous_price REAL;
ALTER TABLE goals ADD COLUMN price_updated_at DATETIME;

-- Goals created from a reloaded wishlist stored the wishlist row id as
-- card_id instead of the tcgapi card id. Repair them so they can be re-priced.
UPDATE goals
SET card_id = (
  SELECT w.card_id FROM wishlist w
  WHERE CAST(w.id AS TEXT) = goals.card_id AND w.name = goals.name
)
WHERE EXISTS (
  SELECT 1 FROM wishlist w
  WHERE CAST(w.id AS TEXT) = goals.card_id AND w.name = goals.name
);
