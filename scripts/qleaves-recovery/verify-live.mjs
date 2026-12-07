// Public GET/HEAD checks only: never submits orders, credentials or payments.
import fs from 'node:fs';
const base = 'https://qleaves.qa';
const get = async route => {
  const response = await fetch(base + route, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!response.ok) throw new Error(`${route}: HTTP ${response.status}`);
  return response.json();
};
const catalogue = await get('/api/v1/catalogue');
if (catalogue.productCount !== 123 || catalogue.products.length !== 123) throw new Error('Published catalogue count mismatch');
if (catalogue.products.some(p => p.stock !== 0 || p.inStock)) throw new Error('Restored catalogue incorrectly claims available stock');
const pages = [];
for (let page = 1; ; page++) {
  const result = await get(`/api/v1/products?page=${page}&sort=owner&lang=en`);
  if (result.totalItems !== 123) throw new Error('Pagination count changed');
  pages.push(...result.items);
  if (pages.length >= result.totalItems) break;
  if (!result.items.length || page > 10) throw new Error('Pagination did not progress');
}
if (new Set(pages.map(p => p.id)).size !== 123) throw new Error('Duplicate or missing pagination IDs');
const categories = {};
for (const slug of ['indoor','outdoor','garden-materials','indoor-premium','office-plants','gift-plants','hanging-plants-succulents','outdoor-flowering-plants','jasmine-varieties-climbers','trees','fruits-herbs']) {
  const result = await get('/api/v1/products?category='+slug+'&sort=owner');
  categories[slug] = result.totalItems;
  if (result.items.some(p => p.category !== slug && p.categoryParent !== slug)) throw new Error('Wrong category membership: '+slug);
  let seenNonOwner = false;
  for (const p of result.items) { if (!p.categoryPriority) seenNonOwner=true; else if(seenNonOwner) throw new Error('Owner ordering failed'); }
}
const searches = {};
for (const query of ['MONSTERA','monstera','Monstera Deliciosa','مونستيرا','Monstera مونستيرا']) searches[query] = (await get('/api/v1/products?q='+encodeURIComponent(query))).totalItems;
if (searches.MONSTERA !== searches.monstera || !searches.monstera) throw new Error('Case-insensitive search failed');
const media = [...new Set(catalogue.products.flatMap(p => p.media.map(m => m.url)))];
if (media.length !== 278 || media.some(url => !url.startsWith('/media/plants/'))) throw new Error('Media references differ');
const problems = [];
let cursor = 0;
await Promise.all(Array.from({length:8}, async () => {
  while (cursor < media.length) {
    const url = media[cursor++];
    try { const r = await fetch(base+url,{method:'HEAD',signal:AbortSignal.timeout(20000)}); if(!r.ok || !r.headers.get('content-type')?.startsWith('image/')) problems.push({url,status:r.status}); }
    catch { problems.push({url,error:'request failed'}); }
  }
}));
for (const product of [catalogue.products[0], catalogue.products.find(p=>p.name==='Monstera')]) {
  const detail = await get('/api/v1/products/'+encodeURIComponent(product.slug));
  if (detail.id !== product.id) throw new Error('Product detail mismatch');
}
const report = { checkedAt:new Date().toISOString(),published:123,paginationUnique:123,zeroStock:123,categories,searches,mediaChecked:media.length,mediaProblems:problems };
fs.mkdirSync('test-results/recovery',{recursive:true});
fs.writeFileSync('test-results/recovery/live-smoke.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if (problems.length) process.exitCode=1;
