-- 0001's repair missed goals whose card_id was stored as a decimal row id
-- ("15.0" rather than "15"). Match those by numeric value and name.
--   npx wrangler d1 execute pack-math-db --remote --file migrations/0002_fix_goal_card_ids.sql

UPDATE goals
SET card_id = (
  SELECT w.card_id FROM wishlist w
  WHERE w.id = CAST(goals.card_id AS INTEGER) AND w.name = goals.name
)
WHERE card_id GLOB '*.0'
  AND EXISTS (
    SELECT 1 FROM wishlist w
    WHERE w.id = CAST(goals.card_id AS INTEGER) AND w.name = goals.name
  );
