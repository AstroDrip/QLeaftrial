// Read-only live layout audit through an isolated Edge CDP tab; no Playwright.
import fs from 'node:fs';
const base = 'https://qleaves.qa';
const catalogue = await (await fetch(base + '/api/v1/catalogue')).json();
const routes = ['/', '/shop', '/shop?category=indoor-premium', '/plants/' + catalogue.products[0].slug, '/about', '/services'];
const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', {method:'PUT'})).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let id=0;
const pending=new Map();
socket.onmessage=event=>{const m=JSON.parse(event.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}};
const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(new Error('CDP timeout: '+method));},30000);pending.set(n,{resolve,reject,timer});socket.send(JSON.stringify({id:n,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error('Browser evaluation failed');return r.result.value;};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];
try {
  await call('Page.enable');
  await call('Page.bringToFront');
  await call('Page.navigate',{url:base});
  await delay(2000);
  for(const language of ['en','ar']) {
    await evaluate(`localStorage.setItem('qleaves-language',${JSON.stringify(language)})`);
    for(const width of [320,390,768,1440]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
      for(const route of routes) {
        await call('Page.navigate',{url:base+route});
        let ready=false;
        for(let attempt=0;attempt<80;attempt++) {await delay(100);ready=await evaluate(`location.pathname===${JSON.stringify(route.split('?')[0])} && document.readyState==='complete' && !!document.querySelector('h1')`);if(ready)break;}
        await delay(250);
        await evaluate('document.fonts.ready.then(()=>true)');
        const metrics=await evaluate(`(()=>{const rail=document.querySelector('.rail__scroller'),b=rail?.getBoundingClientRect();return {heading:document.querySelector('h1')?.textContent,direction:document.documentElement.dir,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,grids:[...document.querySelectorAll('.product-grid')].map(g=>({columns:getComputedStyle(g).gridTemplateColumns.split(' ').length,count:g.children.length})),categoryCards:b?[...rail.querySelectorAll('.home-categories > li')].filter(e=>{const r=e.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1}).length:null,enabledCartButtons:[...document.querySelectorAll('button')].filter(b=>/add to cart|أضف إلى السلة/i.test(b.textContent)&&!b.disabled).length};})()`);
        results.push({language,width,route,ready,...metrics});
      }
    }
  }
} finally {
  socket.close();
  await fetch('http://127.0.0.1:9333/json/close/'+target.id).catch(()=>{});
}
const failures=results.filter(r=>!r.ready||r.scrollWidth>r.width+1||r.enabledCartButtons>0||r.language==='ar'&&r.direction!=='rtl'||r.width<768&&r.grids.some(g=>g.count>1&&g.columns!==2));
fs.mkdirSync('test-results/recovery',{recursive:true});
fs.writeFileSync('test-results/recovery/live-layout.json',JSON.stringify({checkedAt:new Date().toISOString(),results,failures},null,2));
console.log(JSON.stringify({checks:results.length,failures}));
if(failures.length)process.exitCode=1;
