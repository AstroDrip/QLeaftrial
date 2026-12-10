-- READ ONLY. Run in the verified QLeaves project SQL Editor. No record contents.
-- SQL Editor role is not proof of the Vercel runtime role; check both separately.
BEGIN READ ONLY;
SELECT current_user AS inspection_role, session_user AS login_role;
SELECT c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
       r.rolname AS role_name,
       has_schema_privilege(r.oid,n.oid,'USAGE') AS schema_usage,
       has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS any_table_privilege,
       has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS any_column_privilege
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname='public' AND c.relkind IN ('r','p')
  AND r.rolname IN ('anon','authenticated','service_role')
ORDER BY c.relname,r.rolname;
SELECT pg_get_userbyid(d.defaclrole) AS creator, coalesce(n.nspname,'(global)') AS schema_name,
       d.defaclobjtype AS object_type, d.defaclacl::text AS default_acl
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
WHERE d.defaclnamespace=0 OR n.nspname='public'
ORDER BY 1,2,3;
SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer, r.rolname,
       has_function_privilege(r.oid,p.oid,'EXECUTE') AS can_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles r
WHERE n.nspname='public' AND r.rolname IN ('anon','authenticated')
ORDER BY 1,2,3,5;
SELECT schemaname,tablename,policyname,roles,cmd,permissive
FROM pg_policies WHERE schemaname IN ('public','storage') ORDER BY 1,2,3;
SELECT public, count(*) AS bucket_count FROM storage.buckets GROUP BY public ORDER BY public;
SELECT count(*) AS storage_object_count FROM storage.objects;
COMMIT;
