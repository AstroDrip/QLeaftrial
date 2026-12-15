console.error('Automatic production migration is disabled. Use npm run supabase:status and npm run supabase:check for read-only verification. Apply reviewed SQL only after verified backups, a safe release plan and explicit authorization.');
process.exitCode=1;
