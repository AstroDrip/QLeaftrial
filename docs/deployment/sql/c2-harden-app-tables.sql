-- MANUAL PRODUCTION CHANGE. DO NOT run before following PROJECT_RECORD.md.
-- Requires confirmed owner-role backend (postgres), secured Data API, schema/grant
-- backup and maintenance control. Never run automatically from a migration/build.
-- This is project-specific hardening; it intentionally leaves storage/auth schemas,
-- service_role grants, functions and schema history outside the public application ledger.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $hardening$
DECLARE
  retained constant text[] := ARRAY['AdminAuditLog','AdminUser','BlogArticle','BlogImage','Category','NotificationOutbox','Order','OrderDeliveryLocation','OrderItem','Product','ProductCategory','ProductMedia','RateLimitBucket','Review','Session','StoreSettings','qleaves_schema_migrations'];
  legacy constant text[] := ARRAY['Inventory','InventoryMovement'];
  actual text[];
  expected text[];
  t text;
  cols text;
  r text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Expected verified postgres table-owner role; stop and review';
  END IF;
  SELECT array_agg(c.relname::text ORDER BY c.relname::text COLLATE "C") INTO actual
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p');
  IF actual IS NULL THEN RAISE EXCEPTION 'No application tables found'; END IF;
  expected := retained;
  IF 'ReviewInvitation' = ANY(actual) THEN expected := expected || ARRAY['ReviewInvitation']; END IF;
  IF 'OrderReviewInvitation' = ANY(actual) THEN expected := expected || ARRAY['OrderReviewInvitation']; END IF;
  IF 'ReviewProduct' = ANY(actual) THEN expected := expected || ARRAY['ReviewProduct']; END IF;
  IF 'CareTemplate' = ANY(actual) THEN expected := expected || ARRAY['CareTemplate']; END IF;
  IF actual @> legacy THEN expected := expected || legacy; END IF;
  IF NOT (actual @> expected AND expected @> actual AND cardinality(actual)=cardinality(expected)) THEN
    RAISE EXCEPTION 'Unexpected public table set; stop and review';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND c.relname::text=ANY(expected)
             AND (pg_get_userbyid(c.relowner)<>'postgres' OR c.relforcerowsecurity OR c.relkind<>'r')) THEN
    RAISE EXCEPTION 'Unexpected ownership, forced RLS or table kind; stop and review';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename::text=ANY(expected)) THEN
    RAISE EXCEPTION 'Existing application policy found; stop and review';
  END IF;
  -- Stable ordering and short lock timeout; any error rolls back all changes.
  FOREACH t IN ARRAY actual LOOP
    EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE',t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',t);
    SELECT string_agg(format('%I',a.attname),', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',t))
      AND a.attnum>0 AND NOT a.attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated',cols,t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_table_privilege(r,format('public.%I',t),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r,format('public.%I',t),'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Residual privileges on % for %; stop and inspect role inheritance',t,r;
      END IF;
    END LOOP;
  END LOOP;
END
$hardening$;
-- The owner-specific, schema-local defaults do not override global grants or
-- defaults owned by Supabase-managed roles. Audit those separately; no broad
-- global function EXECUTE revoke (could disrupt Storage/Auth helpers).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
COMMIT;
-- Re-run c2-inspect-access.sql and live acceptance. Data API remains OFF.
