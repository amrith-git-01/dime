-- Review R-22 (docs/audit/review-welcome-onboarding.md): a Google ID token signs in once.
-- The sign-in library cannot put a server nonce into the token, so replay is stopped on the server instead: the
-- SHA-256 of every accepted token is kept until the token expires, and a second use is refused. Rows are deleted
-- by the hourly purge once expired. Additive only.
CREATE TABLE used_google_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);
CREATE INDEX used_google_tokens_expires_idx ON used_google_tokens (expires_at);
