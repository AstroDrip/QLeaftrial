import { rows, first, execute, type DbValue } from './db-query.js';
import type { QueryExecutor } from './pg-transaction.js';
import type { ProductRow, ProductMediaRow, ProductCategoryRow } from './db-rows.js';
import { CONTENT_FIELDS } from './prepared-content.js';
import { editableProductFields } from '../modules/admin/admin-product.repository.js';

const productKeys = new Set<string>(['id','slug','sku','updatedAt',...editableProductFields]);
const contentKeys = new Set<string>([...CONTENT_FIELDS,'name','scientificName','searchAliases','reviewNote','needsReview','slug','category','categoryAr','nameAr','lightAr','placement']);
const categoryKeys = new Set(['productId','sortOrder','ownerPriority','reviewRequired','reviewNote']);
const mediaKeys = new Set(['id','productId','altText','updatedAt']);
function value(v: unknown): DbValue {
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || v instanceof Date) return v;
  throw new Error('Invalid content value');
}
function columns(data: Record<string, unknown>, allowed: Set<string>, values: DbValue[], predicate: boolean) {
  return Object.entries(data).filter(([,v])=>v!==undefined).map(([key,v])=>{
    if(!allowed.has(key)) throw new Error('Unexpected content field');
    values.push(value(v));
    return `"${key}" ${predicate?'IS NOT DISTINCT FROM':'='} $${values.length}`;
  });
}
export function contentProducts(tx: QueryExecutor, ids?: readonly string[]) {
  return rows<ProductRow>(`SELECT * FROM public."Product"${ids?' WHERE "id"=ANY($1::text[])':''} ORDER BY "id"`, ids?[ids]:[],tx);
}
export function contentProduct(tx: QueryExecutor, id: string) { return first<ProductRow>('SELECT * FROM public."Product" WHERE "id"=$1',[id],tx); }
export async function requireContentProduct(tx: QueryExecutor,id:string){ const p=await contentProduct(tx,id);if(!p)throw new Error('Content product missing');return p; }
export async function contentCategory(tx:QueryExecutor,id:string){
  return first<Pick<ProductCategoryRow,'sortOrder'|'ownerPriority'|'reviewRequired'|'reviewNote'>&{category:{slug:string}}>('SELECT json_build_object(\'slug\', c."slug") AS category, pc."sortOrder",pc."ownerPriority",pc."reviewRequired",pc."reviewNote" FROM public."ProductCategory" pc JOIN public."Category" c ON c.id=pc."categoryId" WHERE pc."productId"=$1',[id],tx);
}
export async function standardDieffenbachia(tx:QueryExecutor){ const p=await first<ProductRow>('SELECT * FROM public."Product" WHERE "slug"=$1',['dieffenbachia'],tx); if(!p)return null;const c=await contentCategory(tx,p.id);return {categories:c?[c]:[]}; }
export function contentMedia(tx:QueryExecutor,id:string){return first<ProductMediaRow>('SELECT * FROM public."ProductMedia" WHERE id=$1',[id],tx);}
export async function requireContentMedia(tx:QueryExecutor,id:string){const m=await contentMedia(tx,id);if(!m)throw new Error('Content media missing');return m;}
// Compare every recorded field, including NULL and UTC timestamps, atomically at write time.
export async function compareUpdateProduct(tx:QueryExecutor,expected:Record<string,unknown>,patch:Record<string,unknown>){
  if(typeof expected.id!=='string')throw new Error('Product identity required');
  const values:DbValue[]=[];const set=columns({...patch,updatedAt:new Date()},new Set([...contentKeys,'updatedAt']),values,false);
  const where=columns(expected,productKeys,values,true);
  return {count:await execute(`UPDATE public."Product" SET ${set.join(',')} WHERE ${where.join(' AND ')}`,values,tx)};
}
export async function compareUpdateCategory(tx:QueryExecutor,expected:Record<string,unknown>,patch:Record<string,unknown>){
  const {category,...fields}=expected;const slug=(category as {slug?:unknown})?.slug;
  if(typeof fields.productId!=='string'||typeof slug!=='string')throw new Error('Category identity required');
  const values:DbValue[]=[];const set=columns(patch,new Set(['sortOrder','reviewNote']),values,false);const where=columns(fields,categoryKeys,values,true);values.push(slug);
  return {count:await execute(`UPDATE public."ProductCategory" SET ${set.join(',')} WHERE ${where.join(' AND ')} AND "categoryId"=(SELECT id FROM public."Category" WHERE slug=$${values.length})`,values,tx)};
}
export async function compareUpdateMedia(tx:QueryExecutor,expected:Record<string,unknown>,patch:Record<string,unknown>){
  if(typeof expected.id!=='string'||typeof expected.productId!=='string')throw new Error('Media identity required');
  const values:DbValue[]=[];const set=columns({...patch,updatedAt:new Date()},new Set(['altText','updatedAt']),values,false);const where=columns(expected,mediaKeys,values,true);
  return {count:await execute(`UPDATE public."ProductMedia" SET ${set.join(',')} WHERE ${where.join(' AND ')}`,values,tx)};
}
