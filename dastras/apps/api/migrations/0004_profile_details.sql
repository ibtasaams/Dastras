-- Smart onboarding: richer sign-up profile (age gate, interests, languages, Tasker availability).
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth date;
ALTER TABLE users ADD COLUMN IF NOT EXISTS interests text[] NOT NULL DEFAULT '{}';      -- category slugs
ALTER TABLE users ADD COLUMN IF NOT EXISTS languages text[] NOT NULL DEFAULT '{}';      -- spoken
ALTER TABLE tasker_profiles ADD COLUMN IF NOT EXISTS experience_years smallint
  CHECK (experience_years BETWEEN 0 AND 60);
ALTER TABLE tasker_profiles ADD COLUMN IF NOT EXISTS availability text[] NOT NULL DEFAULT '{}';  -- Mon..Sun
