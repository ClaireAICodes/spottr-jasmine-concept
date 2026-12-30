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
      if (width===1280) await page.evaluate(()=>{
        // Simulate a browser that drops an attempted forward traversal.
        const forward=history.forward.bind(history);
        history.forward=()=>{};
        setTimeout(()=>{history.forward=forward;},1600);
      });
      await page.evaluate(()=>history.go(-2));
      await $('workout-keep').waitFor();await page.keyboard.press('Escape');await focused('workout-name');
      assert.equal(await $('workout-name').evaluate(el=>el.selectionStart),caret);
      assert.equal(await page.evaluate(()=>JSON.stringify(history.state).includes('My upper body')),false);
      await page.evaluate(()=>{
        const original=IDBObjectStore.prototype.add;
        window.workoutReceiptKeys=[];
        IDBObjectStore.prototype.add=function(value,...args){
          const request=original.call(this,value,...args);
          if(this.name==='meta' && args[0]?.startsWith('workout:intent:')) {
            window.workoutReceiptKeys.push(args[0]);
            if(window.workoutReceiptKeys.length===1) request.addEventListener('success',()=>this.transaction.abort(),{once:true});
            else IDBObjectStore.prototype.add=original;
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
      const receipts=await page.evaluate(()=>window.workoutReceiptKeys);
      assert.equal(receipts.length,2);assert.equal(receipts[0],receipts[1]);
      assert.equal((await page.reload()).fromServiceWorker(),true);
      await heading('My upper body');await $('workout-detail-back').click();await focused(`workout-row-${draft.id}`);

      await store('createGym','east',{name:'Yard',address:'East Pier'});
      await store('createGym','west',{name:'Yard',address:'West Pier'});
      await store('setActiveGym',{id:null,revision:0},'east');
      await store('createExercise','press',{name:'Seated press',category:'Push'});
      const rows=[{key:'pass-one',exerciseId:'press',slots:[{key:'warm',kg:'20',reps:'15'},{key:'work',kg:'37.5',reps:'8'}]},
        {key:'pass-two',exerciseId:'press',slots:[{key:'drop',kg:'17.25',reps:'12'}]}];
      const write={id:'personal-plan',operationId:'seed',expectedRevision:null,name:'Training plan',gymId:'east',rows};
      const {template:original}=await store('savePersonalTemplate',write);
      await page.reload();await $('workout-row-personal-plan').click();await heading('Training plan');
      await text('37.5 kg × 8 reps');await fit();
      await $('workout-edit').click();await heading('Edit workout');
      assert.equal(await $('workout-gym-choice').innerText(),'Yard · East Pier');
      await $('workout-name').fill('Unsaved local title');
      assert.equal((await store('savePersonalTemplate',{...write,operationId:'elsewhere',expectedRevision:1,name:'Updated elsewhere'})).status,'saved');
      await $('workout-save').click();await focused('workout-save-error');
      assert.equal(await $('workout-save').isVisible(),false);
      assert.equal(await $('workout-name').inputValue(),'Unsaved local title');
      assert.match(await $('workout-save-error').innerText(),/Workout changed elsewhere.*Updated elsewhere/);
      await $('workout-reload').click();await $('workout-keep').click();
      assert.equal(await $('workout-name').inputValue(),'Unsaved local title');
      await $('workout-reload').click();await $('workout-confirm-action').click();await focused('workout-name');
      assert.equal(await $('workout-name').inputValue(),'Updated elsewhere');
      await $('workout-name').fill('Weekend plan');
      await $('workout-gym').selectOption({label:'Yard · West Pier'});
      await $('workout-save').click();await heading('Weekend plan');await focused('workout-edit');
      const edited=await store('readPersonalTemplate',write.id);
      assert.equal(edited.gymId,'west');assert.equal(edited.revision,3);
      assert.deepEqual(edited.rows,original.rows);
      assert.equal((await store('readGyms')).selection.id,'east');
      assert.equal((await store('readPersonalTemplates')).length,2);
      await $('workout-detail-back').click();await focused('workout-row-personal-plan');
      // A row removed after the list read must not fall back to the demo.
      await page.evaluate(()=>new Promise((resolve,reject)=>{
        const request=indexedDB.open(`spottr-s01:${location.pathname}`);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const db=request.result,tx=db.transaction('meta','readwrite');
          tx.objectStore('meta').delete('workout:personal:personal-plan');
          tx.oncomplete=()=>{db.close();resolve();};
          tx.onabort=()=>{db.close();reject(tx.error);};
        };
      }));
      await $('workout-row-personal-plan').click();await heading('Workout unavailable');
      await $('workout-detail-back').click();await focused('workout-new');
      await $('workout-demo').click();await heading('Chest press');
      assert.equal(await page.locator('.primary-rail').isVisible(),false);
      await $('home').click();await $('open').waitFor();assert.match(await $('open').innerText(),/Resume workout/);
      assert.deepEqual(errors,[]);
      await context.close();
      console.log(`Chrome ${browser.version()} ${width}px: offline read failure/retry/missing, dirty deep Back and caret, real post-request abort/same-intent keyboard retry, one draft, cold reload/focus, stale edit/reload, explicit gym ID and intact keyed targets, demo Start and Home Resume`);
    }
  } finally {await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
