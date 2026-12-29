const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseCloseout({browser,url,evidence,abortNext}) {
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const page = await ctx.newPage();
    const $ = selector => page.locator(selector);
    const click = id => $('#'+id).click();
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await click('history');
    await $('text=No finished workouts yet.').waitFor();
    await page.goBack();
    await page.waitForFunction(() => document.activeElement.id === 'history');
    await click('open');
    await click('home');
    await click('history');
    await $('text=No finished workouts yet.').waitFor();
    await click('home');
    assert.match(await $('#open').innerText(),/Resume/);
    await click('open');
    for (let i=0;i<4;i++) {await click('skip');await click('omit');}
    await $('summary').filter({hasText:'Review sets'}).waitFor();
    await click('queue'); await click('close');
    await abortNext(page,'delete','meta','active');
    await click('finish');
    await page.waitForFunction(() => document.activeElement.textContent === 'Workout not finished. Your set choices are safe.');
    assert.equal(await page.evaluate(() => window.abortedAfterRequest),1);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => {
      const active=document.activeElement, rect=active.getBoundingClientRect();
      return active.id==='finish' && rect.top>=0 && rect.bottom<=innerHeight && getComputedStyle(active).outlineStyle!=='none';
    }),true);
    if (evidence) await page.screenshot({path:join(evidence,'s02c-short-retry.png')});
    await page.keyboard.press('Enter');
    await page.getByRole('heading',{name:'Workout saved'}).waitFor();
    assert.match(await $('.closeout-score').innerText(),/0 kg/);
    assert.match(await $('.closeout-score').innerText(),/No personal records/);
    assert.equal(await $('.closeout-banner img').count(),0);
    await click('history');
    await $('details[open] .closeout-ledger').waitFor();
    assert.equal(await $('.closeout-ledger tbody tr').count(),10);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await page.goBack();
    await page.getByRole('heading',{name:'Workout saved'}).waitFor();
    await page.reload();
    await click('history');
    await $('summary').waitFor();
    assert.equal(await $('details[open]').count(),0);
    console.log('Offline finish abort/retry, all skipped, History routing and reload PASS');
  } finally {await ctx.close();}
  await mixedArchive({browser,url,evidence});
}
// Seed the approved fixture at the durable boundary. Finish itself, navigation,
// retry and every view use real app code and the offline shell.
async function mixedArchive({browser,url,evidence}) {
  const start = Date.UTC(2026,1,1,9);
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const $ = selector => page.locator(selector);
    const click = id => $('#'+id).click();
    await page.goto(url);
    await $('#open').waitFor();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const removed = await page.evaluate(async start => {
      const {newSession} = await import('./workout.mjs');
      const opening = indexedDB.open(`spottr-s01:${location.pathname}`,1);
      const db = await new Promise((ok,no)=>{opening.onsuccess=()=>ok(opening.result);opening.onerror=no;});
      const tx = db.transaction(['meta','sessions','sets'],'readwrite');
      const done = new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no;});
      const mix = newSession('mixed',start);
      const other = newSession('newer',start+3600000);
      other.plan = {...other.plan,name:'A later workout'};
      const actuals = [[85,8,true,true],null,[75,8],[55,10],[55,10],[50,11],null,null,[17.5,12],[15,12]];
      mix.overrides = {[mix.setId]:{targetKg:75,targetReps:8}};
      let first;
      mix.lineup.flatMap(row=>row.slots).forEach(({id},i) => {
        const data = actuals[i];
        mix.marks[id] = data?'logged':'skipped';
        if (!data) return;
        const [kg,reps,weight=false,volume=false] = data;
        const row = {id,sessionId:mix.id,result:{kg,reps,total:kg*reps,weight,volume}};
        tx.objectStore('sets').add(row);
        first ??= row;
      });
      for (const {id} of other.lineup.flatMap(row=>row.slots)) other.marks[id]='skipped';
      tx.objectStore('sessions').add({...mix,phase:'finish'});
      tx.objectStore('sessions').add({...other,phase:'completed',end:other.start+3759000});
      tx.objectStore('meta').put(mix.id,'active');
      await done;db.close();return first;
    },start);
    await ctx.setOffline(true);
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await page.clock.setFixedTime(start+2052000);
    await click('open');
    await page.getByRole('heading',{name:'Finish workout?'}).waitFor();
    assert.equal(await $('.closeout-banner').getByText('Duration',{exact:false}).count(),0);
    assert.match(await $('.closeout-score').innerText(),/3,320 kg/);
    assert.equal(await $('.closeout-review[open]').count(),0);
    if (evidence) await page.screenshot({path:join(evidence,'s02c-short-mixed-preview.png')});
    // Let the transaction commit but report an uncertain outcome to the caller.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function(key) {
        const result = original.call(this,key);
        if (this.name==='meta' && key==='active') {
          IDBObjectStore.prototype.delete = original;
          const tx=this.transaction;
          tx.oncomplete = () => {window.finishCommitted=true;tx.onabort();};
        }
        return result;
      };
    });
    await click('finish');
    await page.getByRole('heading',{name:'Workout saved'}).waitFor();
    assert.equal(await page.evaluate(()=>window.finishCommitted),true);
    assert.equal(await $('.closeout-marks.print').count(),0);
    assert.match(await $('.closeout-score').innerText(),/Duration 34:12/);
    assert.match(await $('.closeout-score').innerText(),/7 sets logged · 3 skipped/);
    assert.deepEqual(await $('.closeout-score tbody tr').allInnerTexts(),['Completed\t2','Partial\t1','Skipped\t1']);
    assert.deepEqual(await $('.closeout-prs span').allInnerTexts(),['Weight PRs: 1','Set volume PRs: 1']);
    if (evidence) await page.screenshot({path:join(evidence,'s02c-short-mixed-receipt.png')});
    await click('history');
    const mixed = $('[data-workout=mixed]');
    await mixed.locator('.closeout-ledger').waitFor();
    assert.deepEqual(await $('.closeout-entry').evaluateAll(rows=>rows.map(r=>[r.dataset.workout,r.open])),[['newer',false],['mixed',true]]);
    assert.equal(await mixed.locator('summary').evaluate(el=>el===document.activeElement),true);
    const first = mixed.locator('.closeout-occurrence tbody tr').first();
    assert.deepEqual(await first.locator('td').allInnerTexts(),['75 kg × 8 reps\nAdjusted','85 kg × 8 reps\n680 kg volume']);
    assert.equal(await mixed.locator('.closeout-flags').innerText(),'Set 1 · Weight PR · Set volume PR');
    assert.equal(await mixed.locator('.closeout-skipped').count(),3);
    await page.setViewportSize({width:1280,height:900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    const [score,ledger] = await Promise.all(['.closeout-score','.closeout-ledger'].map(s=>mixed.locator(s).boundingBox()));
    assert.ok(score.x+score.width<ledger.x);
    if (evidence) await page.screenshot({path:join(evidence,'s02c-wide-history.png'),fullPage:true});
    // The corrupt join stays visible, does not become a zero entry, and recovers on retry.
    const changeSet = (method,row) => page.evaluate(({method,row})=>new Promise((ok,no)=>{
      const opening=indexedDB.open(`spottr-s01:${location.pathname}`,1);
      opening.onerror=no;
      opening.onsuccess=()=>{
        const db=opening.result, tx=db.transaction('sets','readwrite');
        tx.oncomplete=()=>{db.close();ok();};tx.onabort=no;
        tx.objectStore('sets')[method](method==='delete'?row.id:row);
      };
    }),{method,row});
    await changeSet('delete',removed);
    await page.reload();await click('history');
    await page.getByText('Could not load this workout. Try again.',{exact:true}).waitFor();
    assert.equal(await mixed.count(),0);
    assert.equal(await $('[data-workout=newer]').count(),1);
    await changeSet('put',removed);
    await page.getByRole('button',{name:'Retry read'}).click();
    await mixed.locator('summary').waitFor();
    assert.equal(await $('.closeout-entry[open]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Mixed offline receipt, committed-outcome readback, exact older History row, wide ledger and broken join recovery PASS');
  } finally {await ctx.close();}
}

module.exports = {exerciseCloseout};