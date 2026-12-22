import { readFileSync } from 'node:fs';
import { rows } from '../src/lib/db-query.js';
import { closePool } from '../src/lib/pg-pool.js';

// Read-only catalogue inventory for the owner-reviewed import plan.
try {
  const categories = await rows<{ id: string; slug: string; name: string; parentId: string | null }>(
    'SELECT id, slug, name, "parentId" FROM public."Category" ORDER BY name'
  );
  const products = await rows<{ id: string; name: string; category: string; priceQar: number; heightCm: number | null; published: boolean; categories: string[]; mediaCount: number }>(
    `SELECT p.id, p.name, p.category, p."priceQar", p."heightCm", p.published,
      ARRAY(SELECT c.slug FROM public."ProductCategory" pc JOIN public."Category" c ON c.id=pc."categoryId" WHERE pc."productId"=p.id) AS categories,
      (SELECT count(*)::int FROM public."ProductMedia" m WHERE m."productId"=p.id) AS "mediaCount"
      FROM public."Product" p`
  );
  const input = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { image_url: string; plant_name: string; price_qar: string; height_cm: string }[];
  const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const groups = new Map<string, typeof input>();
  for (const row of input) {
    const key = `${row.image_url.split('/')[1]}|${normalize(row.plant_name)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const plan = [...groups.values()].map(group => {
    const row = group[0];
    const matches = products.filter(p => normalize(p.name) === normalize(row.plant_name));
    return { name: row.plant_name, folder: row.image_url.split('/')[1], price: row.price_qar ? Number(row.price_qar) : 10,
      pricePlaceholder: !row.price_qar, height: row.height_cm ? Number(row.height_cm) : null,
      images: group.map(r => r.image_url), matches };
  });
  console.log(JSON.stringify({ target: ['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.DATABASE_URL!).hostname) ? 'local' : 'remote', categories, plan }, null, 2));
} finally { await closePool(); }
