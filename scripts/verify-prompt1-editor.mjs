// Native Edge CDP against the isolated local fixture server only. Never production.
import fs from 'node:fs';
const base='http://127.0.0.1:4173';
const target=await (await fetch('http://127.0.0.1:9333/json/new?about:blank',{method:'PUT'})).json();
const socket=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let sequence=0;
const pending=new Map();
socket.onmessage=event=>{const message=JSON.parse(event.data),entry=pending.get(message.id);if(entry){pending.delete(message.id);clearTimeout(entry.timer);message.error?entry.reject(new Error(message.error.message)):entry.resolve(message.result);}};
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},30000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);return result.result.value;};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const waitFor=async expression=>{for(let attempt=0;attempt<100;attempt++){if(await evaluate(expression))return;await delay(100);}throw new Error('Browser condition timed out: '+expression);};
const click=async text=>{await waitFor(`!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.matches(':disabled'))`);await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.matches(':disabled')).click()`);};
const fill=async(label,value)=>evaluate(`(()=>{const e=[...document.querySelectorAll('label')].find(l=>l.textContent.startsWith(${JSON.stringify(label)}))?.querySelector('input,textarea');if(!e)throw new Error('Missing input');Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const results=[];
const slug='qa-editor-'+Date.now();
let articleId;
try {
  await call('Page.enable');await call('Page.bringToFront');
  await call('Page.navigate',{url:base+'/admin/login'});
  await waitFor(`location.origin===${JSON.stringify(base)}&&document.readyState==='complete'`);
  // Same disposable seed credential used by the isolated browser fixture tests.
  const authenticated=await evaluate(`fetch('/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:'taimuomar'})}).then(r=>r.ok)`);
  if(!authenticated)throw new Error('Local fixture login failed');
  await evaluate(`localStorage.setItem('qleaves-language','en')`);
  await call('Page.navigate',{url:base+'/admin/blog'});
  await click('New article');
  await fill('Title','QA editor fixture');await fill('URL slug',slug);await fill('Author','Fixture editor');await fill('Excerpt','Local test article, never production.');await fill('Content','**Local editor check**');
  await click('Save article');
  await waitFor(`document.body.textContent.includes('Draft saved. It is not visible in the shop.')`);
  articleId=await evaluate(`fetch('/api/v1/admin/blog').then(r=>r.json()).then(b=>b.items.find(a=>a.slug===${JSON.stringify(slug)})?.id)`);
  if(!articleId)throw new Error('Saved draft missing');
  const hidden=await evaluate(`fetch('/api/v1/blog/'+${JSON.stringify(slug)}).then(r=>r.status)`);
  if(hidden!==404)throw new Error('Draft was publicly visible');
  await click('Preview');
  await waitFor(`!!document.querySelector('.blog-article strong')`);
  await fill('Title','QA editor fixture changed');await click('New article');
  await waitFor(`!!document.querySelector('[role="alertdialog"]')`);await click('Keep editing');
  await waitFor(`!document.querySelector('[role="alertdialog"]')&&[...document.querySelectorAll('label')].find(l=>l.textContent.startsWith('Title'))?.querySelector('input')?.value==='QA editor fixture changed'`);
  await waitFor(`!!document.querySelector('.blog-editor input[type="checkbox"]:not(:disabled)')`);
  await evaluate(`document.querySelector('.blog-editor input[type="checkbox"]').click()`);await click('Save article');
  await waitFor(`document.body.textContent.includes('Published article saved.')`);
  const published=await evaluate(`fetch('/api/v1/blog/'+${JSON.stringify(slug)}).then(r=>r.status)`);
  if(published!==200)throw new Error('Local publication failed');
  await waitFor(`!!document.querySelector('.blog-editor input[type="checkbox"]:not(:disabled)')`);
  await evaluate(`document.querySelector('.blog-editor input[type="checkbox"]').click()`);await click('Save article');
  await waitFor(`document.body.textContent.includes('Draft saved. It is not visible in the shop.')`);
  if(await evaluate(`fetch('/api/v1/blog/'+${JSON.stringify(slug)}).then(r=>r.status)`)!==404)throw new Error('Unpublish failed');
  results.push({flow:'create, save, private preview, protect unsaved edits, publish, unpublish',passed:true});
  for(const language of ['en','ar']) {
    await evaluate(`localStorage.setItem('qleaves-language',${JSON.stringify(language)})`);
    for(const width of [320,390,768,1440]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
      for(const route of ['/services','/blog','/admin/blog']) {
        await call('Page.navigate',{url:base+route});
        await waitFor(`location.pathname===${JSON.stringify(route)}&&document.readyState==='complete'&&!!document.querySelector('h1')`);
        if(route==='/admin/blog') {
          await waitFor(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('QA editor fixture changed'))`);
          await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('QA editor fixture changed')).click()`);
          await waitFor(`!!document.querySelector('.blog-editor')`);
        }
        await evaluate('document.fonts.ready.then(()=>true)');await delay(250);
        const metrics=await evaluate(`({scrollWidth:document.documentElement.scrollWidth,width:innerWidth,direction:document.documentElement.dir})`);
        if(metrics.scrollWidth>width+1)throw new Error('Overflow: '+JSON.stringify({route,language,width,...metrics}));
        if(language==='ar'&&metrics.direction!=='rtl')throw new Error('RTL missing');
        results.push({route,language,...metrics,passed:true});
        if(language==='en'&&width===390&&route!=='/blog') {
          const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
          fs.mkdirSync('test-results/prompt1-final',{recursive:true});
          fs.writeFileSync('test-results/prompt1-final/'+route.replaceAll('/','-')+'.png',Buffer.from(shot.data,'base64'));
        }
      }
    }
  }
} finally {
  // Only the local article created by this run may be removed.
  if(articleId)await evaluate(`location.origin===${JSON.stringify(base)}?fetch('/api/v1/admin/blog/'+${JSON.stringify(articleId)},{method:'DELETE'}).then(r=>r.status):null`).catch(()=>{});
  await evaluate(`location.origin===${JSON.stringify(base)}?fetch('/api/v1/auth/logout',{method:'POST'}).then(r=>r.status):null`).catch(()=>{});
  await new Promise(resolve=>{socket.onclose=resolve;socket.close();});await fetch('http://127.0.0.1:9333/json/close/'+target.id).catch(()=>{});
  fs.mkdirSync('test-results/prompt1-final',{recursive:true});
  fs.writeFileSync('test-results/prompt1-final/browser.json',JSON.stringify(results,null,2));
}
console.log(JSON.stringify({checks:results.length,passed:true}));
