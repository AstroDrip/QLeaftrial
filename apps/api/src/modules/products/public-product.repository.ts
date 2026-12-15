import { rows, first, type DbValue } from "../../lib/db-query.js";
import type { ProductRow } from "../../lib/db-rows.js";
import { safeDbInteger } from "../../lib/pg-values.js";
import type { CategoryRelation } from "../../lib/category-hierarchy.js";

const categoryRelation = `COALESCE((SELECT jsonb_agg(jsonb_build_object('ownerPriority',pc."ownerPriority",'sortOrder',pc."sortOrder",'category',jsonb_build_object('slug',c."slug",'nameAr',c."nameAr",'parent',CASE WHEN parent."id" IS NULL THEN NULL ELSE jsonb_build_object('slug',parent."slug") END))) FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" LEFT JOIN public."Category" parent ON parent."id"=c."parentId" WHERE pc."productId"=p."id"),'[]'::jsonb) AS "categories"`;
const spaceRelation = `COALESCE((SELECT jsonb_agg(jsonb_build_object('space',s."space") ORDER BY s."space") FROM public."ProductSpace" s WHERE s."productId"=p."id"),'[]'::jsonb) AS "spaces"`;
const mediaRelation = `COALESCE((SELECT jsonb_agg(jsonb_build_object('url',m."url",'altText',m."altText",'width',m."width",'height',m."height",'purpose',m."purpose",'photoKey',m."photoKey",'catalogueCrop',m."catalogueCrop",'sortOrder',m."sortOrder") ORDER BY m."sortOrder") FROM public."ProductMedia" m WHERE m."productId"=p."id"),'[]'::jsonb) AS "media"`;
const publicFields = ["id","slug","name","nameAr","description","descriptionAr","category","categoryAr","light","lightAr","priceQar","compareAtPriceQar","featured","scientificName","searchAliases","watering","wateringAr","humidity","humidityAr","soil","soilAr","temperature","temperatureAr","careLevel","heightCm","sizeNote","sizeNoteAr","potIncluded","handlingNote","handlingNoteAr","placement","createdAt","updatedAt"] as const satisfies readonly (keyof ProductRow)[];
const projection = publicFields.map(key => `p."${key}"`).join(",") + "," + [categoryRelation,spaceRelation,mediaRelation].join(",");
export type PublicProductRecord = Pick<ProductRow, typeof publicFields[number]> & { categories: CategoryRelation[]; spaces: {space: string}[]; media: {url: string; altText: string; width: number | null; height: number | null; purpose: string | null; photoKey: string | null; catalogueCrop: string | null; sortOrder: number}[] };
export type ProductFilters = { categorySlugs?: string[]; space?: string; lights?: string[]; placements?: string[]; minHeight?: number; maxHeightExclusive?: number; minPrice?: number; maxPrice?: number; featured?: boolean; ids?: string[]; slug?: string };
const orders = { name: 'p."name" ASC,p."slug" ASC', slug: 'p."slug" ASC', "price-asc": 'p."priceQar" ASC,p."slug" ASC', "price-desc": 'p."priceQar" DESC,p."slug" ASC', featured: 'p."featured" DESC,p."createdAt" DESC,p."slug" ASC', newest: 'p."createdAt" DESC,p."slug" ASC' } as const;
export type PublicOrder = keyof typeof orders;
function conditions(f: ProductFilters) {
  const clauses = ['p."published"=true']; const values: DbValue[] = [];
  const bind = (value: DbValue) => { values.push(value); return `$${values.length}`; };
  if (f.categorySlugs !== undefined) clauses.push(`EXISTS (SELECT 1 FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" WHERE pc."productId"=p."id" AND c."slug"=ANY(${bind(f.categorySlugs)}::text[]))`);
  if (f.space !== undefined) clauses.push(`EXISTS (SELECT 1 FROM public."ProductSpace" s WHERE s."productId"=p."id" AND s."space"=${bind(f.space)})`);
  if (f.lights !== undefined) clauses.push(`p."light"=ANY(${bind(f.lights)}::text[])`);
  if (f.placements !== undefined) clauses.push(`p."placement"=ANY(${bind(f.placements)}::text[])`);
  if (f.minHeight !== undefined) clauses.push(`p."heightCm">=${bind(f.minHeight)}`);
  if (f.maxHeightExclusive !== undefined) clauses.push(`p."heightCm"<${bind(f.maxHeightExclusive)}`);
  if (f.minPrice !== undefined) clauses.push(`p."priceQar">=${bind(f.minPrice)}`);
  if (f.maxPrice !== undefined) clauses.push(`p."priceQar"<=${bind(f.maxPrice)}`);
  if (f.featured !== undefined) clauses.push(`p."featured"=${bind(f.featured)}`);
  if (f.ids !== undefined) clauses.push(`p."id"=ANY(${bind(f.ids)}::text[])`);
  if (f.slug !== undefined) clauses.push(`p."slug"=${bind(f.slug)}`);
  return { sql: clauses.join(" AND "), values, bind };
}
export async function readPublicProducts(filters: ProductFilters = {}, order: PublicOrder = "name", page?: {offset: number; limit: number}): Promise<PublicProductRecord[]> {
  const f = conditions(filters);
  const pagination = page ? ` LIMIT ${f.bind(page.limit)} OFFSET ${f.bind(page.offset)}` : "";
  return rows<PublicProductRecord>(`SELECT ${projection} FROM public."Product" p WHERE ${f.sql} ORDER BY ${orders[order]}${pagination}`, f.values);
}
export async function countPublicProducts(filters: ProductFilters): Promise<number> {
  const f = conditions(filters);
  const value = await first<{count: string}>(`SELECT count(*) AS count FROM public."Product" p WHERE ${f.sql}`, f.values);
  return safeDbInteger(value?.count ?? 0);
}
export async function publicPlacements(filters: ProductFilters) {
  const f = conditions(filters);
  return rows<{id: string; categories: CategoryRelation[]}>(`SELECT p."id",${categoryRelation} FROM public."Product" p WHERE ${f.sql}`, f.values);
}
export async function publicIds(filters: ProductFilters) {
  const f = conditions(filters);
  return rows<{id:string}>(`SELECT p."id" FROM public."Product" p WHERE ${f.sql}`, f.values);
}
export function categoryOrderRows() { return rows<{slug:string;sortOrder:number}>('SELECT "slug","sortOrder" FROM public."Category"'); }
export function publicLightRows() { return rows<{light:string|null}>('SELECT DISTINCT "light" FROM public."Product" WHERE "published"=true'); }
export function publicFilterRows() { return rows<Pick<ProductRow,"light"|"lightAr"|"placement"|"heightCm"> & {categories:CategoryRelation[]}>(`SELECT p."light",p."lightAr",p."placement",p."heightCm",${categoryRelation} FROM public."Product" p WHERE p."published"=true`); }
export function publicSearchRows() { return rows<Pick<ProductRow,"id"|"name"|"nameAr"|"scientificName"|"searchAliases"|"category"|"categoryAr"|"description"|"descriptionAr"|"slug"> & {categories:CategoryRelation[]}>(`SELECT p."id",p."name",p."nameAr",p."scientificName",p."searchAliases",p."category",p."categoryAr",p."description",p."descriptionAr",p."slug",${categoryRelation} FROM public."Product" p WHERE p."published"=true`); }
export async function publicSearchVersion() {
  const value = await first<{count:string; productUpdated:Date|null; taxonomyUpdated:Date|null}>(`SELECT count(*) AS count,max("updatedAt") AS "productUpdated",(SELECT max("updatedAt") FROM public."Category") AS "taxonomyUpdated" FROM public."Product" WHERE "published"=true`);
  return `${value?.count ?? 0}:${value?.productUpdated?.getTime() ?? 0}:${value?.taxonomyUpdated?.getTime() ?? 0}`;
}
export async function catalogueUpdatedAt() {
  const row = await first<{latest:Date|null}>(`SELECT greatest((SELECT max("updatedAt") FROM public."Category"),(SELECT max("updatedAt") FROM public."Product" WHERE "published"),(SELECT max(m."updatedAt") FROM public."ProductMedia" m JOIN public."Product" p ON p."id"=m."productId" WHERE p."published")) AS latest`);
  return row?.latest ?? new Date(0);
}
