-- The hourly maturing sweep (transactions/maturing.ts) re-checks budget alerts when a scheduled row's day arrives. Instead of
-- scanning live rows by date, every write marks the rows that are scheduled (dated after the user's local today): matures_pending
-- is 1 while a row is scheduled and not yet swept, and the sweep clears it for the rows it handled. The partial index holds only
-- those rows, so the sweep reads a handful of entries however large the table is.
ALTER TABLE transactions ADD COLUMN matures_pending INTEGER NOT NULL DEFAULT 0 CHECK (matures_pending IN (0, 1));

CREATE INDEX IF NOT EXISTS transactions_matures_pending_idx ON transactions (local_date) WHERE matures_pending = 1 AND deleted_at IS NULL;

-- Rows already scheduled: dated after today (UTC; the sweep re-checks each user's own timezone before acting).
UPDATE transactions SET matures_pending = 1 WHERE deleted_at IS NULL AND local_date > date('now');
