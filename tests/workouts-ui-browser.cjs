// Production routing, scoped offline shell and real DB v4.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join,extname} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
let online=true;
const server=createServer((req,res)=>{
  const match=/^\/spottr\/([\w.-]+)?$/.exec(req.url);
  const name=match && (match[1] || 'index.html');
  try {
    if (!online || !name || !types[extname(name)]) throw new Error();
    res.writeHead(200,{'Content-Type':types[extname(name)]}).end(readFileSync(join(__dirname,'..',name)));
  } catch {res.writeHead(404).end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({channel:'chrome'});
    for (const width of [320,1280]) {
      online=true;
      const context=await browser.newContext({viewport:{width,height:width===320?568:800},reducedMotion:'reduce'});
      const page=await context.newPage();
      page.setDefaultTimeout(6000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      const $=id=>page.locator(`#${id}`);
      const heading=text=>page.getByRole('heading',{name:text,exact:true,level:1}).waitFor();
      const focused=id=>page.waitForFunction(id=>document.activeElement.id===id,id);
      const text=label=>page.getByText(label,{exact:true}).waitFor();
      const fit=()=>page.evaluate(()=>{const main=document.querySelector('main');if(main.scrollWidth>main.clientWidth || document.documentElement.scrollWidth>innerWidth) throw new Error('Horizontal overflow');});
      const store=(method,...args)=>page.evaluate(async ([method,args])=>{
        window.fixtureStore ??= await (await import('./save.mjs')).openWorkoutStore();
        return window.fixtureStore[method](...args);
      },[method,args]);
      await page.goto(`http://127.0.0.1:${server.address().port}/spottr/`);
      await $('open').waitFor();
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      assert.deepEqual(await page.locator('.primary-rail button').allTextContents(),['Home','Exercises','Workouts','History','Settings']);
      await context.setOffline(true);online=false;
      assert.equal(await page.evaluate(()=>fetch('uncached').then(()=>false,()=>true)),true);
      await page.evaluate(()=>{
        const original=IDBObjectStore.prototype.getAll;
        IDBObjectStore.prototype.getAll=function(range,...rest){
          const result=original.call(this,range,...rest);
          if(this.name==='meta' && range?.lower==='workout:personal:') {
            IDBObjectStore.prototype.getAll=original;
            this.transaction.abort();
          }
          return result;
        };
      });
      await $('rail-workouts').click();await heading('Workouts');
      await text('Couldn’t read personal workouts.');
      assert.equal(await $('workouts-count').count(),0);
      await $('workouts-retry').click();await text('No personal workouts yet.');await fit();
      await $('workout-new').click();await heading('New workout');
      await $('workout-name').fill('  My upper body  ');
      await $('workout-save').click();await focused('workout-gym');
      await $('workout-gym').selectOption({label:'No gym'});
      await $('workout-name').focus();await page.keyboard.press('End');
      const caret=await $('workout-name').evaluate(el=>el.selectionStart);
      await page.evaluate(()=>history.go(-2));
      await $('workout-keep').waitFor();await page.keyboard.press('Escape');await focused('workout-name');
      assert.equal(await $('workout-name').evaluate(el=>el.selectionStart),caret);
      await page.evaluate(()=>{
        const original=IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add=function(value,...args){
          const request=original.call(this,value,...args);
          if(this.name==='meta' && args[0]?.startsWith('workout:intent:')) {
            IDBObjectStore.prototype.add=original;
            this.transaction.abort();
          }
          return request;
        };
      });
      await $('workout-save').click();await focused('workout-save-error');
      assert.deepEqual(await store('readPersonalTemplates'),[]);
      assert.equal(await $('workout-name').inputValue(),'  My upper body  ');
      await page.keyboard.press('Tab');await focused('workout-save');await page.keyboard.press('Enter');
      await heading('My upper body');await text('No exercises planned.');await fit();
      const [draft]=await store('readPersonalTemplates');
      assert.equal(draft.revision,1);assert.equal(draft.gymId,null);assert.deepEqual(draft.rows,[]);
      assert.equal((await page.reload()).fromServiceWorker(),true);
      await heading('My upper body');await $('workout-detail-back').click();await focused(`workout-row-${draft.id}`);
      await $('workout-demo').click();await heading('Chest press');
      assert.equal(await page.locator('.primary-rail').isVisible(),false);
      await $('home').click();await $('open').waitFor();assert.match(await $('open').innerText(),/Resume workout/);
      assert.deepEqual(errors,[]);
      await context.close();
      console.log(`Chrome ${browser.version()} ${width}px: offline read failure/retry, dirty deep Back and caret, real abort/keyboard retry, one draft, cold reload/focus, demo Start and Home Resume`);
    }
  } finally {await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
