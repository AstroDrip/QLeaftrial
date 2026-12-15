console.error('This release has no new database migration. Automatic production migration is disabled. Use npm run supabase:status and npm run supabase:check for read-only verification. Future SQL changes require a separately reviewed migration.');
process.exitCode=1;
