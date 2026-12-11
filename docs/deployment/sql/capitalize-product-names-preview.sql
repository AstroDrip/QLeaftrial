-- Read-only. Review every proposed change before executing the separate apply script.
SELECT id, slug, name AS current_name,
       upper(left(name, 1)) || substring(name FROM 2) AS proposed_name
FROM public."Product"
WHERE name COLLATE "C" ~ '^[a-z]'
ORDER BY name, id;
