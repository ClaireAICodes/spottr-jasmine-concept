const assert = require('node:assert/strict');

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

module.exports={exercisePersonalConsent};
