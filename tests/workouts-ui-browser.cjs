// Production routing, scoped offline shell and real DB v4.
const assert = require('node:assert/strict');
const {readFileSync,mkdirSync} = require('node:fs');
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
    const evidence=process.env.SPOTTR_FIDELITY_EVIDENCE;
    if (evidence) mkdirSync(evidence,{recursive:true});
    for (const width of [320,860,1280]) {
      online=true;
      const context=await browser.newContext({viewport:{width,height:width===320?568:width===860?720:800},reducedMotion:width<1280?'reduce':'no-preference',hasTouch:width<1280});
      const page=await context.newPage();
      page.setDefaultTimeout(6000);
      const capture=async name=>{if (evidence) await page.screenshot({path:join(evidence,`${width}-${name}.png`)});};
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      const $=id=>page.locator(`#${id}`);
      const heading=text=>page.getByRole('heading',{name:text,exact:true,level:1}).waitFor();
      const focused=id=>page.waitForFunction(id=>document.activeElement.id===id,id);
      const text=label=>page.getByText(label,{exact:true}).waitFor();
      const fit=()=>page.evaluate(()=>{const main=document.querySelector('main');if(main.scrollWidth>main.clientWidth || document.documentElement.scrollWidth>innerWidth) throw new Error('Horizontal overflow');});
      const recoveryVisible=()=>page.evaluate(()=>{
        const main=document.querySelector('main').getBoundingClientRect();
        return ['workout-save-error','workout-save'].every(id=>{
          const box=document.getElementById(id).getBoundingClientRect();
          return box.top>=main.top && box.bottom<=Math.min(main.bottom,innerHeight);
        });
      });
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
      for (const asset of ['workouts.css','workouts-view.mjs','exercise-view.mjs','app.mjs','gym-view.mjs','copy.css','states.css']) {
        const bytes=await page.evaluate(async name=>Array.from(new Uint8Array(await (await fetch(name)).arrayBuffer())),asset);
        assert.deepEqual(Buffer.from(bytes),readFileSync(join(__dirname,'..',asset)));
      }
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
      await $('workout-demo').waitFor();
      assert.ok(await page.getByText('Fictional demo',{exact:true}).last().isVisible());
      assert.ok(await page.locator('.workouts-demo h2').evaluate(el=>el.getBoundingClientRect().bottom<innerHeight));
      await capture('empty-roster');
      await $('workout-new').click();await heading('New workout');await $('workout-name').waitFor();await capture('new');
      await text('No gyms saved. Add a gym from Home, or choose No gym.');
      await $('workout-save').press('Enter');await focused('workout-name');
      await text('Enter a workout name.');
      await $('workout-name').fill('  My upper body  ');
      await $('workout-save').click();await focused('workout-gym');
      await $('workout-gym').selectOption({label:'No gym'});
      assert.equal(await $('workout-gym-choice').innerText(),'');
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
      assert.equal(await $('workout-duplicate').count(),0);
      assert.equal(await $('workout-start').count(),0);
      const [draft]=await store('readPersonalTemplates');
      assert.equal(draft.revision,1);assert.equal(draft.gymId,null);assert.deepEqual(draft.rows,[]);
      const receipts=await page.evaluate(()=>window.workoutReceiptKeys);
      assert.equal(receipts.length,2);assert.equal(receipts[0],receipts[1]);
      assert.equal((await page.reload()).fromServiceWorker(),true);
      await heading('My upper body');await $('workout-detail-back').click();await focused(`workout-row-${draft.id}`);

      await store('createGym','east',{name:'Yard',address:'East Pier'});
      await store('createGym','west',{name:'Yard',address:'West Pier'});
      await store('setActiveGym',{id:null,revision:0},'east');
      const longGym='Training Center · 115 Harbourfront Avenue, beside the east entrance and ferry terminal';
      await store('createGym','long-gym',{name:'Training Center',address:'115 Harbourfront Avenue, beside the east entrance and ferry terminal'});
      await store('createExercise','press',{name:'Seated press',category:'Push'});
      const rows=[{key:'pass-one',exerciseId:'press',slots:[{key:'warm',kg:'20',reps:'15'},{key:'work',kg:'37.5',reps:'8'}]},
        {key:'pass-two',exerciseId:'press',slots:[{key:'drop',kg:'17.25',reps:'12'}]}];
      const write={id:'personal-plan',operationId:'seed',expectedRevision:null,name:'Training plan',gymId:'east',rows};
      const {template:original}=await store('savePersonalTemplate',write);
      await page.reload();await $('workout-row-personal-plan').waitFor();await capture('ready-roster');
      await $('workout-row-personal-plan').click();await heading('Training plan');await capture('detail');
      await text('37.5 kg × 8 reps');await fit();
      await $('workout-duplicate').click();await heading('Duplicate workout');
      await text('From Training plan · Yard · East Pier');await text('2 exercises · 3 sets');
      assert.equal(await $('workout-copy-gym').inputValue(),'');
      await $('workout-copy-save').click();await focused('workout-copy-gym');
      await $('workout-copy-cancel').click();await heading('Training plan');await focused('workout-duplicate');
      assert.equal((await store('readPersonalTemplates')).length,2);
      await $('workout-edit').click();await heading('Edit workout'); await $('workout-name').waitFor();
      const layout=await page.evaluate(()=>{
        const a=document.querySelector('.workouts-metadata').getBoundingClientRect();
        const b=document.querySelector('.workouts-lineup').getBoundingClientRect();
        return {gap:b.left-a.right,ratio:a.width/b.width};
      });
      if (width>=860) {assert.ok(Math.abs(layout.gap-44)<1);assert.ok(Math.abs(layout.ratio-0.8)<0.01);}
      await capture('edit');
      assert.equal(await $('workout-gym-choice').innerText(),'');
      const compact=await page.evaluate(()=>{
        const main=document.querySelector('main');
        const first=document.querySelector('.workout-occurrence');
        const headers=[...first.querySelectorAll('.workout-slot-head > span')];
        const center=el=>{const box=el.getBoundingClientRect();return box.left+box.width/2;};
        return {scroll:main.scrollTop,limit:Math.min(main.getBoundingClientRect().bottom,innerHeight),
          bottoms:[...first.querySelectorAll('.workout-slot')].map(row=>row.getBoundingClientRect().bottom),
          aligned:[...first.querySelectorAll('.workout-slot')].every(row=>headers.every((el,i)=>Math.abs(center(el)-center(row.children[i]))<1)),
          targets:[...first.querySelectorAll('input,button')].every(el=>{const r=el.getBoundingClientRect();return r.width>=44 && r.height>=44;})};
      });
      console.log('Compact edit:',width,JSON.stringify(compact));
      assert.equal(compact.scroll,0);
      assert.equal(compact.bottoms.length,2);
      assert.ok(compact.bottoms.every(bottom=>bottom<=compact.limit) && compact.aligned && compact.targets);
      const firstMenu=page.getByRole('button',{name:'Exercise 1, Seated press options',exact:true});
      await firstMenu.press('Enter');
      await page.getByRole('dialog',{name:'Exercise 1, Seated press options'}).waitFor();
      await page.keyboard.press('Escape');await focused('workout-options-pass-one');
      await $('workout-gym').selectOption({label:longGym});
      await $('workout-gym-choice').getByText(longGym,{exact:true}).waitFor();
      await $('workout-name').fill('TrainingPlanForTheSecondTrainingBlockIncludingEverySingleOccurrence');
      await fit();await capture('long-edit');
      await $('workout-gym').selectOption({label:'No gym'});
      assert.equal(await $('workout-gym-choice').innerText(),'');
      await $('workout-gym').selectOption({label:'Yard · East Pier'});
      assert.equal(await $('workout-gym-choice').innerText(),'');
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
      const execution=await store('read');
      await $(`workout-row-${draft.id}`).click();await $('workout-edit').click();
      const addExercise=$('workout-add-exercise');
      const query=$('exercise-query');
      const press=page.locator('[data-exercise-id=press]');
      const slots=page.locator('.workout-slot');
      const kg=(index)=>slots.nth(index).locator('input').first();
      const reps=(index)=>slots.nth(index).locator('input').last();
      const options=locator=>locator.getByRole('button',{name:/options/i});
      const command=name=>page.getByRole('dialog').getByRole('button',{name,exact:true});
      const choose=async()=>{
        await press.press('Enter');await $('exercise-pick').press('Enter');
        await page.waitForFunction(()=>document.activeElement.id.startsWith('workout-heading-'));
      };
      await addExercise.click();await heading('Add exercise');await text('Open a lift to check its setup.');
      await query.fill('push');await capture('picker');await press.press('Enter');
      await $('exercise-back').click();await page.waitForFunction(()=>document.activeElement.dataset.exerciseId==='press');
      assert.equal(await query.inputValue(),'push');await fit();
      await choose();await kg(0).fill('0');await reps(0).fill('1.2');
      await addExercise.click();assert.equal(await query.inputValue(),'push');
      await $('exercise-picker-cancel').click();await focused('workout-add-exercise');
      assert.equal(await kg(0).inputValue(),'0');
      assert.equal(await reps(0).inputValue(),'1.2');
      await addExercise.click();await $('exercise-new').click();
      await $('exercise-name').fill('Library only');await $('exercise-save').click();
      await heading('Library only');await $('exercise-pick').waitFor();
      await $('exercise-back').click();assert.equal(await query.inputValue(),'push');
      await press.click();await $('exercise-copy').click();
      await $('exercise-name').fill('Separate press');await $('exercise-save').click();
      await heading('Separate press');await $('exercise-pick').waitFor();
      await $('exercise-back').click();await focused('exercise-copy');
      await $('exercise-back').click();assert.equal(await query.inputValue(),'push');
      await page.waitForFunction(()=>document.activeElement.dataset.exerciseId==='press');
      await $('exercise-picker-cancel').click();await focused('workout-add-exercise');
      assert.equal(await slots.count(),1);
      const library=await store('readExercises');
      assert.equal(library.length,3);
      assert.notEqual(library.find(row=>row.name==='Separate press').id,'press');
      assert.equal(await reps(0).inputValue(),'1.2');
      await $('workout-save').press('Enter');await focused(await kg(0).getAttribute('id'));
      const inputLayout=await kg(0).evaluate(el=>{
        const style=getComputedStyle(el), r=el.getBoundingClientRect();
        const error=document.getElementById(el.getAttribute('aria-describedby')).getBoundingClientRect();
        const canvas=document.createElement('canvas').getContext('2d');
        canvas.font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return {width:r.width,height:r.height,top:r.top,errorBottom:error.bottom,errorWidth:error.width,
          room:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight), needed:canvas.measureText('999.99').width};
      });
      console.log('Invalid input layout:',width,JSON.stringify(inputLayout));
      assert.ok(inputLayout.height>=44 && inputLayout.width>=44 && inputLayout.room>=inputLayout.needed);
      assert.ok(inputLayout.errorWidth>inputLayout.width && inputLayout.top>=0 && inputLayout.errorBottom<=await page.locator('main').evaluate(el=>el.getBoundingClientRect().bottom));
      assert.equal(await kg(0).getAttribute('aria-invalid'),'true');await capture('invalid-kg');
      await kg(0).fill('37,5');await $('workout-save').click();await focused(await reps(0).getAttribute('id'));await capture('invalid-reps');
      await reps(0).fill('8');
      await page.getByRole('button',{name:/Add set to Exercise 1/}).click();
      const secondSlot=await kg(1).getAttribute('id');await focused(secondSlot);
      await kg(1).fill('20');await reps(1).fill('15');
      await options(slots.nth(1)).press('Space');await command('Move up').press('Enter');
      assert.equal(await kg(0).getAttribute('id'),secondSlot);
      await addExercise.click();await choose();
      await kg(2).fill('999.99');await reps(2).fill('999');
      await slots.nth(2).evaluate(row=>row.scrollIntoView({block:'center',behavior:'instant'}));
      assert.ok(await slots.nth(2).evaluate(row=>[...row.querySelectorAll('input,button')].every(el=>{
        const r=el.getBoundingClientRect();
        if(r.width<44 || r.height<44) return false;
        if(el.tagName!=='INPUT') return true;
        const css=getComputedStyle(el), ctx=document.createElement('canvas').getContext('2d');ctx.font=css.font;
        return ctx.measureText(el.value).width<=el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
      })));
      await capture('max-numbers');
      await kg(2).fill('17.25');await reps(2).fill('12');
      const repeat=page.locator('.workout-occurrence').nth(1).locator('.workout-occurrence-head');
      const repeatOptions=await options(repeat).getAttribute('id');
      await options(repeat).press('Enter');await command('Move up').press('Enter');await focused(repeatOptions);
      await fit();
      assert.equal(await kg(1).getAttribute('id'),secondSlot);
      await options(slots.nth(1)).press('Enter');await command('Remove').press('Enter');
      await command('Remove').press('Enter');
      assert.equal(await slots.count(),2);
      await kg(1).focus();await page.evaluate(()=>history.back());
      await $('workout-keep').waitFor();await page.keyboard.press('Escape');await focused(await kg(1).getAttribute('id'));
      await store('createExercise','temporary',{name:'Temporary',category:'Push'});
      await addExercise.click();await page.locator('[data-exercise-id=temporary]').click();await $('exercise-pick').click();
      await kg(2).fill('10');await reps(2).fill('5');
      await page.evaluate(()=>new Promise((resolve,reject)=>{
        const request=indexedDB.open(`spottr-s01:${location.pathname}`);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const db=request.result,tx=db.transaction('exercises','readwrite');
          tx.objectStore('exercises').delete('temporary');
          tx.oncomplete=()=>{db.close();resolve();};
          tx.onabort=()=>{db.close();reject(tx.error);};
        };
      }));
      await $('workout-save').click();await focused('workout-save-error');
      assert.match(await $('workout-save-error').innerText(),/linked exercise is unavailable/);
      assert.deepEqual(await store('readPersonalTemplate',draft.id),draft);
      assert.equal(await kg(2).inputValue(),'10');
      await options(page.locator('.workout-occurrence-head').nth(2)).click();await command('Remove').click();await command('Remove').click();
      await page.evaluate(()=>{
        const original=IDBObjectStore.prototype.add;window.lineupReceipts=[];
        IDBObjectStore.prototype.add=function(value,...args){
          const request=original.call(this,value,...args);
          if (this.name==='meta' && args[0]?.startsWith('workout:intent:')) {
            window.lineupReceipts.push(args[0]);
            if (window.lineupReceipts.length===1) request.addEventListener('success',()=>this.transaction.abort(),{once:true});
            else IDBObjectStore.prototype.add=original;
          }
          return request;
        };
      });
      if (width===320) await page.setViewportSize({width,height:300});
      await $('workout-save').click();await focused('workout-save-error');
      assert.deepEqual(await store('readPersonalTemplate',draft.id),draft);
      assert.ok(await recoveryVisible());await capture('retry-before-tab');
      await page.keyboard.press('Tab');await focused('workout-save');await page.keyboard.press('Enter');
      await text('17.25 kg × 12 reps');await text('37.5 kg × 8 reps');
      if (width===320) await page.setViewportSize({width,height:568});
      const promoted=await store('readPersonalTemplate',draft.id);
      assert.equal(promoted.state,'ready');assert.equal(promoted.revision,2);
      assert.deepEqual(promoted.rows.map(r=>[r.exerciseId,r.slots[0].targetKg,r.slots[0].targetReps]),[['press',17.25,12],['press',37.5,8]]);
      assert.notEqual(promoted.rows[0].key,promoted.rows[1].key);
      assert.notEqual(promoted.rows[0].slots[0].key,promoted.rows[1].slots[0].key);
      const lineupReceipts=await page.evaluate(()=>window.lineupReceipts);
      assert.equal(lineupReceipts.length,2);assert.equal(lineupReceipts[0],lineupReceipts[1]);
      assert.deepEqual(await store('read'),execution);
      assert.equal((await page.reload()).fromServiceWorker(),true);await text('37.5 kg × 8 reps');
      await $('workout-detail-back').click();await focused(`workout-row-${draft.id}`);
      await $('workout-demo').click();await heading('Chest press');
      assert.equal(await page.locator('.primary-rail').isVisible(),false);
      await $('home').click();await $('open').waitFor();assert.match(await $('open').innerText(),/Resume workout/);
      let {current}=await store('read');
      while (current.phase==='ready') current=(await store('change',current,'skip-exercise')).session;
      await store('change',current,'finish');await store('start');
      const frozen=await store('read'), shared=await store('readExercises');
      assert.equal(frozen.history.length,1);assert.ok(frozen.current);
      await $('rail-exercises').click();await heading('Exercises');await text('All gyms · On this device');
      assert.equal(await $('exercise-picker-cancel').count(),0);
      const remove=(table,...keys)=>page.evaluate(([table,keys])=>new Promise((resolve,reject)=>{
        const request=indexedDB.open(`spottr-s01:${location.pathname}`);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const db=request.result,tx=db.transaction(table,'readwrite');
          for (const key of keys) tx.objectStore(table).delete(key);
          tx.oncomplete=()=>{db.close();resolve();};
          tx.onabort=()=>{db.close();reject(tx.error);};
        };
      }),[table,keys]);
      await $('rail-workouts').click();await $(`workout-row-${draft.id}`).click();
      const duplicate=async()=>{await $('workout-duplicate').click();await $('workout-copy-name').waitFor();};
      await duplicate();await text(`From ${promoted.name} · No gym`);await text('2 exercises · 2 sets');await fit();
      await $('workout-copy-name').fill('Pier plan');
      await $('workout-copy-gym').selectOption({label:'Yard · West Pier'});
      assert.equal(await $('workout-copy-gym').inputValue(),'west');
      assert.equal(await $('workout-copy-choice').innerText(),'Yard · West Pier');
      await remove('gyms','west');
      await $('workout-copy-save').click();await focused('workout-copy-gym');
      assert.equal(await $('workout-copy-gym').inputValue(),'');
      assert.equal(await $('workout-copy-name').inputValue(),'Pier plan');
      assert.equal(await $('workout-copy-gym').locator('option[value=west]').count(),0);
      assert.deepEqual(await store('readPersonalTemplates'),[promoted]);
      await store('createGym','west',{name:'Yard',address:'West Pier'});
      await store('createGym','west-marker',{name:'Yard · West Pier',address:''});
      await $('workout-copy-cancel').click();await focused('workout-duplicate');await duplicate();
      const chooser=$('workout-copy-gym'), confirmation=$('workout-copy-choice');
      assert.equal(await chooser.inputValue(),'');
      const westLabel=await chooser.locator('option[value=west]').innerText();
      const markerLabel=await chooser.locator('option[value=west-marker]').innerText();
      assert.notEqual(westLabel,markerLabel,'Cross-field gym labels must be distinct');
      await chooser.selectOption({label:westLabel});
      assert.equal(await chooser.inputValue(),'west');
      assert.equal(await confirmation.innerText(),westLabel);
      await chooser.selectOption({label:markerLabel});
      assert.equal(await chooser.inputValue(),'west-marker');
      assert.equal(await confirmation.innerText(),markerLabel);
      await $('workout-copy-name').fill('Pier plan');
      await page.evaluate(()=>{
        const original=IDBObjectStore.prototype.add;window.copyAttempts=[];
        IDBObjectStore.prototype.add=function(value,key,...args){
          const request=original.call(this,value,key,...args);
          if (this.name==='meta' && key?.startsWith('workout:intent:')) {
            window.copyAttempts.push([key,value]);
            if (window.copyAttempts.length===1) request.addEventListener('success',()=>this.transaction.abort(),{once:true});
            else IDBObjectStore.prototype.add=original;
          }
          return request;
        };
      });
      await $('workout-copy-save').click();await focused('workout-copy-error');
      await text('Copy not confirmed saved. Your choices are still here. Try again.');
      assert.deepEqual(await store('readPersonalTemplates'),[promoted]);
      assert.equal(await chooser.inputValue(),'west-marker');
      assert.equal(await confirmation.innerText(),markerLabel);
      await page.keyboard.press('Tab');await focused('workout-copy-save');await page.keyboard.press('Enter');
      await heading('Pier plan');await page.waitForFunction(()=>document.activeElement.matches('h1') && document.activeElement.textContent==='Pier plan');
      assert.equal(await $('status').textContent(),'Copy saved.');await text(markerLabel);await fit();
      const [firstAttempt,retryAttempt,...extra]=await page.evaluate(()=>window.copyAttempts);
      assert.ok(firstAttempt);assert.deepEqual(retryAttempt,firstAttempt);assert.deepEqual(extra,[]);
      const all=await store('readPersonalTemplates'), copied=all.find(r=>r.id!==promoted.id);
      assert.equal(all.length,2);assert.equal(copied.revision,1);assert.equal(copied.gymId,'west-marker');
      assert.deepEqual(JSON.parse(firstAttempt[1]),[copied.id,{kind:'copy',sourceId:promoted.id,sourceRevision:promoted.revision,fields:{name:'Pier plan',gymId:'west-marker'}}]);
      const plan=rows=>rows.map(r=>[r.exerciseId,r.slots.map(s=>[s.targetKg,s.targetReps])]);
      const keys=rows=>rows.flatMap(r=>[r.key,...r.slots.map(s=>s.key)]);
      assert.deepEqual(plan(copied.rows),plan(promoted.rows));
      assert.equal(new Set([...keys(copied.rows),...keys(promoted.rows)]).size,8);
      assert.deepEqual(await store('readPersonalTemplate',draft.id),promoted);
      assert.deepEqual(await store('readExercises'),shared);
      assert.deepEqual(await store('read'),frozen);
      assert.equal((await store('readGyms')).selection.id,'east');
      assert.equal((await page.reload()).fromServiceWorker(),true);await heading('Pier plan');
      assert.deepEqual(await store('readPersonalTemplate',copied.id),copied);
      await $('workout-detail-back').click();await focused(`workout-row-${copied.id}`);
      await page.evaluate(()=>history.forward());await heading('Pier plan');
      assert.equal(await $('workout-copy-save').count(),0);
      await $('workout-detail-back').click();await focused(`workout-row-${copied.id}`);
      const cold=await context.newPage();
      cold.setDefaultTimeout(6000);
      try {
        const response=await cold.goto(page.url());
        assert.equal(response.fromServiceWorker(),true);
        await cold.locator('#rail-workouts').click();
        await cold.locator(`#workout-row-${copied.id}`).click();
        await cold.getByRole('heading',{level:1,name:'Pier plan',exact:true}).waitFor();
        await cold.getByText(markerLabel,{exact:true}).waitFor();
        await cold.getByText('37.5 kg × 8 reps',{exact:true}).waitFor();
      } finally {await cold.close();}
      await $(`workout-row-${promoted.id}`).click();await heading(promoted.name);
      await duplicate();await $('workout-copy-gym').selectOption('east');
      // Simulate another owner revising the exact source while the chooser is open.
      const changed=await store('savePersonalTemplate',{id:promoted.id,operationId:'copy-race',expectedRevision:promoted.revision,name:'Updated original',gymId:null,
        rows:promoted.rows.map(r=>({...r,slots:r.slots.map(s=>({key:s.key,kg:String(s.targetKg),reps:String(s.targetReps)}))}))});
      assert.equal(changed.status,'saved');
      await $('workout-copy-save').click();await focused('workout-copy-error');
      assert.match(await $('workout-copy-error').innerText(),/Original workout changed/);
      assert.equal(await $('workout-copy-save').isVisible(),false);
      assert.equal((await store('readPersonalTemplates')).length,2);
      await $('workout-copy-cancel').click();await heading('Updated original');await focused('workout-duplicate');
      await duplicate();await $('workout-copy-gym').selectOption('east');
      await remove('meta',`workout:personal:${promoted.id}`);
      await $('workout-copy-save').click();await focused('workout-copy-error');
      await text('Workout unavailable. No copy was confirmed.');
      await $('workout-copy-cancel').click();await heading('Workout unavailable');
      await $('workout-detail-back').click();await $('workouts-count').waitFor();
      await store('savePersonalTemplate',{id:'gym-free',operationId:'gym-free-seed',expectedRevision:null,name:'Gym-free source',gymId:null,rows});
      await remove('gyms','east','west','west-marker','long-gym');
      await page.reload();await $('workout-row-gym-free').click();await duplicate();
      await text('No gyms saved. Add one from Home, then duplicate again.');
      assert.equal(await $('workout-copy-save').isVisible(),false);await fit();
      await $('workout-copy-cancel').click();await focused('workout-duplicate');
      await $('workout-detail-back').click();await focused('workout-row-gym-free');
      assert.deepEqual(await store('read'),frozen);
      assert.deepEqual(await store('readPersonalTemplate',copied.id),copied);
      const existing=(await store('read')).current;
      await $('workout-row-gym-free').click();await heading('Gym-free source');
      assert.equal(await $('workout-start').textContent(),'Resume workout');
      await $('workout-start').click();await $('start').waitFor();
      assert.deepEqual((await store('read')).current,existing);
      let remaining=existing;
      while (remaining.phase==='ready') remaining=(await store('change',remaining,'skip-exercise')).session;
      await store('change',remaining,'finish');
      await $('home').click();await $('rail-workouts').click();
      await store('createExercise','will-disappear',{name:'Temporary press',category:'Push'});
      await store('savePersonalTemplate',{id:'missing-link',operationId:'missing-link-seed',expectedRevision:null,name:'Missing link check',gymId:null,
        rows:[{...rows[0],exerciseId:'will-disappear'}]});
      await page.reload();await $('workout-row-missing-link').click();await $('workout-start').waitFor();
      await remove('exercises','will-disappear');
      await $('workout-start').click();await text('Exercise unavailable. Review the workout before starting.');
      assert.equal((await store('read')).current,undefined);
      await page.getByRole('button',{name:'Reload workout'}).click();await heading('Missing link check');
      assert.equal(await $('workout-start').count(),0);
      await $('workout-detail-back').click();await heading('Workouts');
      await store('createGym','separate-active',{name:'Other gym',address:'Pier 9'});
      await store('setActiveGym',(await store('readGyms')).selection,'separate-active');
      await store('createGym','session-gym',{name:'Frozen gym',address:'Pier 3'});
      await page.evaluate(async()=>{
        const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
        await window.fixtureStore.createExercise('frozen-exercise',{name:'Frozen press',setup:'Seat three',category:'Push'},
          [{key:'frozen-photo',kind:'photo',width:16,height:16,blob}]);
      });
      const personal={id:'session-plan',operationId:'session-seed',expectedRevision:null,name:'Personal session',gymId:'session-gym',
        rows:rows.map(r=>({...r,exerciseId:'frozen-exercise'}))};
      await store('savePersonalTemplate',personal);
      await page.reload();await $('workout-row-session-plan').click();await heading('Personal session');
      await $('workout-start').waitFor();
      await store('savePersonalTemplate',{...personal,operationId:'session-race',expectedRevision:1,name:'Frozen plan'});
      await $('workout-start').click();await text('Workout changed. Review again.');
      assert.equal((await store('read')).current,undefined);
      await page.getByRole('button',{name:'Reload workout'}).click();await heading('Frozen plan');
      await $('workout-start').click();await heading('Frozen press');await $('start').waitFor();await fit();
      const started=await store('read'), snap=started.current;
      assert.equal(snap.source.id,'session-plan');assert.equal(snap.source.revision,2);
      assert.deepEqual(snap.plan,{name:'Frozen plan',gym:'Frozen gym',gymId:'session-gym',gymAddress:'Pier 3'});
      assert.deepEqual(snap.lineup.map(r=>[r.sourceKey,r.exerciseId,r.exercise,r.setup,r.media[0].key,r.slots.map(s=>[s.sourceKey,s.targetKg,s.targetReps])]),[
        ['pass-one','frozen-exercise','Frozen press','Seat three','frozen-photo',[['warm',20,15],['work',37.5,8]]],
        ['pass-two','frozen-exercise','Frozen press','Seat three','frozen-photo',[['drop',17.25,12]]]]);
      assert.equal(new Set(snap.lineup.map(r=>r.id)).size,2);
      const changedSource=await store('savePersonalTemplate',{...personal,operationId:'after-start',expectedRevision:2,name:'New title',gymId:null,rows:[]});
      await store('editExercise','frozen-exercise',1,{name:'New press',category:'Pull'},[]);
      await store('editGym','session-gym',1,{name:'New gym',address:'Pier 4'});
      assert.deepEqual((await store('read')).current,snap);
      assert.equal(await page.evaluate(async()=> (await window.fixtureStore.readMediaAsset('frozen-photo')).blob.size>0),true);
      const resumeLayout=async (tab,title,key)=>{
        await tab.getByRole('heading',{name:title,exact:true,level:1}).waitFor();
        await tab.locator('#my-gyms b').getByText('Other gym',{exact:true}).waitFor();
        assert.equal(await tab.locator('#my-gyms small').textContent(),'Workout: Frozen gym');
        assert.match(await tab.locator('#open').innerText(),/^Resume workout/);
        assert.ok(await tab.evaluate(()=>{
          const h=document.querySelector('.art h1').getBoundingClientRect();
          const art=document.querySelector('.art img')?.getBoundingClientRect();
          const resume=document.querySelector('#open').getBoundingClientRect();
          const titleFits=art?h.right<=art.left:h.right<=document.querySelector('.art').getBoundingClientRect().right;
          return titleFits && h.bottom<=resume.top && resume.bottom<=innerHeight &&
            document.documentElement.scrollWidth<=innerWidth;
        }));
        if (evidence) await tab.screenshot({path:join(evidence,`${width}-resume-${key}.png`)});
      };
      const resumed=await context.newPage();
      try {
        assert.equal((await resumed.goto(page.url())).fromServiceWorker(),true);
        await resumeLayout(resumed,'Frozen plan','short');
        await resumed.getByText('Frozen gym',{exact:true}).waitFor();
        await resumed.locator('#open').click();
        await resumed.getByRole('heading',{name:'Frozen press',exact:true}).waitFor();
        await resumed.getByText('Seat three',{exact:true}).waitFor();
        const winner=await resumed.evaluate(async()=>{
          const store=await (await import('./save.mjs')).openWorkoutStore();
          return store.startPersonal('missing-link',1);
        });
        assert.equal(winner.status,'active');assert.deepEqual(winner.session,snap);
        await resumed.locator('#adjust').click();
        await resumed.locator('#kg').fill('25');await resumed.locator('#reps').fill('10');
        await resumed.locator('#apply').click();
        await resumed.locator('#start').waitFor();
        await resumed.locator('#save-template').click();
        await resumed.locator('#copy-receipt').getByText('No matching template slot.',{exact:true}).waitFor();
        assert.equal(await resumed.locator('#save-template').count(),0);
      } finally {await resumed.close();}
      const adjusted=(await store('read')).current;
      assert.equal(adjusted.overrides[snap.setId].targetKg,25);
      assert.deepEqual(await store('decide',adjusted,{kind:'ready'},true),{stale:true});
      assert.deepEqual(await store('readPersonalTemplate',personal.id),changedSource.template);
      assert.deepEqual((await store('read')).template,started.template);
      assert.deepEqual((await store('read')).history,started.history);
      let session=adjusted;
      await store('editGym','session-gym',2,{name:'Frozen gym',address:'Pier 3'});
      for (const [key,title] of [['long','Frozen strength plan for the second training block'],['unbroken','FrozenStrengthPlanForTheSecondTrainingBlock']]) {
        while(session.phase==='ready') session=(await store('change',session,'skip-exercise')).session;
        await store('change',session,'finish');
        const id=`title-${key}`;
        await store('savePersonalTemplate',{...personal,id,name:title,operationId:id,rows:rows.map(r=>({...r,exerciseId:'press'}))});
        await page.reload();await $('rail-workouts').click();await $(`workout-row-${id}`).click();
        await $('workout-start').click();await $('start').waitFor();
        session=(await store('read')).current;
        const cold=await context.newPage();
        try {
          assert.equal((await cold.goto(page.url())).fromServiceWorker(),true);
          await resumeLayout(cold,title,key);
        } finally {await cold.close();}
      }
      assert.deepEqual(errors,[]);
      await context.close();
      console.log(`Chrome ${browser.version()} ${width}px: offline metadata, lineup, copy, demo, personal Start, stale revision, exact frozen identities/targets/media, cold Resume, removed source fails closed`);
    }
  } finally {await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});