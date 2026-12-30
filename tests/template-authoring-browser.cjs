// Public workout-store seam in real Chrome IndexedDB; no UI required.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const modules = new Set(['save.mjs','workout.mjs','template.mjs','exercise.mjs']);
const server = createServer((req,res) => {
  if (req.url === '/') return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Authoring storage</title>');
  const name = req.url.slice(1);
  if (!modules.has(name)) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':'text/javascript'}).end(readFileSync(join(__dirname,'..',name)));
});

(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome'});
    const context = await browser.newContext({serviceWorkers:'block'});
    const page = await context.newPage();
    const url = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(url);
    await page.evaluate(async () => {
      window.openStore = (await import('./save.mjs')).openWorkoutStore;
      window.usable = (await import('./template.mjs')).usableTemplate;
    });
    await context.setOffline(true);
    const result = await page.evaluate(async () => {
      const store = await window.openStore();
      const check = (value,message) => {if (!value) throw new Error(message);};
      const same = (a,b,message) => check(JSON.stringify(a) === JSON.stringify(b),message);
      check(await fetch('/uncached').then(()=>false,()=>true),'Network still available');
      same(await store.readPersonalTemplates(),[],'Fictional demo must not appear as a personal record');
      const draft = {id:'personal',operationId:'draft',expectedRevision:null,
        name:'  Upper body  ',gymId:null,rows:[]};
      const created = await store.savePersonalTemplate(draft);
      same(created,{status:'saved',template:{id:'personal',revision:1,origin:'personal',state:'draft',name:'Upper body',gymId:null,rows:[]}},'Metadata-only draft');
      check(!window.usable(created.template),'Draft must not be executable');
      return created.template;
    });
    await context.setOffline(false);
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(url);
    assert.deepEqual(await reopened.evaluate(async () => {
      const store = await (await import('./save.mjs')).openWorkoutStore();
      return store.readPersonalTemplate('personal');
    }),result);
    await reopened.evaluate(async () => {
      window.openStore = (await import('./save.mjs')).openWorkoutStore;
      window.usable = (await import('./template.mjs')).usableTemplate;
    });
    await context.setOffline(true);
    const copy = await reopened.evaluate(async () => {
      const store = await window.openStore();
      const competing = await window.openStore();
      const same = (a,b,message) => {
        if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${message}: ${JSON.stringify(a)}`);
      };
      const rejects = async (op,pattern) => {
        try { await op(); } catch (e) { if (pattern.test(e.message)) return; throw e; }
        throw new Error(`Expected rejection: ${pattern}`);
      };
      await store.createGym('home',{name:'Gym',address:'A'});
      await store.createGym('away',{name:'Gym',address:'B'});
      await store.setActiveGym({id:null,revision:0},'home');
      const fields = {name:'Press',category:'Push',setup:'Seat 6'};
      await store.createExercise('press',fields,[{key:'photo',kind:'photo',width:1,height:1,
        blob:new Blob(['fixture'],{type:'image/png'})}]);
      await store.createExercise('other',fields);
      let completed = await store.start();
      completed = (await store.change(completed,'start')).session;
      completed = (await store.change(completed,'end')).session;
      completed = (await store.change(completed,'commit',{kg:'80',reps:'8'})).session;
      completed = (await store.change(completed,'stop')).session;
      while (completed.phase === 'ready') completed = (await store.change(completed,'skip-exercise')).session;
      await store.change(completed,'finish');
      await store.start();
      const snapshots = await store.read();
      if (!snapshots.current || snapshots.history.length !== 1) throw new Error('Snapshot fixture not established');
      const exercises = await store.readExercises();
      const gyms = await store.readGyms();
      const slot = (key,kg,reps) => ({key,kg,reps});
      const rows = [
        {key:'pass-one',exerciseId:'press',slots:[slot('warm','20','15'),slot('work','37,5','8')]},
        {key:'pass-two',exerciseId:'press',slots:[slot('drop','17.25','12')]}
      ];
      const promote = {id:'personal',operationId:'promote',expectedRevision:1,name:'Upper body',gymId:'home',rows};
      await rejects(()=>store.savePersonalTemplate({...promote,gymId:undefined}),/identity/);
      await rejects(()=>store.savePersonalTemplate({...promote,rows:[{...rows[0],slots:[slot('bad','0','8')]}]}),/target kg/);
      await rejects(()=>store.savePersonalTemplate({...promote,rows:[{...rows[0],slots:[slot('bad','20','1.2')]}]}),/target reps/);
      same((await store.savePersonalTemplate({...promote,id:'missing'})).status,'missing','Stale edit cannot create');
      same((await store.savePersonalTemplate({...promote,gymId:'missing'})).status,'gym-unavailable','Lost gym');
      same((await store.savePersonalTemplate({...promote,rows:[{...rows[0],exerciseId:'missing'}]})).status,'exercise-unavailable','Lost exercise');
      same((await store.readPersonalTemplate('personal')).revision,1,'Rejected writes leave draft intact');
      const promoted = await store.savePersonalTemplate(promote);
      same([promoted.status,promoted.template.id,promoted.template.revision,window.usable(promoted.template)],['saved','personal',2,true],'Promotion');
      const reorder = {...promote,operationId:'reorder',expectedRevision:2,rows:[rows[1],{...rows[0],slots:[rows[0].slots[1],rows[0].slots[0]]}]};
      same((await store.savePersonalTemplate({...reorder,rows:[{...rows[0],exerciseId:'other'}]})).status,'identity-conflict','Cannot repoint an occurrence key');
      const outcomes = await Promise.all([store.savePersonalTemplate(reorder),competing.savePersonalTemplate({...reorder,operationId:'race',name:'Other tab'})]);
      same(outcomes.map(r=>r.status).sort(),['saved','stale'],'One of two concurrent edits wins');
      const source = await store.readPersonalTemplate('personal');
      same(source.rows,[{key:'pass-two',exerciseId:'press',slots:[{key:'drop',targetKg:17.25,targetReps:12}]},
        {key:'pass-one',exerciseId:'press',slots:[{key:'work',targetKg:37.5,targetReps:8},{key:'warm',targetKg:20,targetReps:15}]}],'Stable keys, order and values');
      same((await store.savePersonalTemplate(promote)).status,'unchanged','Late replay does not overwrite a newer edit');
      same((await store.savePersonalTemplate({...promote,name:'Different intent'})).status,'operation-conflict','Operation ID is bound to intent');

      const duplicate = {id:'copy',operationId:'duplicate',sourceId:'personal',sourceRevision:3,name:'Copy',gymId:'away'};
      await rejects(()=>store.duplicatePersonalTemplate({...duplicate,gymId:null}),/gym/i);
      same((await store.duplicatePersonalTemplate({...duplicate,sourceId:'demo-upper'})).status,'missing','Demo is not a personal copy source');
      same((await store.duplicatePersonalTemplate({...duplicate,sourceRevision:2})).status,'stale','Source revision check');
      same((await store.duplicatePersonalTemplate({...duplicate,gymId:'missing'})).status,'gym-unavailable','Destination must be saved');

      // Fault injected after both writes were submitted, not before the transaction.
      const originalAdd = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const req = originalAdd.apply(this,args);
        if (this.name === 'meta' && args[1] === 'workout:intent:duplicate') {
          req.addEventListener('success',()=>this.transaction.abort());
        }
        return req;
      };
      try { await rejects(()=>store.duplicatePersonalTemplate(duplicate),/abort/i); }
      finally { IDBObjectStore.prototype.add = originalAdd; }
      same(await store.readPersonalTemplate('copy'),undefined,'Aborted transaction did not leave a partial copy');
      const copied = (await store.duplicatePersonalTemplate(duplicate)).template;
      const keys = t => t.rows.flatMap(row=>[row.key,...row.slots.map(slot=>slot.key)]);
      const targets = t => t.rows.map(row=>[row.exerciseId,row.slots.map(s=>[s.targetKg,s.targetReps])]);
      same([copied.id,copied.revision,copied.gymId],['copy',1,'away'],'Destination and initial identity');
      same(targets(copied),targets(source),'Copy preserves shared references and ordered targets');
      same(new Set([...keys(source),...keys(copied)]).size,10,'All occurrence and slot identities are fresh');
      same(await store.readPersonalTemplate('personal'),source,'Copy leaves its source intact');
      same((await store.savePersonalTemplate({...promote,operationId:'demote',expectedRevision:3,rows:[]})).template.state,'draft','Last removal demotes');
      same((await store.duplicatePersonalTemplate({...duplicate,id:'new',operationId:'new',sourceRevision:4})).status,'invalid-source','Draft copy refused');
      same(await competing.duplicatePersonalTemplate(duplicate),{status:'unchanged',template:copied},'Committed retry reconciles before checking changed source');
      same((await store.readPersonalTemplates()).length,2,'Exactly one original and one copy');
      same(await store.read(),snapshots,'Active pointer, demo, and historical snapshots unchanged');
      same(await store.readGyms(),gyms,'Active gym unchanged');
      same(await store.readExercises(),exercises,'No exercise or media reference cloned');
      same(await (await store.readMediaAsset('photo')).blob.text(),'fixture','Media bytes untouched');
      // Simulate a dependency removed by another owner; there is no public
      // library deletion in this slice. Exercise real DB reads after deletion.
      const db = await new Promise((resolve,reject) => {
        const req = indexedDB.open('spottr-s01:/');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      same(db.version,4,'No IndexedDB schema bump');
      try {
        await new Promise((resolve,reject) => {
          const tx = db.transaction(['gyms','exercises'],'readwrite');
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
          tx.objectStore('gyms').delete('away');
          tx.objectStore('exercises').delete('press');
        });
      } finally { db.close(); }
      const fromCopy = {...duplicate,id:'blocked',operationId:'blocked',sourceId:'copy',sourceRevision:1,gymId:'home'};
      same((await store.duplicatePersonalTemplate(fromCopy)).status,'gym-unavailable','Missing source gym prevents copy');
      await store.createGym('away',{name:'Gym',address:'B'});
      same((await store.duplicatePersonalTemplate(fromCopy)).status,'exercise-unavailable','Missing live exercise prevents copy');
      same(await store.readPersonalTemplate('blocked'),undefined,'No record for rejected copy');
      return copied;
    });
    await context.setOffline(false);
    await reopened.close();
    const cold = await context.newPage();
    await cold.goto(url);
    assert.deepEqual(await cold.evaluate(async () => {
      const store = await (await import('./save.mjs')).openWorkoutStore();
      return store.duplicatePersonalTemplate({id:'copy',operationId:'duplicate',sourceId:'personal',sourceRevision:3,name:'Copy',gymId:'away'});
    }),{status:'unchanged',template:copy});
    console.log(`PASS Chrome ${browser.version()}: offline authoring, atomic rollback and replay, competing writes, snapshot/media isolation, cold reopen`);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
