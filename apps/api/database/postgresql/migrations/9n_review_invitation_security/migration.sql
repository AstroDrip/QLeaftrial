-- Keep guest-review invitation secrets private from Supabase Data API roles.
ALTER TABLE public."ReviewInvitation"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."ReviewInvitation"
  NO FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES
  ON TABLE public."ReviewInvitation"
  FROM PUBLIC, anon, authenticated;
