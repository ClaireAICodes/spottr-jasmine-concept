// Real Chrome storage gate; no shell installation or codec exercise.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = '670fb88b75b7db74482f62fed0553671ab3857fe';
const root = join(__dirname,'..');
const scope = '/media-test/';
const modules = ['save.mjs','workout.mjs','template.mjs','exercise.mjs'];
const legacy = new Map(modules.map(name => [name,execFileSync('git',['show',`${base}:${name}`],{cwd:root})]));
let old = true;
const server = createServer((req,res) => {
  const name = req.url.slice(scope.length);
  const headers = {'Cache-Control':'no-store'};
  if (req.url === scope) return res.writeHead(200,{...headers,'Content-Type':'text/html'}).end('<title>Media storage gate</title>');
  if (!req.url.startsWith(scope) || !legacy.has(name)) return res.writeHead(404).end();
  res.writeHead(200,{...headers,'Content-Type':'text/javascript'}).end(old ? legacy.get(name) : readFileSync(join(root,name)));
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome'});
    const context = await browser.newContext({serviceWorkers:'block'});
    const page = await context.newPage();
    const url = `http://127.0.0.1:${server.address().port}${scope}`;
    await page.goto(url);
    const before = await page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      const store = await openWorkoutStore();
      await store.setPrCelebrations(true,false);
      await store.createGym('gym',{name:'Legacy gym'});
      await store.createExercise('demo-chest-press',{name:'Legacy press',category:'Push',setup:'Legacy notes'});
      async function finish(session) {
        session = (await store.change(session,'start')).session;
        session = (await store.change(session,'end')).session;
        session = (await store.change(session,'commit',{kg:'80',reps:'8'})).session;
        session = (await store.change(session,'stop')).session;
        while (session.phase === 'ready') session = (await store.change(session,'skip-exercise')).session;
        return (await store.change(session,'finish')).session;
      }
      await finish(await store.start());
      await store.start();
      const db = await new Promise((resolve,reject) => {
        const req = indexedDB.open(`spottr-s01:${location.pathname}`);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const version = db.version;
      db.close();
      return {version,state:await store.read(),gyms:await store.readGyms(),pr:await store.readPrCelebrations()};
    });
    assert.equal(before.version,3);
    const blocker = await page.context().newPage();
    await blocker.goto(url);
    await blocker.evaluate(() => new Promise((resolve,reject) => {
      const req = indexedDB.open(`spottr-s01:${location.pathname}`,3);
      req.onsuccess = () => {window.legacyConnection = req.result; resolve();};
      req.onerror = () => reject(req.error);
    }));
    old = false;
    await page.reload();
    assert.equal(await page.evaluate(async () => {
      const {openWorkoutStore,DatabaseUpgradeBlocked} = await import('./save.mjs');
      try {await openWorkoutStore(); return false;} catch (error) {return error instanceof DatabaseUpgradeBlocked;}
    }),true);
    await blocker.close();
    const frozen = await page.evaluate(async before => {
      const {openWorkoutStore} = await import('./save.mjs');
      const store = await openWorkoutStore();
      const check = (condition,message) => {if (!condition) throw new Error(message);};
      const same = (a,b,message) => check(JSON.stringify(a) === JSON.stringify(b),message);
      const reject = async (operation,pattern) => {
        try {await operation();} catch (error) {check(pattern.test(error.message),`Unexpected error: ${error}`); return;}
        throw new Error(`Expected rejection: ${pattern}`);
      };
      const id = 'demo-chest-press';
      const draft = {name:'Legacy press',category:'Push',setup:'Legacy notes'};
      const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      const pixels = Uint8Array.from(atob(gif),c=>c.charCodeAt(0));
      const staged = key => ({key,kind:'photo',width:1,height:1,blob:new File([pixels],'private.gif',{type:'image/gif'})});
      const keys = row => row.media?.map(ref => ref.key);
      same(await store.read(),before.state,'Migration changed active/history/template');
      same(await store.readGyms(),before.gyms,'Migration changed gyms');
      same(await store.readPrCelebrations(),false,'Migration changed PR preference');
      const connection = await new Promise(resolve => {
        const req = indexedDB.open(`spottr-s01:${location.pathname}`);
        req.onsuccess = () => resolve(req.result);
      });
      check(connection.version === 4,'Expected additive v4 schema');
      connection.close();
      await reject(() => store.editExercise(id,1,draft,Array.from({length:6},(_,i)=>staged(`max-${i}`))),/five/);
      await reject(() => store.editExercise(id,1,draft,[{key:'foreign'}]),/ownership/);
      await reject(() => store.editExercise(id,1,draft,[{...staged('bad'),width:0}]),/dimensions/);
      const intent = [staged('a'),staged('b')];
      const originalAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const req = originalAdd.apply(this,args);
        if (this.name === 'exerciseIntents' && args[1] === 'abort-copy') req.addEventListener('success',()=>this.transaction.abort());
        return req;
      };
      const copyIntent = [staged('abort-byte')];
      try {await reject(() => store.copyExercise('abort-copy',id,1,draft,copyIntent),/abort/i);} finally {IDBObjectStore.prototype.add = originalAdd;}
      check(!await store.readExercise('abort-copy') && !await store.readMediaAsset('abort-byte'),'Aborted copy leaked durable records');
      const retry = await store.copyExercise('abort-copy',id,1,draft,copyIntent);
      check(retry.status === 'saved' && retry.exercise.bib === 2,'Identical retry or bib rollback failed');
      check((await store.copyExercise('abort-copy',id,1,draft,copyIntent)).status === 'unchanged','Committed retry was not idempotent');
      const changed = pixels.slice();
      changed[13] ^= 1;
      const different = [{...copyIntent[0],blob:new Blob([changed],{type:'image/gif'})}];
      check((await store.copyExercise('abort-copy',id,1,draft,different)).status === 'stale','Different bytes matched insertion receipt');
      await reject(() => store.editExercise(id,1,draft,[staged('rollback-byte'),{key:'foreign'}]),/ownership/);
      check(!await store.readMediaAsset('rollback-byte') && (await store.readExercise(id)).revision === 1,'Rejected replacement leaked bytes or revision');
      const saved = await store.editExercise(id,1,draft,intent);
      same(keys(saved.exercise),['a','b'],'Ordered media was not saved');
      check(saved.exercise.revision === 2,'Media-only revision not advanced');
      check((await store.copyExercise('stale',id,1,draft,[staged('stale-byte')])).status === 'stale','Stale source was copied');
      check(!await store.readExercise('stale') && !await store.readMediaAsset('stale-byte'),'Stale copy wrote records');
      const copy = await store.copyExercise('copy',id,2,draft);
      same(keys(copy.exercise),['a','b'],'Copy did not share immutable asset keys');
      await reject(() => store.editExercise('abort-copy',1,draft,[{key:'a'}]),/ownership/);
      await reject(() => store.editExercise('copy',1,draft,[staged('a')]),/exist|constraint/i);
      await store.editExercise('copy',1,draft,[{key:'b'}]);
      same(keys(await store.readExercise(id)),['a','b'],'Removing copy link changed original');
      same(await store.start(),before.state.current,'Resume refreshed a legacy snapshot');
      let active = before.state.current;
      while (active.phase === 'ready') active = (await store.change(active,'skip-exercise')).session;
      await store.change(active,'finish');
      const fresh = await store.start();
      same(keys(fresh.lineup[0]),['a','b'],'Future start did not freeze ordered refs');
      check(!('media' in fresh.source.rows[0]),'Canonical source acquired media');
      check(fresh.lineup[0].media.every(ref=>ref.width===1 && ref.bytes>0 && !('blob' in ref)),'Invalid frozen descriptor');
      await store.editExercise(id,2,draft,[staged('replacement')]);
      await store.editExercise('copy',2,draft,[]);
      return fresh;
    },before);
    await page.reload();
    const after = await page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      const store = await openWorkoutStore();
      const session = await store.start();
      const asset = await store.readMediaAsset('a');
      let finishing = session;
      while (finishing.phase === 'ready') finishing = (await store.change(finishing,'skip-exercise')).session;
      await store.change(finishing,'finish');
      return {session,hasFileMetadata:'name' in asset.blob,bytes:Array.from(new Uint8Array(await asset.blob.arrayBuffer())).slice(0,6)};
    });
    assert.deepEqual(after.session,frozen);
    assert.equal(after.hasFileMetadata,false);
    assert.deepEqual(after.bytes,[71,73,70,56,57,97]);
    await page.reload();
    const archived = await page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      const store = await openWorkoutStore();
      const {history} = await store.read();
      return {history,retained:!!await store.readMediaAsset('a'),next:await store.start()};
    });
    assert.deepEqual(archived.history.find(session=>session.id===frozen.id).lineup,frozen.lineup);
    assert.ok(archived.history.filter(session=>session.id!==frozen.id).every(session=>session.lineup.every(row=>!row.media)));
    assert.equal(archived.retained,true);
    assert.deepEqual(archived.next.lineup[0].media.map(ref=>ref.key),['replacement']);
    console.log(`Chrome ${browser.version()}: exact ${base} DB v3 → v4 with blocked retry; real abort/rollback, stale copy, shared bytes, link isolation and active/history frozen reload passed.`);
  } finally {
    try {await browser?.close();} finally {await new Promise(resolve => server.close(resolve));}
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
