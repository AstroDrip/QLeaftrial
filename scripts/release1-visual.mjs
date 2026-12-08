// Optional local visual audit. Requires the isolated fixture API, Vite on 4173 and Edge CDP on 9333.
// Uses native Chromium DevTools Protocol; no Playwright or extra dependency.
import { mkdir, writeFile } from 'node:fs/promises';
const base = 'http://127.0.0.1:4173';
const language = process.env.RELEASE1_QA_LANGUAGE === 'ar' ? 'ar' : 'en';
const routes = process.env.RELEASE1_QA_ROUTES?.split(',') ?? ['/', '/shop', '/shop?category=indoor-premium', '/plants/house-plant', '/blog', '/blog/qa-release1-1', '/services', '/about', '/cart', '/checkout'];
const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let next = 0;
const pending = new Map();
socket.onmessage = event => { const message = JSON.parse(event.data); const callback = pending.get(message.id); if (callback) { pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result); } };
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++next;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, 30000);
  pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async expression => { for (let attempt=0;attempt<100;attempt++) { if(await evaluate(expression)) return true; await delay(100); } return false; };
await call('Page.enable');
await call('Page.bringToFront');
await call('Page.addScriptToEvaluateOnNewDocument', { source: `if(location.origin === ${JSON.stringify(base)}) localStorage.setItem('qleaves-language', ${JSON.stringify(language)});` });
await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await mkdir('test-results/release1', { recursive: true });
const results = [];
const widths = process.env.RELEASE1_QA_WIDTHS?.split(',').map(Number) ?? [390, 768, 1440];
if (widths.some(width => !Number.isInteger(width) || width < 280 || width > 2560)) throw new Error('Invalid QA viewport width');
for (const width of widths) {
  await call('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 1000, deviceScaleFactor: 1, mobile: width === 390 });
  for (const route of routes) {
    await call('Page.navigate', { url: base + route });
    await delay(1500);
    if (route === '/cart' || route === '/checkout') {
      await evaluate(`(async () => { const data = await (await fetch('/api/v1/products')).json(); const p = data.items.find(p => p.priceQar > 0); localStorage.setItem('qleaves-cart', JSON.stringify({ state: { items: [{ id:p.id,slug:p.slug,name:p.name,priceQar:p.priceQar,stock:p.stock,image:p.image,quantity:1 }] }, version:0 })); })()`);
      await call('Page.reload'); await delay(1500);
    }
    await evaluate('document.fonts.ready');
    // Full-page capture alone does not trigger lazy maps or below-fold observers.
    if (process.env.RELEASE1_QA_VIEWPORT_ONLY !== '1') {
      await evaluate(`(async()=>{for(let y=0;y<document.documentElement.scrollHeight;y+=innerHeight){scrollTo(0,y);await new Promise(r=>setTimeout(r,80));}scrollTo(0,0);})()`);
    }
    await evaluate(`Promise.race([Promise.allSettled([...document.images].filter(image => ${process.env.RELEASE1_QA_VIEWPORT_ONLY === '1' ? 'image.getBoundingClientRect().top < innerHeight' : 'true'}).map(image => { image.loading='eager'; return image.decode(); })), new Promise(resolve => setTimeout(resolve, 8000))])`);
    await delay(250);
    const name = `${width}${language === 'ar' ? '-ar' : ''}-${route.replace(/[^a-z0-9]/gi, '_') || 'home'}`;
    const metrics = await evaluate(`(() => { const grids=[...document.querySelectorAll('.product-grid')].map(g=>({ columns:getComputedStyle(g).gridTemplateColumns, count:g.children.length })); return {title:document.title, width:innerWidth, scroll:document.documentElement.scrollWidth, grids, heading:document.querySelector('h1')?.textContent, brokenImages:[...document.images].filter(i=>i.complete && !i.naturalWidth && i.getBoundingClientRect().width>0).map(i=>i.getAttribute('src')).slice(0,8)}; })()`);
    Object.assign(metrics, await evaluate(`(() => { const blog=document.querySelector('.blog-grid'), rail=document.querySelector('.rail__scroller'), bounds=rail?.getBoundingClientRect(); return { blogColumns:blog ? getComputedStyle(blog).columnCount : null, paymentWidths:[...document.querySelectorAll('.checkout-payment-option')].map(e=>e.getBoundingClientRect().width), completeCategoryCards:bounds ? [...rail.querySelectorAll('.home-categories > li')].filter(e=>{const r=e.getBoundingClientRect();return r.left>=bounds.left-1 && r.right<=bounds.right+1;}).length : null }; })()`));
    Object.assign(metrics, await evaluate(`(() => { const rail=document.querySelector('.rail__scroller'), list=rail?.querySelector('ul'), card=list?.querySelector('li'), hero=document.querySelector('.brand-hero'), support=document.querySelector('.brand-page .legal-page__content'); return { categoryGeometry:rail ? {width:rail.clientWidth,gap:parseFloat(getComputedStyle(list).columnGap),columns:Number(getComputedStyle(rail).getPropertyValue('--rail-cols')),cardWidth:card.getBoundingClientRect().width,cards:list.children.length} : null, brandGeometry:hero ? {columns:getComputedStyle(hero).gridTemplateColumns,width:hero.getBoundingClientRect().width,supportWidth:support?.getBoundingClientRect().width,textWidth:hero.firstElementChild.getBoundingClientRect().width} : null }; })()`));
    if (process.env.RELEASE1_QA_SCROLL_TO) {
      await evaluate(`document.querySelector(${JSON.stringify(process.env.RELEASE1_QA_SCROLL_TO)})?.scrollIntoView({block:'center'})`);
      await delay(300);
    }
    if (route === '/shop' && process.env.RELEASE1_QA_HOVER === '1') {
      const point = await evaluate(`(()=>{const card=document.querySelector('.product-card');card.scrollIntoView({block:'center'});const r=card.getBoundingClientRect();return {x:r.x+30,y:r.y+40};})()`);
      await call('Input.dispatchMouseEvent', { type:'mouseMoved', ...point });
      await delay(200);
      if (!await evaluate(`document.querySelector('.product-card').dataset.detailsOpen==='true'`)) throw new Error('Hover details missing');
    }
    const screenshot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: process.env.RELEASE1_QA_VIEWPORT_ONLY !== '1' });
    await writeFile(`test-results/release1/${name}.png`, Buffer.from(screenshot.data, 'base64'));
    if (route === '/checkout' && process.env.RELEASE1_QA_INTERACTIONS === '1') {
      await evaluate(`document.querySelector('input[value="fawran"]')?.click()`);
      await delay(200);
      const referenceShown = await evaluate(`Boolean(document.querySelector('input[name="transactionReference"]'))`);
      if (!referenceShown) throw new Error('Fawran reference field is missing');
      await evaluate(`document.querySelector('input[name="transactionReference"]').focus()`);
      await call('Input.insertText', { text: 'qa-unsent-reference' });
      await evaluate(`document.querySelector('input[value="cod"]').click()`);
      await evaluate(`document.querySelector('input[value="fawran"]').click()`);
      const referenceCleared = await evaluate(`document.querySelector('input[name="transactionReference"]')?.value === ''`);
      if (!referenceCleared) throw new Error('COD switch retained the unsent reference');
      await evaluate(`document.querySelector('.location-picker__search input').focus()`);
      await call('Input.insertText', { text: 'Doha' });
      if (!await waitFor(`Boolean(document.querySelector('.location-picker__results li[role="option"]'))`)) throw new Error('Location search did not return a result');
      await evaluate(`document.querySelector('.location-picker__results li[role="option"]')?.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);
      if (!await waitFor(`Boolean(document.querySelector('.location-picker__confirm-button:not(:disabled)'))`)) throw new Error('Location could not be selected');
      await evaluate(`document.querySelector('.location-picker__confirm-button')?.click()`);
      await delay(200);
      Object.assign(metrics, await evaluate(`({referenceShown:${referenceShown},referenceCleared:${referenceCleared},address:document.querySelector('input[name="address"]')?.value,locationConfirmed:Boolean(document.querySelector('.location-picker__confirmed')),mapCanvas:Boolean(document.querySelector('.maplibregl-canvas'))})`));
      if (!metrics.locationConfirmed) throw new Error('Selected location was not confirmed');
      const selected = await call('Page.captureScreenshot', { format:'png', captureBeyondViewport:true });
      await writeFile(`test-results/release1/${name}-fawran-confirmed.png`, Buffer.from(selected.data,'base64'));
    }
    results.push({ route, viewport: width, ...metrics });
  }
}
const report = (process.env.RELEASE1_QA_REPORT || language).replace(/[^a-z0-9-]/gi, '');
await writeFile(`test-results/release1/metrics-${report}.json`, JSON.stringify(results, null, 2));
await new Promise(resolve => { socket.onclose = resolve; socket.close(); });
await fetch('http://127.0.0.1:9333/json/close/' + target.id).catch(() => {});
console.log(JSON.stringify(results.map(({ route, viewport, width, scroll, heading, grids, brokenImages }) => ({ route, viewport, width, scroll, heading, grids, brokenImages })), null, 2));
