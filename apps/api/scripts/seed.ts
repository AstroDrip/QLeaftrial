import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { first,execute,transaction } from '../src/lib/db-query.js';
import { closePool } from '../src/lib/pg-pool.js';
import type { ProductRow,AdminUserRow } from '../src/lib/db-rows.js';
import { insertProduct,insertMedia } from '../src/modules/admin/admin-product.repository.js';
import { ensureCategories } from '../src/lib/category-reconciliation.js';
import { sampleProducts } from './sample-products.js';
import { assertFixtureTarget } from './fixture-target.js';

export async function seedDatabase(): Promise<void> {
  if(process.env.NODE_ENV==='production')throw new Error('Production seeding is disabled by default; use a disposable database');
  const password=adminPasswordForSeed();
  await transaction(async tx=>{
    await assertFixtureTarget(tx);
    for(const {media,...product} of sampleProducts){
      const existing=await first<ProductRow>('SELECT * FROM public."Product" WHERE slug=$1 FOR UPDATE',[product.slug],tx);
      if(!existing){
        const categories=await ensureCategories(tx);
        const categoryId=categories.get(product.slug==='aloe-vera'?'hanging-plants-succulents':'indoor-premium');
        if(!categoryId)throw new Error('Fixture category missing');
        const id=await insertProduct(tx,{...product,published:true});
        await execute('INSERT INTO public."ProductCategory" ("productId","categoryId","sortOrder") VALUES ($1,$2,10000)',[id,categoryId],tx);
        await insertMedia(tx,id,{...media,sortOrder:0});
      }else if(!await first('SELECT id FROM public."ProductMedia" WHERE "productId"=$1 LIMIT 1',[existing.id],tx)){
        await insertMedia(tx,existing.id,{...media,sortOrder:0});
      }
    }
    const email='admin@qleaves.local',name='QLeaves Development Admin';
    const admin=await first<AdminUserRow>('SELECT * FROM public."AdminUser" WHERE email=$1 FOR UPDATE',[email],tx);
    const passwordHash=admin&&await argon2.verify(admin.passwordHash,password)?admin.passwordHash:await argon2.hash(password);
    await execute('INSERT INTO public."AdminUser" (id,email,name,"passwordHash","updatedAt") VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name,"passwordHash"=EXCLUDED."passwordHash","updatedAt"=EXCLUDED."updatedAt"',[randomUUID(),email,name,passwordHash,new Date()],tx);
  });
}
function adminPasswordForSeed():string{
  const password=process.env.QLEAVES_ADMIN_SEED_PASSWORD?.trim();
  if(!password)throw new Error('QLEAVES_ADMIN_SEED_PASSWORD is required when seeding PostgreSQL');
  if(password==='taimuomar')throw new Error('QLEAVES_ADMIN_SEED_PASSWORD must not use the known local development password');
  if(password.length<12)throw new Error('QLEAVES_ADMIN_SEED_PASSWORD must contain at least 12 characters');
  return password;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{await seedDatabase();}catch{console.error('Fixture seed failed');process.exitCode=1;}finally{await closePool();}
}
