const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {resolve} = require('node:path');
const baseline = '253cb159f44203ad86542e3703bd964663459fa6';
const open = page => page.evaluate(async () => {
  window.store = await (await import('./save.mjs')).openWorkoutStore();
});
const call = (page,method,...args) => page.evaluate(([method,args]) => store[method](...args),[method,args]);
const snapshot = page => page.evaluate(() => new Promise((ok,no) => {
  const req = indexedDB.open(`spottr-s01:${location.pathname}`);
  req.onerror = () => no(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const names = [...db.objectStoreNames].filter(n => !['exercises','exerciseIntents','mediaAssets'].includes(n));
    const tx = db.transaction(names);
    const rows = names.map(name => {
      const store = tx.objectStore(name);
      return [store.getAllKeys(),store.getAll()];
    });
    tx.oncomplete = () => {db.close();ok({version:db.version,names,rows:rows.map(pair => pair.map(r => r.result))});};
    tx.onabort = () => {db.close();no(tx.error);};
  };
}));

async function exerciseLibrary({browser,url,abortNext}) {
  const ctx = await browser.newContext({serviceWorkers:'block'});
  try {
    await ctx.route(url,route => route.fulfill({contentType:'text/html',body:'<!doctype html><title>Library storage seam</title>'}));
    const old = await ctx.newPage();
    for (const file of ['save.mjs','workout.mjs','template.mjs']) {
      const body = execFileSync('git',['show',`${baseline}:${file}`],{cwd:resolve(__dirname,'..')});
      await old.route(`**/${file}`,route => route.fulfill({contentType:'text/javascript',body}));
    }
    await old.goto(url);
    await open(old);
    await old.evaluate(async () => {
      const selection = (await store.readGyms()).selection;
      await store.createGym('synthetic-gym',{name:'Fictional gym',point:{latitude:1,longitude:2,accuracy:3}});
      await store.setActiveGym(selection,'synthetic-gym');
      await store.setPrCelebrations(true,false);
      async function rest() {
        let workout = await store.start();
        for (const action of ['start','end','commit']) {
          workout = (await store.change(workout,action,{kg:'85',reps:'8'})).session;
        }
        return workout;
      }
      let workout = (await store.change(await rest(),'stop')).session;
      while (workout.phase === 'ready') workout = (await store.change(workout,'skip-set')).session;
      await store.change(workout,'finish');
      await rest();
      await new Promise((ok,no) => {
        const req = indexedDB.open(`spottr-s01:${location.pathname}`,2);
        req.onerror = () => no(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('meta','readwrite');
          tx.objectStore('meta').put({nested:['future',17]},'opaque-future-key');
          tx.oncomplete = () => {window.blocker = db;ok();};
          tx.onabort = () => {db.close();no(tx.error);};
        };
      });
    });
    const before = await snapshot(old);
    const oldRead = await call(old,'read');
    const gyms = await call(old,'readGyms');
    assert.equal(before.version,2);
    assert.equal(oldRead.current.phase,'rest');
    assert.equal(oldRead.history.length,1);
    assert.ok(oldRead.template);
    assert.equal(gyms.selection.id,'synthetic-gym');
    const a = await ctx.newPage();
    await a.goto(url);
    await assert.rejects(open(a),/upgrade blocked/i);
    await old.close();
    await open(a);
    const b = await ctx.newPage();
    await b.goto(url);
    await open(b);
    assert.deepEqual(await snapshot(a),{...before,version:4});
    assert.deepEqual(await call(a,'readExercises'),[]);
    await a.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const tx = original.apply(this,args);
        if (tx.mode === 'readwrite' && tx.durability !== 'strict') throw new Error('Not strict');
        return tx;
      };
    });
    const draft = {name:'Ｃafé Press',category:'上半身',setup:'Seat 4\nSlow down'};
    await abortNext(a,'add','exerciseIntents');
    await assert.rejects(call(a,'createExercise','a',draft),/abort/i);
    assert.deepEqual(await call(b,'readExercises'),[]);
    const pair = await Promise.all([call(a,'createExercise','a',draft),call(b,'createExercise','b',draft)]);
    assert.deepEqual(pair.map(x=>x.status),['saved','saved']);
    assert.deepEqual(pair.map(x=>x.exercise.bib).sort(),[1,2]);
    const [original,other] = pair.map(x=>x.exercise);
    assert.notEqual(original.id,other.id);
    assert.deepEqual((await call(a,'readExercises','cafe\u0301')).map(x=>x.bib),[1,2]);
    // Synthetic external writer models metadata supplied by a future/importing slice.
    await b.evaluate(id => new Promise((ok,no) => {
      const req = indexedDB.open(`spottr-s01:${location.pathname}`,4);
      req.onerror = () => no(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('exercises','readwrite');
        const exercises = tx.objectStore('exercises');
        const get = exercises.get(id);
        get.onsuccess = () => exercises.put({...get.result,origin:'imported',targets:[7],pr:{kg:40},sessionIds:['legacy'],future:{keep:true}});
        tx.oncomplete = () => {db.close();ok();};
        tx.onabort = () => {db.close();no(tx.error);};
      };
    }),original.id);
    const imported = await call(b,'readExercise',original.id);
    await assert.rejects(call(a,'copyExercise','no-token',original.id,null,draft),/revision/i);
    assert.equal((await call(a,'copyExercise','not-found','missing',1,draft)).status,'missing');
    await abortNext(a,'add','exerciseIntents');
    await assert.rejects(call(a,'copyExercise','copy',original.id,1,draft),/abort/i);
    assert.equal(await call(b,'readExercise','copy'),undefined);
    assert.deepEqual(await call(b,'readExercise',original.id),imported);
    const copies = await Promise.all([a,b].map(p => call(p,'copyExercise','copy',original.id,1,draft)));
    assert.deepEqual(copies.map(x=>x.status).sort(),['saved','unchanged']);
    const copied = {id:'copy',revision:1,bib:3,...draft,origin:'personal'};
    assert.deepEqual(copies.map(x=>x.exercise),[copied,copied]);
    assert.equal((await call(a,'createExercise','copy',draft)).status,'stale');
    assert.equal((await call(a,'copyExercise','copy',other.id,1,draft)).status,'stale');
    assert.equal((await call(a,'copyExercise','copy',original.id,1,{...draft,setup:'Different'})).status,'stale');
    await abortNext(a,'put','exercises');
    await assert.rejects(call(a,'editExercise',original.id,1,{...draft,name:'Aborted'}),/abort/i);
    assert.deepEqual(await call(b,'readExercise',original.id),imported);
    const edits = await Promise.all([a,b].map((p,i)=>call(p,'editExercise',original.id,1,{...draft,name:`Renamed ${i}`})));
    assert.deepEqual(edits.map(x=>x.status).sort(),['saved','stale']);
    const winner = edits.find(x=>x.status==='saved').exercise;
    assert.deepEqual(winner,{...imported,revision:2,name:`Renamed ${edits.findIndex(x=>x.status==='saved')}`});
    assert.equal((await call(b,'editExercise','missing',1,draft)).status,'missing');
    assert.deepEqual(await call(b,'editExercise',original.id,2,winner),{status:'unchanged',exercise:winner});
    assert.deepEqual(edits.find(x=>x.status==='stale').exercise,winner);
    assert.deepEqual(await call(b,'readExercise',other.id),other);
    assert.deepEqual(await call(b,'readExercise',copied.id),copied);
    assert.equal((await call(a,'copyExercise','stale',original.id,1,draft)).status,'stale');
    const [edited,raced] = await Promise.all([
      call(a,'editExercise',original.id,2,{...draft,name:'New name'}),
      call(b,'copyExercise','race',original.id,2,{...draft,name:winner.name})
    ]);
    assert.equal(edited.status,'saved');
    if (raced.status === 'saved') {
      assert.equal(raced.exercise.name,winner.name);
      assert.equal(raced.exercise.bib,4);
    } else {
      assert.equal(raced.status,'stale');
      assert.deepEqual(raced.exercise,edited.exercise);
      assert.equal(await call(a,'readExercise','race'),undefined);
    }
    assert.equal(await a.evaluate(() => abortedAfterRequest),3);
    await b.reload();
    await open(b);
    assert.equal((await call(b,'editExercise',copied.id,1,{...draft,name:'Independent copy'})).status,'saved');
    const replay = await call(b,'copyExercise','copy',original.id,1,draft);
    assert.deepEqual(replay,{status:'unchanged',exercise:{...copied,revision:2,name:'Independent copy'}});
    assert.deepEqual(await call(b,'createExercise','a',draft),{status:'unchanged',exercise:edited.exercise});
    assert.deepEqual(await call(b,'read'),oldRead);
    assert.deepEqual(await call(b,'readGyms'),gyms);
    assert.equal(await call(b,'readPrCelebrations'),false);
    assert.deepEqual(await snapshot(b),{...before,version:4});
    console.log('Exercise storage: exact S03a v2→v4, blocked/reopen, strict rollback, concurrent writes, Unicode duplicates and snapshot isolation PASS');
  } finally { await ctx.close(); }
}

module.exports = {exerciseLibrary};
