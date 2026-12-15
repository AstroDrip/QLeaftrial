import { randomUUID } from "node:crypto";
import { rows,first,execute,type DbValue } from "../../lib/db-query.js";
import type { ProductRow } from "../../lib/db-rows.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { getPool } from "../../lib/pg-pool.js";
import type { MediaRecord } from "./admin-product-photos.service.js";

export type AdminProductRecord = ProductRow & {categories:{category:{slug:string};ownerPriority:boolean;sortOrder:number}[];media:MediaRecord[]};
const categoryProjection=`COALESCE((SELECT jsonb_agg(jsonb_build_object('category',jsonb_build_object('slug',c."slug"),'ownerPriority',pc."ownerPriority",'sortOrder',pc."sortOrder")) FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" WHERE pc."productId"=p."id"),'[]'::jsonb) AS categories`;
export const mediaColumns='"id","url","altText","width","height","purpose","sortOrder","photoKey","contentHash","catalogueCrop"';
const mediaProjection=`COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m."sortOrder") FROM (SELECT ${mediaColumns} FROM public."ProductMedia" WHERE "productId"=p."id" ORDER BY "sortOrder" LIMIT 12) m),'[]'::jsonb) AS media`;
export const adminProjection=`p.*,${categoryProjection},${mediaProjection}`;
export async function readAdminProduct(id:string,tx:QueryExecutor=getPool(),lock=false):Promise<AdminProductRecord|null>{
  if(lock&&!await first('SELECT "id" FROM public."Product" WHERE "id"=$1 FOR UPDATE',[id],tx))return null;
  return first<AdminProductRecord>(`SELECT ${adminProjection} FROM public."Product" p WHERE p."id"=$1`,[id],tx);
}
export const editableProductFields=["priceQar","costPrice","published","name","description","category","light","nameAr","descriptionAr","categoryAr","lightAr","compareAtPriceQar","featured","scientificName","watering","wateringAr","humidity","humidityAr","soil","soilAr","temperature","temperatureAr","careLevel","heightCm","sizeNote","sizeNoteAr","potIncluded","handlingNote","handlingNoteAr","placement","needsReview","reviewNote","searchAliases"] as const satisfies readonly (keyof ProductRow)[];
export type ProductPatch=Partial<Pick<ProductRow,typeof editableProductFields[number]>>;
export async function updateProduct(tx:QueryExecutor,id:string,patch:ProductPatch){
  const keys=editableProductFields.filter(k=>patch[k]!==undefined);
  if(!keys.length)return;
  const values:DbValue[]=keys.map(k=>patch[k]!);const sets=keys.map((k,i)=>`"${k}"=$${i+1}`);values.push(new Date(),id);
  const count=await execute(`UPDATE public."Product" SET ${sets.join(",")},"updatedAt"=$${values.length-1} WHERE "id"=$${values.length}`,values,tx);
  if(count!==1)throw new Error("Locked product update lost");
}
export async function insertProduct(tx:QueryExecutor,data:ProductPatch & Pick<ProductRow,"slug"|"sku"|"name"|"description"|"category"|"priceQar"|"costPrice"|"published">):Promise<string>{
  const id=randomUUID(),keys=editableProductFields.filter(k=>data[k]!==undefined);
  const values:DbValue[]=[id,data.slug,data.sku,new Date(),...keys.map(k=>data[k]!)];
  await execute(`INSERT INTO public."Product" ("id","slug","sku","updatedAt",${keys.map(k=>`"${k}"`).join(",")}) VALUES (${values.map((_,i)=>`$${i+1}`).join(",")})`,values,tx);
  return id;
}
export type NewMedia={url:string;altText:string;sortOrder:number;width?:number;height?:number;purpose?:string;photoKey?:string;contentHash?:string;catalogueCrop?:string};
export async function insertMedia(tx:QueryExecutor,productId:string,media:NewMedia){
  await execute('INSERT INTO public."ProductMedia" ("id","productId","url","altText","sortOrder","width","height","purpose","photoKey","contentHash","catalogueCrop","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[randomUUID(),productId,media.url,media.altText,media.sortOrder,media.width??null,media.height??null,media.purpose??null,media.photoKey??null,media.contentHash??null,media.catalogueCrop??null,new Date()],tx);
}
export async function touchProduct(tx:QueryExecutor,id:string){await execute('UPDATE public."Product" SET "updatedAt"=$1 WHERE "id"=$2',[new Date(),id],tx);}
