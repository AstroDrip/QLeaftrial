-- Operator-only data correction. Take a verified backup and review the preview first.
-- Changes only the first lowercase ASCII letter of Product.name and updatedAt.
-- Existing slugs, SKUs, prices, Arabic names, descriptions, media, order snapshots are untouched.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '30s';
WITH candidates AS MATERIALIZED (
  SELECT id, slug, name AS old_name, upper(left(name, 1)) || substring(name FROM 2) AS new_name
  FROM public."Product" WHERE name COLLATE "C" ~ '^[a-z]' FOR UPDATE
), changed AS (
  UPDATE public."Product" p SET name = c.new_name, "updatedAt" = now()
  FROM candidates c WHERE p.id = c.id AND p.name = c.old_name
  RETURNING p.id, p.slug, c.old_name, p.name AS new_name
)
INSERT INTO public."AdminAuditLog" (id, "adminName", action, detail, "createdAt")
SELECT gen_random_uuid()::text, 'Operator (capitalization correction)', 'product.name.capitalize',
       json_build_object('productId', id, 'slug', slug, 'from', old_name, 'to', new_name)::text, now()
FROM changed
RETURNING detail;
COMMIT;
