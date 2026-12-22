import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { rows, execute, transaction } from '../src/lib/db-query.js';
import { closePool } from '../src/lib/pg-pool.js';
import { isCommitUncertain } from '../src/lib/pg-transaction.js';
import { insertProduct, insertMedia, updateProduct } from '../src/modules/admin/admin-product.repository.js';
import { storeProductImage } from '../src/modules/admin/product-image-storage.js';

type Input = { image_url: string; plant_name: string; price_qar: string; height_cm: string };
type Variant = { purpose: string; file: string; width: number; height: number };
type Photo = { source: string; variants: Variant[] };
type Category = { id: string; slug: string; name: string; nameAr: string | null; parentId: string | null };
type Product = { id: string; name: string; priceQar: number; heightCm: number | null; categories: string[]; mediaCount: number; updatedAt: Date };
const mapping: Record<string, string> = { indoor:'indoor', 'gift-plants':'gift-plants', 'hanging-and-succulents':'hanging-plants-succulents', orchids:'indoor', outdoor:'outdoor', 'rare-and-exotic':'rare-exotic-plants' };
const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const base = (s: string) => normalize(s.replace(/\([^)]*\)/g, '').replace(/\b\d+\s*cm\b/gi, ''));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const json = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T;
const [directory, mode, output] = process.argv.slice(2);
if (!directory || !['dry-run','apply'].includes(mode) || !output) throw new Error('Usage: directory dry-run|apply report-path');
const input = json<Input[]>(join(directory, 'import-input.json'));
const photos = new Map(json<Photo[]>(join(directory, 'import-images', 'manifest.json')).map(p => [p.source, p]));
const groups = new Map<string, Input[]>();
for (const row of input) {
  const folder = row.image_url.split('/')[1];
  if (!mapping[folder] || !photos.has(row.image_url)) throw new Error('Unknown folder or missing image');
  const key = `${folder}|${normalize(row.plant_name)}`;
  groups.set(key, [...(groups.get(key) ?? []), row]);
}
const held = /^(Bignonia Radicans|Monstera Obliqua|Schefflera Gold\b|Red Anthurium\b|Calathea Orbifolia\b|String of Pearls\b|Hoya Carnosa (?:Crimson|Krimson) Queen\b|Bougainvillea$)/i;
async function inventory() {
  const categories = await rows<Category>('SELECT id,slug,name,"nameAr","parentId" FROM public."Category" WHERE "isActive"=true');
  const products = await rows<Product>(`SELECT p.id,p.name,p."priceQar",p."heightCm",p."updatedAt",
    ARRAY(SELECT c.slug FROM public."ProductCategory" pc JOIN public."Category" c ON c.id=pc."categoryId" WHERE pc."productId"=p.id) AS categories,
    (SELECT count(*)::int FROM public."ProductMedia" m WHERE m."productId"=p.id) AS "mediaCount" FROM public."Product" p`);
  return { categories, products };
}
function decide(group: Input[], data: Awaited<ReturnType<typeof inventory>>) {
  const row = group[0], folder = row.image_url.split('/')[1], slug = mapping[folder];
  const category = data.categories.find(c => c.slug === slug);
  const exact = data.products.filter(p => normalize(p.name) === normalize(row.plant_name));
  const same = exact.filter(p => p.categories.includes(slug));
  const similar = data.products.filter(p => {
    const a = base(p.name), b = base(row.plant_name);
    return normalize(p.name) !== normalize(row.plant_name) && a.length >= 5 && b.length >= 5 &&
      (a === b || (Math.min(a.length,b.length) >= 10 && (a.startsWith(b) || b.startsWith(a))));
  });
  const price = row.price_qar ? Number(row.price_qar) : 10, height = row.height_cm ? Number(row.height_cm) : null;
  if (!Number.isSafeInteger(price) || price < 1 || (height !== null && (!Number.isSafeInteger(height) || height < 1))) throw new Error('Invalid price or height');
  const result = { name: row.plant_name, folder, category: slug, price, placeholder: !row.price_qar, height,
    sources: group.map(r => r.image_url).sort((a,b) => a.localeCompare(b, 'en', { numeric:true })),
    matches: [...exact, ...similar].map(p => ({ id:p.id, name:p.name, categories:p.categories, price:p.priceQar, height:p.heightCm })),
    action: 'hold', reason: '' };
  if (!category) result.reason = 'Missing active category';
  else if (held.test(row.plant_name)) result.reason = 'Client confirmation requested';
  else if (same.length > 1 || (!same.length && (exact.length || similar.length)) || (same.length && similar.length)) result.reason = 'Possible existing variant or cross-category match';
  else if (same.length) {
    const p = same[0];
    if ((!result.placeholder && p.priceQar !== price) || (height !== null && p.heightCm !== null && p.heightCm !== height)) result.reason = 'Existing price or height differs';
    else if (!p.mediaCount || (height !== null && p.heightCm === null)) { result.action = 'update'; result.reason = 'Fill missing fields only'; }
    else { result.action = 'unchanged'; result.reason = 'Existing data and photos preserved'; }
  } else { result.action = 'create'; result.reason = 'New unpublished draft'; }
  return { ...result, existing: same[0], categoryRecord: category };
}

try {
  const data = await inventory();
  const plan = [...groups.values()].map(g => decide(g, data));
  const report = { mode, target: ['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.DATABASE_URL!).hostname) ? 'local' : 'remote', plan };
  writeFileSync(output, JSON.stringify(report, null, 2));
  if (mode === 'apply') {
    const journal = output + '.journal.jsonl';
    for (const [index, group] of [...groups.values()].entries()) {
      const decision = plan[index];
      if (!['create','update'].includes(decision.action)) continue;
      const uploaded: { url:string; purpose:string; width:number; height:number; photoKey:string }[] = [];
      try {
        if (!decision.existing?.mediaCount) {
          for (const source of decision.sources.slice(0,3)) {
            const photo = photos.get(source)!;
            const photoKey = hash(source + '|' + decision.category);
            for (const v of photo.variants) {
              const bytes = readFileSync(v.file);
              const stored = await storeProductImage('data:image/jpeg;base64,' + bytes.toString('base64'), 'client-' + hash(decision.category + '|' + decision.name).slice(0,20));
              uploaded.push({ url:stored.url, purpose:v.purpose, width:v.width, height:v.height, photoKey });
              appendFileSync(journal, JSON.stringify({ event:'stored', name:decision.name, url:stored.url }) + '\n');
            }
          }
        }
        const id = await transaction(async tx => {
          const current = decide(group, { categories:await rows<Category>('SELECT id,slug,name,"nameAr","parentId" FROM public."Category" WHERE "isActive"=true', [], tx),
            products:await rows<Product>(`SELECT p.id,p.name,p."priceQar",p."heightCm",p."updatedAt", ARRAY(SELECT c.slug FROM public."ProductCategory" pc JOIN public."Category" c ON c.id=pc."categoryId" WHERE pc."productId"=p.id) AS categories, (SELECT count(*)::int FROM public."ProductMedia" m WHERE m."productId"=p.id) AS "mediaCount" FROM public."Product" p`, [], tx) });
          if (current.action !== decision.action || current.existing?.id !== decision.existing?.id) throw new Error('Catalogue changed since plan');
          let id: string;
          if (current.existing) {
            const locked = await rows<{id:string;updatedAt:Date}>('SELECT id,"updatedAt" FROM public."Product" WHERE id=$1 FOR UPDATE', [current.existing.id], tx);
            if (!locked.length || +new Date(locked[0].updatedAt) !== +new Date(decision.existing!.updatedAt)) throw new Error('Product changed since plan');
            id = current.existing.id;
            if (decision.height !== null && current.existing.heightCm === null) await updateProduct(tx, id, { heightCm:decision.height });
          } else {
            const key = hash(decision.category + '|' + normalize(decision.name)).slice(0,20);
            id = await insertProduct(tx, { slug:normalize(decision.name).replace(/[^a-z0-9]/g,'').slice(0,45) + '-' + key,
              sku:'QLCLIENT-' + key, name:decision.name, description:'', category:current.categoryRecord!.name,
              categoryAr:current.categoryRecord!.nameAr, priceQar:decision.price, heightCm:decision.height, published:false });
            await execute('INSERT INTO public."ProductCategory" ("productId","categoryId") VALUES ($1,$2)', [id,current.categoryRecord!.id], tx);
          }
          for (const [sortOrder, photo] of uploaded.entries()) await insertMedia(tx,id,{...photo,altText:decision.name,sortOrder});
          return id;
        });
        appendFileSync(journal, JSON.stringify({ event:'applied', id, name:decision.name, category:decision.category, action:decision.action }) + '\n');
      } catch (error) {
        appendFileSync(journal, JSON.stringify({ event:isCommitUncertain(error) ? 'commit-uncertain' : 'failed', name:decision.name, error:error instanceof Error ? error.message : 'Unknown error' }) + '\n');
        if (isCommitUncertain(error)) throw error;
      }
    }
  }
  console.log(JSON.stringify({ mode, target:report.target, counts: Object.fromEntries(['create','update','unchanged','hold'].map(a => [a,plan.filter(p => p.action === a).length])), report:output }));
} finally { await closePool(); }
