const assert = require('node:assert/strict');

// Real browser/IDB seam; no app controls or production fault hooks.
async function exercisePreference({browser,url,abortNext}) {
  const ctx = await browser.newContext();
  try {
    const [a,b] = await Promise.all([ctx.newPage(),ctx.newPage()]);
    await a.goto(url);
    await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await b.goto(url);
    for (const page of [a,b]) await page.evaluate(async () => {
      window.preferenceStore = await (await import('./save.mjs')).openWorkoutStore();
    });
    const read = page => page.evaluate(() => preferenceStore.readPrCelebrations());
    const write = (page,expected,next) => page.evaluate(([expected,next]) => preferenceStore.setPrCelebrations(expected,next),[expected,next]);
    const snapshot = () => a.evaluate(() => new Promise((resolve,reject) => {
      const opening = indexedDB.open(`spottr-s01:${location.pathname}`,1);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction(['meta','sessions','sets']);
        const meta = tx.objectStore('meta');
        const keys = meta.getAllKeys(), values = meta.getAll();
        const sessions = tx.objectStore('sessions').getAll(), sets = tx.objectStore('sets').getAll();
        tx.oncomplete = () => {
          db.close();
          resolve({meta:keys.result.map((key,i)=>[key,values.result[i]]).filter(([key])=>key!=='prCelebrations'),
            sessions:sessions.result,sets:sets.result});
        };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }));
    assert.equal(await read(a),true);
    await a.evaluate(async () => {
      let s = await preferenceStore.start();
      for (const action of ['start','end']) s = (await preferenceStore.change(s,action)).session;
      window.confirmSession = s;
    });
    const before = await snapshot();
    await assert.rejects(write(a,'true',false),/boolean/);
    await assert.rejects(write(a,true,0),/boolean/);
    const writeResults = await Promise.all([write(a,true,false),write(b,true,false)]);
    assert.deepEqual(writeResults.map(x=>x.stale).sort(),[false,true]);
    assert.ok(writeResults.every(x=>x.prCelebrations === false));
    await abortNext(a,'put','meta');
    await assert.rejects(write(a,false,true),/abort/i);
    assert.equal(await a.evaluate(() => abortedAfterRequest),1);
    assert.equal(await read(b),false);
    assert.deepEqual(await snapshot(),before);
    const receipt = await a.evaluate(async () => {
      const draft = {kg:'85',reps:'8'};
      const saved = await preferenceStore.change(confirmSession,'commit',draft);
      const replay = await preferenceStore.change(confirmSession,'commit',draft);
      return {saved,replay};
    });
    assert.equal(receipt.saved.fresh,true);
    assert.equal(receipt.saved.prCelebrations,false);
    assert.equal(receipt.saved.session.result.weight,true);
    assert.equal(receipt.saved.session.result.volume,true);
    assert.equal(receipt.replay.fresh,false);
    assert.ok(!Object.hasOwn(receipt.replay,'prCelebrations'));
    const afterSave = await snapshot();
    // Reopen offline after the service worker controls the subpath.
    await b.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await ctx.setOffline(true);
    await b.reload();
    assert.equal(await b.evaluate(async () => {
      window.preferenceStore = await (await import('./save.mjs')).openWorkoutStore();
      return typeof (await import('./summary.mjs')).summarize;
    }), 'function');
    assert.equal(await read(b),false);
    assert.deepEqual(await write(b,false,true),{stale:false,prCelebrations:true});
    await b.reload();
    await b.evaluate(async () => { window.preferenceStore = await (await import('./save.mjs')).openWorkoutStore(); });
    assert.equal(await read(b),true);
    assert.deepEqual(await snapshot(),afterSave);
    await abortNext(a,'get','meta','prCelebrations');
    await assert.rejects(read(a),/abort/i);
    assert.equal(await read(a),true);
    console.log('S02c preference: two-tab CAS, strict booleans, abort rollback, isolation, offline reload and frozen PR feedback PASS');
  } finally { await ctx.close(); }
}

module.exports = {exercisePreference};
