import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDisposablePostgres } from './disposable-postgres.js';
// Fresh, private local demo; never load credentials from a production .env.
const cluster=await startDisposablePostgres('qleaves_dev',54379);
const password=`local-${randomBytes(12).toString('hex')}`;
const root=fileURLToPath(new URL('../../..',import.meta.url));
Object.assign(process.env,{NODE_ENV:'development',VERCEL:'',QLEAVES_DATABASE_PROVIDER:'postgresql',QLEAVES_STORAGE_MODE:'local',DATABASE_URL:cluster.url,DIRECT_URL:cluster.url,QLEAVES_DISPOSABLE_DATA_DIR:cluster.identity.dataDirectory,QLEAVES_ADMIN_SEED_PASSWORD:password,QLEAVES_DATABASE_CA:'',DB_POOL_MAX:'3',PORT:'3000',PUBLIC_SITE_URL:'',ALLOWED_ORIGINS:'',RATE_LIMIT_SALT:randomBytes(32).toString('hex'),SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',EMAIL_PROVIDER_API_KEY:'',ORDER_NOTIFICATION_EMAIL:'',EMAIL_FROM:'',GOOGLE_SHEETS_ID:'',GOOGLE_SERVICE_ACCOUNT_EMAIL:'',GOOGLE_PRIVATE_KEY:'',CRON_SECRET:'',FAWRAN_RECIPIENT_NAME:'',FAWRAN_RECIPIENT_IDENTIFIER:''});
let stopping=false;
try{
 const {seedDatabase}=await import('./seed.js');await seedDatabase();
 const {importCatalog}=await import('./import-catalog.js');await importCatalog();
 const {closePool}=await import('../src/lib/pg-pool.js');await closePool();
 console.log('Disposable local admin password: '+password+' (local demo only; lost when this process stops).');
 const npm=process.env.npm_execpath;if(!npm)throw new Error('Start using npm run setup');
 const child=spawn(process.execPath,[npm,'run','dev'],{cwd:root,env:process.env,stdio:'inherit'});
 const stop=()=>{if(!stopping){stopping=true;child.kill();}};
 process.on('SIGINT',stop);process.on('SIGTERM',stop);
 await new Promise<void>((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>{if(!stopping&&code)reject(new Error('Local dev process failed'));else resolve();});});
}finally{const {closePool}=await import('../src/lib/pg-pool.js');await closePool();await cluster.close();}
