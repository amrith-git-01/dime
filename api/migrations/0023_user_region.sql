-- WS3 Setup screen (docs/audit/ws3-proposal-01-onboarding.md). Additive and nullable only: no table rebuilds.
--
-- Where the user is, for formatting: ISO 3166-1 alpha-2 country and a BCP 47 locale (the time zone stays in
-- user_settings.timezone). Set by PUT /me/profile. Existing accounts were all created for India, so they start there.
ALTER TABLE users ADD COLUMN country TEXT;
ALTER TABLE users ADD COLUMN locale TEXT;
UPDATE users SET country = 'IN', locale = 'en-IN';
