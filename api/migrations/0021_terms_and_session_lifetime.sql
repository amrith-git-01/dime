-- Review R-03 / R-24 (docs/audit/review-welcome-onboarding.md). Additive and nullable only: no table rebuilds.
--
-- 1. Consent record. Sent by the app with POST /auth/google (the latest acceptance wins on every sign-in that sends them).
--    terms_accepted_at is an ISO-8601 UTC string, like every other timestamp column.
ALTER TABLE users ADD COLUMN terms_version TEXT;
ALTER TABLE users ADD COLUMN privacy_version TEXT;
ALTER TABLE users ADD COLUMN terms_accepted_at TEXT;

-- 2. Absolute refresh-family lifetime (180 days from the family's first issue). Every row of a family carries the
--    same value forward on rotation. Existing rows start at the earliest row still kept for their family.
ALTER TABLE auth_sessions ADD COLUMN family_started_at TEXT;
UPDATE auth_sessions SET family_started_at = (
  SELECT MIN(s.created_at) FROM auth_sessions s WHERE s.family_id = auth_sessions.family_id
);
