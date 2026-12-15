import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import { rows } from '../src/lib/db-query.js';
// Historical schema is a static specification only, not a client generator.
const schema=readFileSync(new URL('../prisma/postgresql/schema.prisma',import.meta.url),'utf8');
describe('PostgreSQL historical schema contract',()=>{
 it('retains historical columns and enums except the explicitly retired product fields',async()=>{
   const actual=await rows<{table_name:string;column_name:string}>(`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND table_name<>'_prisma_migrations'`);
   const expected:string[]=[];const models=[...schema.matchAll(/^model\s+(\w+)\s+\{([\s\S]*?)^\}/gm)];
   const names=new Set(models.map(m=>m[1]));
   for(const [,name,body] of models)for(const line of body.split('\n')){const field=line.trim().match(/^(\w+)\s+(\w+)/);if(field&&!names.has(field[2]))expected.push(`${name}.${field[1]}`);}
   const retired=new Set(['Product.compareAtPriceQar','Product.costPrice','Product.placement','Product.potIncluded','ProductSpace.productId','ProductSpace.space']);
   expect(actual.map(r=>`${r.table_name}.${r.column_name}`).sort()).toEqual(expected.filter(field=>!retired.has(field)).sort());
   const enums=await rows<{name:string;label:string}>(`SELECT t.typname AS name,e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' ORDER BY t.typname,e.enumsortorder`);
   const expectedEnums=[...schema.matchAll(/^enum\s+(\w+)\s+\{([\s\S]*?)^\}/gm)].flatMap(([,name,body])=>body.split('\n').map(l=>l.trim()).filter(l=>/^\w+$/.test(l)).map(label=>({name,label}))).sort((a,b)=>a.name.localeCompare(b.name));
   expect(enums).toEqual(expectedEnums);
 });
});
