// Local fixture checks only. Native Edge CDP; no Playwright or production writes.
import { mkdir, writeFile } from 'node:fs/promises';
const base = 'http://127.0.0.1:4173';
const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let sequence = 0;
const pending = new Map();
socket.onmessage = event => { const m = JSON.parse(event.data), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } };
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence, timer = setTimeout(() => reject(Error(`Timeout: ${method}`)), 30000);
  pending.set(id, { resolve: x => { clearTimeout(timer); resolve(x); }, reject: e => { clearTimeout(timer); reject(e); } });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text + JSON.stringify(r.exceptionDetails.exception)); return r.result.value; };
const delay = ms => new Promise(r => setTimeout(r, ms));
const wait = async expression => { for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await delay(100); } throw Error(`Not ready: ${expression}`); };
const checks = [], layouts = [];
const assert = (name, value) => { checks.push({ name, passed: Boolean(value) }); if (!value) throw Error(name); };
const viewport = width => call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
const go = async route => { await call('Page.navigate', { url: base + route }); await wait('document.readyState === "complete" && Boolean(document.querySelector("main"))'); await delay(600); };
await mkdir('test-results/prompt1-closure', { recursive: true });
try {
  await call('Page.enable');
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await viewport(1440); await go('/shop'); await wait('Boolean(document.querySelector(".product-card__details"))');
  await evaluate('document.querySelector(".product-card").scrollIntoView({block:"center"})');
  const before = await evaluate('(()=>{let c=document.querySelector(".product-card"),r=c.getBoundingClientRect();return {x:r.x+30,y:r.y+40,height:r.height,requests:performance.getEntriesByType("resource").filter(r=>/api.*products\\//.test(r.name)).length}})()');
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x, y: before.y }); await delay(250);
  assert('Mouse hover shows details without reflow or covering name/cart', await evaluate(`(()=>{let c=document.querySelector('.product-card'),d=c.querySelector('[role=tooltip]').getBoundingClientRect(),n=c.querySelector('.product-card__name').getBoundingClientRect();return c.dataset.detailsOpen==='true' && c.getBoundingClientRect().height===${before.height} && d.bottom<=n.top+1})()`));
  assert('Hover makes no product-detail request', await evaluate(`performance.getEntriesByType('resource').filter(r=>/api.*products\\//.test(r.name)).length===${before.requests}`));
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await delay(200);
  assert('Mouse leave hides details', await evaluate('!document.querySelector(".product-card").dataset.detailsOpen'));
  await viewport(390); await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await go('/shop'); await wait('Boolean(document.querySelector(".product-card__details"))');
  const point = async () => { await evaluate('document.querySelector(".product-card").scrollIntoView({block:"center"})'); return evaluate('(()=>{let r=document.querySelector(".product-card__media").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()'); };
  let p = await point();
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await delay(550);
  assert('Touch hold reveals details', await evaluate('document.querySelector(".product-card").dataset.detailsOpen === "true"'));
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await delay(200);
  assert('Hold release closes details and suppresses navigation', await evaluate('location.pathname === "/shop" && !document.querySelector(".product-card").dataset.detailsOpen'));
  p = await point();
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
  await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x:p.x, y:p.y-70 }] }); await delay(550);
  assert('Touch movement cancels hold', await evaluate('!document.querySelector(".product-card").dataset.detailsOpen'));
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  p = await point(); await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await delay(40);
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait('location.pathname.startsWith("/plants/")'); await delay(600);
  assert('Short tap navigates to product at top', await evaluate('scrollY < 2'));
  await call('Emulation.setTouchEmulationEnabled', { enabled: false }); await viewport(1440);
  await go('/shop'); await wait('document.querySelectorAll(".product-card").length > 2');
  await evaluate('scrollTo({top:700,behavior:"instant"})'); await delay(100);
  const shopY = await evaluate('scrollY');
  await evaluate('document.querySelector(".product-card__link").click()'); await wait('location.pathname.startsWith("/plants/")'); await delay(600);
  assert('Fresh product navigation resets scroll', await evaluate('scrollY < 2'));
  await evaluate('scrollTo({top:400,behavior:"instant"})'); await delay(100);
  const productY = await evaluate('scrollY');
  await evaluate('history.back()'); await wait('location.pathname === "/shop"'); await delay(600);
  assert('Back restores shop position', Math.abs(await evaluate('scrollY') - shopY) < 2);
  await evaluate('history.forward()'); await wait('location.pathname.startsWith("/plants/")'); await delay(600);
  assert('Forward restores product position', Math.abs(await evaluate('scrollY') - productY) < 2);
  await wait('Boolean(document.querySelector(".product-card__link"))');
  const oldPath = await evaluate('location.pathname');
  await evaluate('document.querySelector(".product-card__link").click()'); await wait(`location.pathname !== ${JSON.stringify(oldPath)}`); await delay(600);
  assert('Related product navigation resets scroll', await evaluate('scrollY < 2'));
  await go('/shop'); await wait('Boolean(document.querySelector("[data-testid=sort-select]"))');
  await evaluate('scrollTo({top:400,behavior:"instant"})'); await delay(100);
  const filterY = await evaluate('scrollY');
  await evaluate(`(()=>{const s=document.querySelector('[data-testid=sort-select]');s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await delay(500);
  assert('Sorting preserves current scroll', Math.abs(await evaluate('scrollY') - filterY) < 2);
  await evaluate('document.querySelector("[data-testid=next-page]").click()'); await delay(900);
  assert('Pagination reaches top', await evaluate('scrollY < 2'));
  for (const language of ['en','ar']) {
    await evaluate(`localStorage.setItem('qleaves-language', '${language}')`);
    await viewport(390); await go('/'); await wait('Boolean(document.querySelector(".rail__scroller"))');
    await evaluate('document.querySelector(".rail__scroller").scrollIntoView({block:"center"})');
    const railPosition = () => evaluate('document.querySelector(".rail__scroller").scrollLeft');
    let position = await railPosition(); await delay(3300);
    assert(`${language} reduced motion disables rail autoplay`, Math.abs(await railPosition() - position) < 2);
    await call('Emulation.setEmulatedMedia', { features: [{ name:'prefers-reduced-motion', value:'no-preference' }] });
    await call('Page.bringToFront'); await call('Input.dispatchMouseEvent', { type:'mouseMoved', x:1, y:1 });
    await delay(500); position = await railPosition(); await delay(3300);
    assert(`${language} rail autoplay advances`, Math.abs(await railPosition() - position) > 20);
    await evaluate('document.querySelector(".rail__controls button").click()'); await delay(900);
    position = await railPosition(); await delay(3300);
    assert(`${language} pause stops rail autoplay`, Math.abs(await railPosition() - position) < 2);
    await evaluate('document.querySelector(".rail__scroller").focus()');
    await call('Input.dispatchKeyEvent', { type:'keyDown', key:'ArrowRight', code:'ArrowRight', windowsVirtualKeyCode:39 });
    await call('Input.dispatchKeyEvent', { type:'keyUp', key:'ArrowRight', code:'ArrowRight', windowsVirtualKeyCode:39 }); await delay(900);
    assert(`${language} rail supports keyboard movement`, Math.abs(await railPosition() - position) > 20);
    await call('Emulation.setEmulatedMedia', { features: [{ name:'prefers-reduced-motion', value:'reduce' }] });
  }
  console.log(`Interactions: ${checks.length} passed`);
  for (const language of process.env.CLOSURE_INTERACTIONS_ONLY ? [] : ['en','ar']) {
    await evaluate(`localStorage.setItem('qleaves-language', '${language}')`);
    for (const width of [320,375,390,430,768,861,1024,1280,1440,1920]) {
      await viewport(width);
      for (const route of ['/', '/shop', '/plants/house-plant', '/about']) {
        await go(route);
        if (route !== '/about') await wait('Boolean(document.querySelector(".product-grid .product-card"))');
        await evaluate('document.fonts.ready');
        const m = await evaluate(`(()=>{const grids=[...document.querySelectorAll('.product-grid')].map(g=>({columns:getComputedStyle(g).gridTemplateColumns.split(' ').length,count:g.children.length}));const rail=document.querySelector('.rail__scroller');return {width:innerWidth,scroll:document.documentElement.scrollWidth,grids,rail:rail?Number(getComputedStyle(rail).getPropertyValue('--rail-cols')):null,square:[...document.querySelectorAll('.product-card__media')].every(c=>{let r=c.getBoundingClientRect();return Math.abs(r.width-r.height)<2}),heading:document.querySelector('h1')?.textContent}})()`);
        layouts.push({ language, width, route, ...m });
        assert(`${language} ${width} ${route} no horizontal overflow`, m.scroll <= m.width + 1);
        if (width <= 768 && m.grids.length) assert(`${language} ${width} ${route} two-column grids`, m.grids.every(g => g.columns === 2));
        assert(`${language} ${width} ${route} square photos`, m.square);
        if (m.rail) assert(`${language} ${width} category rail columns`, m.rail === (width >= 1024 ? 3 : 2));
      }
      console.log(`${language} ${width}: four routes checked`);
    }
  }
} finally {
  await writeFile(`test-results/prompt1-closure/${process.env.CLOSURE_INTERACTIONS_ONLY ? 'interactions' : 'results'}.json`, JSON.stringify({ checks, layouts }, null, 2));
  await new Promise(resolve => { socket.onclose = resolve; socket.close(); });
  await fetch('http://127.0.0.1:9333/json/close/' + target.id).catch(() => {});
}
console.log(`${checks.length} assertions passed; ${layouts.length} layout combinations. Screenshots deferred.`);
