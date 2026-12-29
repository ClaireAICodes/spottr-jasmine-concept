const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {resolve} = require('node:path');

const base = '3c827f4447a99a00b2ce49193192146ae52d00d3';
const empty = {id:null,revision:0};
const snapshot = page => page.evaluate(() => new Promise((ok,no) => {
  const req = indexedDB.open(`spottr-s01:${location.pathname}`);
  req.onerror = () => no(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction(['meta','sessions','sets']);
    const rows = [...tx.objectStoreNames].map(name => {
      const store = tx.objectStore(name);
      return [store.getAllKeys(),store.getAll()];
    });
    tx.oncomplete = () => {db.close();ok({version:db.version,rows:rows.map(pair => pair.map(r => r.result))});};
    tx.onabort = () => {db.close();no(tx.error);};
  };
}));

async function exerciseGyms({browser,url,abortNext}) {
  const oldSource = execFileSync('git',['show',`${base}:save.mjs`],{cwd:resolve(__dirname,'..')});
  const ctx = await browser.newContext({serviceWorkers:'block'});
  const open = page => page.evaluate(async () => {
    window.store = await (await import('./save.mjs')).openWorkoutStore();
  });
  const call = (page,method,...args) => page.evaluate(([method,args]) => store[method](...args),[method,args]);
  try {
    // Keep the same real origin/path and DB across code versions; no UI races or worker cache.
    await ctx.route(url,route => route.fulfill({contentType:'text/html',body:'<!doctype html><title>Storage seam</title>'}));
    const old = await ctx.newPage();
    await old.route('**/save.mjs', route => route.fulfill({contentType:'text/javascript',body:oldSource}));
    await old.goto(url);
    await open(old);
    await old.evaluate(async () => {
      await store.setPrCelebrations(true,false);
      let workout = await store.start();
      for (const action of ['start','end','commit','stop']) {
        workout = (await store.change(workout,action,{kg:'85',reps:'8'})).session;
      }
      while (workout.phase === 'ready') workout = (await store.change(workout,'skip-set')).session;
      await store.change(workout,'finish');
      await store.start();
    });
    const before = await snapshot(old);
    const oldRead = await call(old,'read');
    assert.equal(before.version,1);
    assert.equal(oldRead.history.length,1);
    assert.ok(oldRead.template && oldRead.current);
    // Model a connection that does not cooperate with versionchange.
    await old.evaluate(() => new Promise((ok,no) => {
      const req = indexedDB.open(`spottr-s01:${location.pathname}`,1);
      req.onsuccess = () => {window.blockingConnection = req.result;ok();};
      req.onerror = () => no(req.error);
    }));
    const a = await ctx.newPage();
    await a.goto(url);
    await assert.rejects(open(a),/upgrade blocked/i);
    await old.close();
    await open(a);
    const b = await ctx.newPage();
    await b.goto(url);
    await open(b);
    assert.deepEqual(await snapshot(a),{...before,version:4});
    assert.deepEqual(await call(a,'readGyms'),{profiles:[],selection:empty});
    const draft = {name:' Foundry ',address:'',point:{latitude:1,longitude:2,accuracy:3}};
    await a.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const transaction = original.apply(this,args);
        if (transaction.mode === 'readwrite') assertStrict(transaction);
        return transaction;
      };
      function assertStrict(tx) {
        if (tx.durability !== 'strict') throw new Error('Not strict');
      }
    });
    await abortNext(a,'add','gyms');
    await assert.rejects(call(a,'createGym','first',draft),/abort/i);
    assert.equal(await call(b,'readGym','first'),undefined);
    const created = await Promise.all([call(a,'createGym','first',draft),call(b,'createGym','first',draft)]);
    assert.deepEqual(created.map(x=>x.status).sort(),['saved','unchanged']);
    const first = created[0].profile;
    assert.deepEqual(first,{...draft,name:'Foundry',id:'first',revision:1});
    assert.equal((await call(a,'createGym','first',{name:'Other'})).status,'stale');
    assert.equal((await call(b,'createGym','second',{name:'Foundry'})).status,'saved');
    assert.deepEqual((await call(a,'readGyms')).selection,empty);
    assert.equal((await call(a,'setActiveGym',empty,'not-found')).status,'missing');
    await abortNext(a,'put','gymSelection');
    await assert.rejects(call(a,'setActiveGym',empty,'first'),/abort/i);
    assert.deepEqual((await call(b,'readGyms')).selection,empty);
    const selections = await Promise.all([call(a,'setActiveGym',empty,'first'),call(b,'setActiveGym',empty,'second')]);
    assert.deepEqual(selections.map(x=>x.status).sort(),['saved','stale']);
    const selection = selections[0].selection;
    assert.deepEqual(selections[1].selection,selection);
    assert.deepEqual(await call(a,'setActiveGym',selection,selection.id),{status:'unchanged',selection});
    // Rename the actually selected row without modifying its selection token.
    await abortNext(a,'put','gyms');
    await assert.rejects(call(a,'editGym',selection.id,1,{name:'Aborted'}),/abort/i);
    assert.equal(await a.evaluate(() => abortedAfterRequest),3);
    assert.equal((await call(b,'readGym',selection.id)).name,'Foundry');
    const edits = await Promise.all([call(a,'editGym',selection.id,1,{name:'Renamed'}),call(b,'editGym',selection.id,1,{name:'Other rename'})]);
    assert.deepEqual(edits.map(x=>x.status).sort(),['saved','stale']);
    const winner = edits.find(x=>x.status==='saved').profile;
    assert.equal(winner.revision,2);
    assert.equal(winner.point,null);
    assert.deepEqual(edits.find(x=>x.status==='stale').profile,winner);
    assert.deepEqual((await call(b,'readGyms')).selection,selection);
    const cleared = await call(a,'setActiveGym',selection,null);
    assert.deepEqual(cleared,{status:'saved',selection:{id:null,revision:2}});
    assert.equal((await call(b,'setActiveGym',empty,'first')).status,'stale');
    await b.reload();
    await open(b);
    assert.deepEqual(await call(b,'readGym',selection.id),winner);
    assert.deepEqual((await call(b,'readGyms')).selection,cleared.selection);
    assert.deepEqual(await call(b,'read'),oldRead);
    assert.equal(await call(b,'readPrCelebrations'),false);
    assert.deepEqual(await snapshot(b),{...before,version:4});
    console.log('Gym storage: real v1→v4 upgrade, S02 isolation, strict rollback, idempotence, stale tabs and reopen PASS');
  } finally { await ctx.close(); }
}

module.exports = {exerciseGyms};
