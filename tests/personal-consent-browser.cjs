const assert = require('node:assert/strict');
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');
async function capture(page,width,name) {
  const dir=process.env.SPOTTR_FIDELITY_EVIDENCE;
  if (!dir) return;
  mkdirSync(dir,{recursive:true});
  await page.screenshot({path:join(dir,`${width}-${name}.png`)});
}

const rows = [
  {key:'first',exerciseId:'press',slots:[{key:'warm',kg:'20',reps:'15'},{key:'work',kg:'35',reps:'8'}]},
  {key:'repeat',exerciseId:'press',slots:[{key:'drop',kg:'17.25',reps:'12'},{key:'backoff',kg:'12',reps:'14'}]},
];
const call = (page,method,...args) => page.evaluate(async ([method,args])=>{
  window.fixtureStore ??= await (await import('./save.mjs')).openWorkoutStore();
  return window.fixtureStore[method](...args);
},[method,args]);
const controls = page => id=>page.locator('#'+id);

async function exercisePersonalConsent({browser,url,abortNext,denyOrigin}) {
  for (const mode of ['accept-rest','accept-ready','decline','ignore','conflict']) {
    const width = mode==='accept-rest'?320:1280;
    const context = await browser.newContext({viewport:{width,height:width===320?568:800},reducedMotion:'reduce'});
    try {
      const page = await context.newPage();
      const $ = controls(page), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.setDefaultTimeout(7000);
      await page.goto(url);
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await context.setOffline(true);denyOrigin(true);
      assert.equal(await page.evaluate(()=>fetch('uncached-consent').then(()=>false,()=>true)),true);
      await call(page,'createExercise','press',{name:'Synthetic press',setup:'Seat two',category:'Push'});
      const draft={id:'personal',name:'Consent plan',gymId:null,rows};
      const {template:source}=await call(page,'savePersonalTemplate',{...draft,operationId:'seed',expectedRevision:null});
      const demo=(await call(page,'read')).template;
      const read=()=>call(page,'readPersonalTemplate',draft.id);
      const current=async ()=>(await call(page,'read')).current;
      const start=async () => {
        await $('rail-workouts').click();await $('workout-row-personal').click();await $('workout-start').click();
        await $('start').waitFor();
      };
      await start();
      const frozen=await current();
      await $('queue').click();
      await page.getByRole('button',{name:'Synthetic press · Set 1, Remaining, 17.25 kg × 12',exact:true}).click();
      await $('adjust').click();await $('kg').fill('19');await $('reps').fill('11');await $('apply').click();
      await $('save-template').waitFor();
      assert.equal(await $('target-copy').locator('.lab').textContent(),'Consent plan · No gym · Next time');
      assert.deepEqual(await read(),source);
      const adjusted=await current(), chosen=adjusted.setId;
      assert.equal(chosen,frozen.lineup[1].slots[0].id);
      let expected=structuredClone(source);
      if (mode==='accept-ready') {
        await $('save-template').click();
        await page.getByText('Target saved · 19 kg × 11',{exact:true}).waitFor();
        expected.revision=2;
        Object.assign(expected.rows[1].slots[0],{targetKg:19,targetReps:11});
        assert.deepEqual(await read(),expected);
      }
      await $('start').click();await $('end').click();
      assert.equal(await $('kg').inputValue(),'19');
      if (mode!=='accept-ready') {await $('kg').fill('22');await $('reps').fill('10');}
      await $('commit').click();await $('stop').waitFor();
      const logged=await current();
      assert.equal(logged.lastSetId,chosen);
      assert.deepEqual(Object.keys(logged.results),[chosen]);
      assert.equal(logged.result.kg,mode==='accept-ready'?19:22);
      assert.equal(logged.result.reps,mode==='accept-ready'?11:10);
      assert.deepEqual(logged.lineup,frozen.lineup);
      assert.deepEqual(await read(),expected);
      if (mode==='accept-ready') {
        assert.equal(await $('save-template').count(),0);
      } else {
        await $('save-template').waitFor();
        assert.match(await page.locator('.pair').innerText(),/17\.25 kg × 12\s+→\s+22 kg × 10/);
      }
      if (mode==='accept-rest') {
        await abortNext(page,'put','sessions');
        await $('save-template').click();
        await page.getByText('Template not saved.',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
        assert.equal(await $('stop').isEnabled(),true);
        assert.equal(await $('copy-receipt').count(),0);
        assert.deepEqual(await current(),logged);
        assert.deepEqual(await read(),source);
        const cold=await context.newPage();
        try {
          assert.equal((await cold.goto(url)).fromServiceWorker(),true);
          await controls(cold)('open').click();await controls(cold)('save-template').waitFor();
          assert.deepEqual((await call(cold,'read')).current,logged);
          assert.deepEqual(await call(cold,'readPersonalTemplate',draft.id),source);
        } finally {await cold.close();}
        await page.getByRole('button',{name:'Retry template save',exact:true}).click();
        await page.getByText('Target saved · 22 kg × 10',{exact:true}).waitFor();
        expected.revision=2;
        Object.assign(expected.rows[1].slots[0],{targetKg:22,targetReps:10});
        assert.equal((await current()).revision,logged.revision+1);
      } else if (mode==='decline') {
        await $('keep-template').click();
        await page.getByText('Not updated · 17.25 kg × 12',{exact:true}).waitFor();
      } else if (mode==='conflict') {
        const other=await context.newPage();
        try {
          assert.equal((await other.goto(url)).fromServiceWorker(),true);
          const edit=await call(other,'savePersonalTemplate',{...draft,name:'Edited in other tab',operationId:'race',expectedRevision:1});
          assert.equal(edit.status,'saved');
          expected={...source,name:'Edited in other tab',revision:2};
          assert.deepEqual(edit.template,expected);
          await $('save-template').click();
          await $('copy-receipt').getByText('Template changed elsewhere.',{exact:true}).waitFor();
          assert.equal(await $('save-template').count(),0);
          assert.equal(await page.getByText(/^Target saved ·/).count(),0);
        } finally {await other.close();}
      }
      assert.deepEqual(await read(),expected);
      assert.equal((await page.reload()).fromServiceWorker(),true);
      await $('open').click();await $('stop').waitFor();
      assert.equal(await $('save-template').count(),mode==='ignore'?1:0);
      assert.deepEqual(await read(),expected);
      const resumed=await current();
      assert.deepEqual(resumed.plan,frozen.plan);
      assert.deepEqual(resumed.lineup,frozen.lineup);
      assert.deepEqual(resumed.results,logged.results);
      assert.equal(resumed.saved,logged.saved);
      await $('stop').click();
      for (let i=0;i<3;i++) await $('pass').click();
      await $('finish').click();
      await page.getByRole('heading',{name:'Workout saved',exact:true}).waitFor();
      const after=(await call(page,'read'));
      assert.deepEqual(after.history[0].lineup,frozen.lineup);
      assert.deepEqual(after.history[0].results,logged.results);
      assert.deepEqual(after.template,demo);
      assert.deepEqual(await read(),expected);
      await $('home').click();await start();
      const fresh=await current();
      assert.equal(fresh.source.revision,expected.revision);
      assert.deepEqual(fresh.lineup.map(row=>[row.sourceKey,row.exerciseId,row.slots.map(slot=>[slot.sourceKey,slot.targetKg,slot.targetReps])]),
        [['first','press',[['warm',20,15],['work',35,8]]],['repeat','press',[
          ['drop',mode==='accept-rest'?22:mode==='accept-ready'?19:17.25,mode==='accept-rest'?10:mode==='accept-ready'?11:12],['backoff',12,14]]]]);
      assert.deepEqual(errors,[]);
      console.log(`Offline personal ${mode} ${width}px: exact slot, durable actual, frozen Resume and fresh Start PASS`);
    } finally {denyOrigin(false);await context.close();}
  }
}

async function exercisePersonalOrder({browser,url,abortNext,denyOrigin}) {
  for (const [mode,width] of [['retry',320],['retry',860],['retry',1280],['accept',1280],['decline',320],['ignore',1280],['conflict',1280]]) {
    const context=await browser.newContext({viewport:{width,height:width===320?568:800},reducedMotion:width<1280?'reduce':'no-preference',hasTouch:width<1280});
    try {
      const page=await context.newPage(), $=controls(page), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.setDefaultTimeout(7000);
      await page.goto(url);
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await context.setOffline(true);denyOrigin(true);
      assert.equal(await page.evaluate(()=>fetch('uncached-order').then(()=>false,()=>true)),true);
      await call(page,'read');
      await page.evaluate(async()=>{
        const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
        await window.fixtureStore.createExercise('press',{name:'Synthetic press',setup:'Seat two',category:'Push'},
          [{key:'order-photo',kind:'photo',width:16,height:16,blob}]);
      });
      const draft={id:'personal',name:'Consent plan',gymId:null,rows};
      const {template:source}=await call(page,'savePersonalTemplate',{...draft,operationId:'seed',expectedRevision:null});
      const read=()=>call(page,'readPersonalTemplate',draft.id);
      const state=()=>call(page,'read');
      const media=()=>page.evaluate(async()=>{
        const {blob}=await window.fixtureStore.readMediaAsset('order-photo');
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      });
      const photo=await media(), demo=(await state()).template;
      assert.ok(photo.length);
      const start=async()=>{
        await $('rail-workouts').click();await $('workout-row-personal').click();await $('workout-start').click();
        await $('start').waitFor();
      };
      await start();
      const frozen=(await state()).current;
      await $('skip').click();await $('omit').click();
      await $('start').click();await $('end').click();await $('kg').fill('22');await $('commit').click();
      await $('stop').waitFor();
      await $('queue').click();
      await page.getByRole('button',{name:'Move Synthetic press down',exact:true}).first().click();
      await $('review').click();
      assert.deepEqual(await page.locator('.review tbody td').allTextContents(),
        ['Synthetic press (1)','Synthetic press (2)','Synthetic press (2)','Synthetic press (1)']);
      assert.equal(await page.locator('.stub .lab').textContent(),'Consent plan · No gym · Next time');
      assert.equal(await $('stop').isEnabled(),true);
      const moved=(await state()).current;
      const offer={kind:'order',before:['first','repeat'],after:['repeat','first']};
      assert.deepEqual(moved.order,[frozen.order[1],frozen.order[0]]);
      for (const slot of frozen.lineup[0].slots) assert.equal(moved.marks[slot.id],'skipped');
      assert.deepEqual(Object.keys(moved.results),[frozen.lineup[1].slots[0].id]);
      assert.equal(moved.result.kg,22);
      assert.deepEqual(await read(),source);
      let expected=source;
      const accepted=mode==='accept'||mode==='retry';
      const other=await context.newPage();
      assert.equal((await other.goto(url)).fromServiceWorker(),true);
      try {
        if (accepted) {
          if (mode==='retry') {
            await abortNext(page,'put','sessions');
            await $('keep-template').focus();
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(()=>document.activeElement.id),'save-template');
            await page.keyboard.press('Enter');
            await page.getByText('Template not saved.',{exact:true}).waitFor();
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            const recovery=await page.evaluate(()=>{
              const dock=document.querySelector('.template-review .dock').getBoundingClientRect();
              const boxes=['copy-error','keep-template','save-template'].map(id=>{
                const el=document.getElementById(id), r=el.getBoundingClientRect();
                return {id,top:r.top,bottom:r.bottom,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
              });
              return {focus:document.activeElement.id,dock:dock.top,boxes};
            });
            console.log('Order recovery before Tab:',JSON.stringify(recovery));
            assert.ok(recovery.boxes.every(b=>b.hit && b.top>=6 && b.bottom+6<=recovery.dock));
            assert.equal(recovery.focus,'copy-error');
            assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
            assert.equal(await $('copy-receipt').count(),0);
            assert.deepEqual(await read(),source);
            assert.deepEqual((await state()).current,moved);
            await capture(page,width,'order-recovery');
            await page.keyboard.press('Tab');await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(()=>document.activeElement.id),'save-template');
            await page.keyboard.press('Enter');
          } else await $('save-template').click();
          await page.getByText('Template order saved',{exact:true}).waitFor();
          expected={...source,revision:2,rows:[source.rows[1],source.rows[0]]};
          const saved=(await state()).current;
          assert.equal(saved.revision,moved.revision+1);
          assert.deepEqual(saved.source,expected);
          assert.deepEqual(await call(other,'decide',moved,offer,true),{stale:true});
          assert.deepEqual(await call(other,'decide',saved,offer,true),{stale:true});
          assert.deepEqual((await state()).current,saved);
        } else if (mode==='decline') {
          await $('keep-template').click();await page.getByRole('heading',{name:'Set queue'}).waitFor();
          assert.equal(await $('review').count(),0);
        } else if (mode==='conflict') {
          const edit=await call(other,'savePersonalTemplate',{...draft,name:'Concurrent edit',operationId:'edit',expectedRevision:1});
          expected={...source,name:'Concurrent edit',revision:2};
          assert.deepEqual(edit.template,expected);
          await $('save-template').click();
          await $('copy-receipt').getByText('Template changed elsewhere.',{exact:true}).waitFor();
          assert.equal(await $('save-template').count(),0);
        } else {
          await $('stop').click();await $('start').waitFor();
          assert.deepEqual(await call(other,'decide',moved,offer,true),{stale:true});
        }
        assert.deepEqual(await read(),expected);
      } finally {await other.close();}
      assert.equal((await page.reload()).fromServiceWorker(),true);
      await $('open').click();
      const resumed=(await state()).current;
      for (const field of ['plan','lineup','order','marks','results','saved']) assert.deepEqual(resumed[field],moved[field],field);
      assert.deepEqual(resumed.lineup,frozen.lineup);
      assert.deepEqual(await media(),photo);
      if (mode!=='ignore') await $('stop').click();
      await $('pass').click();await $('finish').click();
      await page.getByRole('heading',{name:'Workout saved',exact:true}).waitFor();
      const closed=await state();
      assert.deepEqual(closed.history[0].lineup,frozen.lineup);
      assert.deepEqual(closed.history[0].results,moved.results);
      assert.deepEqual(closed.template,demo);
      assert.deepEqual(await read(),expected);
      await $('home').click();await start();
      const fresh=(await state()).current;
      assert.equal(fresh.source.revision,expected.revision);
      assert.deepEqual(fresh.lineup.map(row=>[row.sourceKey,row.exerciseId,row.media[0].key,
        row.slots.map(slot=>[slot.sourceKey,slot.targetKg,slot.targetReps])]),(accepted?['repeat','first']:['first','repeat']).map(key=>
        key==='first'?['first','press','order-photo',[['warm',20,15],['work',35,8]]]:['repeat','press','order-photo',[['drop',17.25,12],['backoff',12,14]]]));
      assert.deepEqual(fresh.marks,{});
      assert.deepEqual((await state()).history,closed.history);
      assert.deepEqual(errors,[]);
      console.log(`Offline personal order ${mode} ${width}px: exact order, frozen Resume/History, media and fresh Start PASS`);
    } finally {denyOrigin(false);await context.close();}
  }
}

module.exports={exercisePersonalConsent,exercisePersonalOrder};