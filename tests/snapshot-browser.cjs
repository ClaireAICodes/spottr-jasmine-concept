const assert = require('node:assert/strict');

async function exerciseSnapshots({browser,url,abortNext,blockWrites}) {
  const ctx = await browser.newContext({serviceWorkers:'block'});
  try {
    await ctx.route(url,route => route.fulfill({contentType:'text/html',body:'<!doctype html><title>Snapshot seam</title>'}));
    const a = await ctx.newPage(), b = await ctx.newPage();
    async function open(page) {
      await page.goto(url);
      await page.evaluate(async () => {
        window.store = await (await import('./save.mjs')).openWorkoutStore();
        window.offer = (await import('./template.mjs')).templateOffer;
      });
    }
    const call = (page,method,...args) => page.evaluate(([name,args])=>store[name](...args),[method,args]);
    // A future authoring lane would write this canonical template; seed it here only.
    const seed = template => b.evaluate(template => new Promise((resolve,reject) => {
      const req = indexedDB.open(`spottr-s01:${location.pathname}`);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction('meta','readwrite');
        tx.objectStore('meta').put(template,'template:demo-upper');
        tx.oncomplete = () => {db.close();resolve();};
        tx.onabort = () => {db.close();reject(tx.error);};
      };
    }),template);
    await open(a); await open(b);
    const demo = await call(a,'readTemplatePreview');
    assert.equal(demo.rows[0].setup,'Seat 4. Keep wrists straight.');
    const linkedDemo = {name:'Updated demo press',setup:'Seat 12',category:'Upper'};
    assert.equal((await call(a,'createExercise',demo.rows[0].exerciseId,linkedDemo)).status,'saved');
    assert.equal((await call(b,'readTemplatePreview')).rows[0].setup,'Seat 12');
    assert.deepEqual((await call(b,'read')).template,demo);
    const old = {name:'Old press',setup:'Old seat\nOld grip',category:'Old category'};
    const next = {name:'New press',setup:'New seat\nNew grip',category:'New category'};
    const sameName = {...old,setup:'Independent seat'};
    assert.equal((await call(a,'createExercise','original',old)).status,'saved');
    assert.equal((await call(a,'copyExercise','copy','original',1,sameName)).status,'saved');
    const row = (key,exerciseId) => ({key,exerciseId,exercise:'Stale inline text',setup:'Stale setup',extra:{keep:true},
      slots:[{key:'one',targetKg:40,targetReps:8,extra:true}]});
    const canonical = {id:'demo-upper',revision:7,extra:'keep',rows:[row('a','original'),row('b','original'),row('c','copy')]};
    await seed(canonical);
    const preview = page => call(page,'readTemplatePreview');
    const display = rows => rows.map(({exercise,setup,category})=>[exercise,setup,category]);
    const text = ({name,setup,category}) => [name,setup,category];
    assert.deepEqual(display((await preview(a)).rows),[text(old),text(old),text(sameName)]);
    await abortNext(a,'add','sessions');
    await assert.rejects(call(a,'start'),/abort|TransactionInactiveError/i);
    assert.equal(await a.evaluate(() => abortedAfterRequest),1);
    assert.deepEqual(await call(b,'read'),{current:undefined,history:[],template:canonical});
    let active = await call(a,'start');
    assert.deepEqual(display(active.lineup),[text(old),text(old),text(sameName)]);
    assert.deepEqual(active.source,canonical);
    assert.equal(new Set(active.lineup.map(r=>r.id)).size,3);
    assert.equal(new Set(active.lineup.flatMap(r=>r.slots.map(s=>s.id))).size,3);
    const log = async (session,kg) => {
      for (const action of ['start','end','commit']) session = (await call(a,'change',session,action,{kg,reps:'9'})).session;
      return session;
    };
    active = await log(active,'50');
    assert.equal(active.result.best,null);
    assert.equal((await call(b,'editExercise','original',1,next)).status,'saved');
    assert.deepEqual(display((await preview(b)).rows),[text(next),text(next),text(sameName)]);
    await open(a);
    assert.deepEqual(await call(a,'start'),active);
    assert.deepEqual((await call(a,'read')).current,active);
    async function accept(session,kind) {
      const proposal = await a.evaluate(([session,kind])=>offer(session,kind),[session,kind]);
      assert.ok(proposal);
      return (await call(a,'decide',session,proposal,true)).session;
    }
    active = await accept(active,'rest');
    active = (await call(a,'change',active,'move',{id:active.lineup[2].id,direction:-1})).session;
    active = await accept(active,'order');
    const updated = structuredClone(canonical);
    updated.revision = 9;
    Object.assign(updated.rows[0].slots[0],{targetKg:50,targetReps:9});
    [updated.rows[1],updated.rows[2]] = [updated.rows[2],updated.rows[1]];
    assert.deepEqual((await call(b,'read')).template,updated);
    assert.deepEqual(await call(b,'readExercise','original'),{id:'original',revision:2,bib:2,origin:'personal',...next});

    const broken = structuredClone(updated);
    broken.rows[0].exerciseId = 'missing';
    broken.rows[0].exercise = sameName.name;
    await seed(broken);
    await assert.rejects(preview(b),/exercise.*missing/i);
    assert.deepEqual(await call(b,'start'),active);
    active = (await call(a,'change',active,'stop')).session;
    while (active.phase === 'ready') active = (await call(a,'change',active,'skip-set')).session;
    const finished = (await call(a,'change',active,'finish')).session;
    await open(a);
    assert.deepEqual((await call(a,'read')).history,[finished]);
    assert.deepEqual(display(finished.lineup),[text(old),text(old),text(sameName)]);
    await assert.rejects(call(a,'start'),/exercise.*missing/i);
    assert.deepEqual(await call(a,'read'),{current:undefined,history:[finished],template:broken});
    await seed(updated);

    // A write already queued on exercises must be visible to start on another tab.
    for (const [page,flag] of [[a,'editQueued'],[b,'startQueued']]) {
      await page.evaluate(flag => {
        const original = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(names,mode,...options) {
          const tx = original.call(this,names,mode,...options);
          if (mode === 'readwrite' && (flag === 'editQueued' ? names.includes('exercises') : names.includes('sessions'))) window[flag] = true;
          return tx;
        };
      },flag);
    }
    await blockWrites(b,'exercises');
    await b.evaluate(() => {window.startQueued = false;});
    const newer = {...next,setup:'Latest setup'};
    const edit = call(a,'editExercise','original',2,newer);
    // Confirm transaction creation (not edit completion) before the competing start.
    // This also rules out a harness race between independent Playwright calls.
    await a.waitForFunction(() => window.editQueued === true);
    const started = call(b,'start');
    await b.waitForFunction(() => window.startQueued === true);
    await b.evaluate(() => {window.releaseWrites = true;});
    assert.equal((await edit).status,'saved');
    let fresh = await started;
    assert.deepEqual(display(fresh.lineup),[text(newer),text(sameName),text(newer)]);
    assert.deepEqual(fresh.source,updated);
    assert.deepEqual((await call(b,'read')).history,[finished]);
    fresh = await log(fresh,'60');
    assert.deepEqual(fresh.result.best,{kg:50,total:450});
    assert.equal(fresh.result.weight,true);
    fresh = (await call(a,'change',fresh,'stop')).session;
    assert.equal(fresh.lineup.find(r=>r.slots.some(s=>s.id===fresh.setId)).exerciseId,'copy');
    fresh = await log(fresh,'60');
    assert.equal(fresh.result.best,null);
    console.log('S03b: real IDB preview/start, Rest rename, History, consent, missing/repeated refs, serialized start and PR isolation PASS');
  } finally {await ctx.close();}
}
module.exports = {exerciseSnapshots};
