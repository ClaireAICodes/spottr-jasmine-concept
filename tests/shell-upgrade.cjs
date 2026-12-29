// Real Chrome, two exact Git trees, one disposable origin, no request routing.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdir} = require('node:fs/promises');
const {extname, join, resolve} = require('node:path');
const {createServer} = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const mediaUpgrade = process.env.SPOTTR_MEDIA_UPGRADE === '1';
const exerciseUpgrade = process.env.SPOTTR_EXERCISE_UPGRADE === '1';
assert.ok(!(mediaUpgrade && exerciseUpgrade),'Select only one upgrade mode');
const base = mediaUpgrade ? '670fb88b75b7db74482f62fed0553671ab3857fe'
  : exerciseUpgrade ? '253cb159f44203ad86542e3703bd964663459fa6' : '3c827f4447a99a00b2ce49193192146ae52d00d3';
const probeUnpinned = mediaUpgrade && process.env.SPOTTR_MEDIA_BYPASS_PROBE === '1';
const redCandidate = '5b901daf4298421765aa847a05762b3e325c7c5e';
const [oldShell,oldDb,newDb] = mediaUpgrade ? [15,3,4] : exerciseUpgrade ? [9,2,3] : [8,1,2];
const git = (...args) => execFileSync('git',args,{cwd:resolve(__dirname,'..')});
const candidate = git('rev-parse',`${process.env.SPOTTR_CANDIDATE || (probeUnpinned ? redCandidate : 'HEAD')}^{commit}`).toString().trim();
if (probeUnpinned) assert.equal(candidate,redCandidate,'The RED diagnostic must serve its original exact candidate');
const newShell = Number(git('show',`${candidate}:sw.js`).toString().match(/const cacheName = `\$\{prefix\}(\d+)`/)[1]);
const scope = '/spottr-jasmine-concept/';
const prefix = `spottr-s01-shell:${scope}:`;
const dbName = `spottr-s01:${scope}`;
const unrelated = 'unrelated-review-cache';
const types = {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
function tree(sha) {
  return new Map(git('ls-tree','--name-only',sha).toString().trim().split('\n')
    .filter(file => types[extname(file)]).map(file => [file,git('show',`${sha}:${file}`)]));
}
const oldTree = tree(base), newTree = tree(candidate);
let served = oldTree;
const server = createServer((req,res) => {
  if (!served) return res.destroy();
  const {pathname} = new URL(req.url,'http://localhost');
  if (pathname === '/observer') return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Observer outside app scope</title>');
  if (pathname === scope+'online.txt') return res.writeHead(200,{'Cache-Control':'no-store'}).end('online');
  const file = pathname.slice(scope.length) || 'index.html';
  if (!pathname.startsWith(scope) || !served.has(file)) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':'no-store'}).end(served.get(file));
});
const click = (page,id) => page.locator('#'+id).click();
const finishFromReady = async page => {
  for (let i=0;i<4;i++) { await click(page,'skip'); await click(page,'omit'); }
  await click(page,'finish');
  await page.getByRole('heading',{name:'Workout saved',exact:true}).waitFor();
};
const stopAndFinish = async page => {
  await click(page,'stop');
  await finishFromReady(page);
};
const logSet = async (page,kg,reps) => {
  for (const id of ['open','start','end']) await click(page,id);
  await page.locator('#kg').fill(kg);
  await page.locator('#reps').fill(reps);
  await click(page,'commit');
  await page.locator('#stop').waitFor();
};
const snapshot = (page,useHeld = false) => page.evaluate(({name,exerciseUpgrade,mediaUpgrade,useHeld}) => new Promise((ok,no) => {
  const read = db => {
    const names = mediaUpgrade ? [...db.objectStoreNames].filter(key => key !== 'mediaAssets')
      : exerciseUpgrade ? [...db.objectStoreNames].filter(key => !['exercises','exerciseIntents'].includes(key)) : ['meta','sessions','sets'];
    const tx = db.transaction(names);
    const rows = [...tx.objectStoreNames].map(key => {
      const store = tx.objectStore(key);
      return [store.getAllKeys(),store.getAll()];
    });
    tx.oncomplete = () => { if (!useHeld) db.close(); ok({version:db.version,names,rows:rows.map(pair => pair.map(r => r.result))}); };
    tx.onabort = () => { if (!useHeld) db.close(); no(tx.error); };
  };
  // A new open would queue behind the deliberately blocked upgrade request.
  if (useHeld) return read(window.heldDb);
  const req = indexedDB.open(name);
  req.onerror = () => no(req.error);
  req.onsuccess = () => read(req.result);
}),{name:dbName,exerciseUpgrade,mediaUpgrade,useHeld});
const control = page => page.waitForFunction(() => !!navigator.serviceWorker.controller);
const keys = page => page.evaluate(async () => (await caches.keys()).sort());
const evidence = process.env.SPOTTR_EVIDENCE;
const shot = (page,name) => evidence && page.screenshot({path:join(evidence,name)});
const holdLegacy = observer => observer.evaluate(({name,version}) => new Promise((ok,no) => {
  const req = indexedDB.open(name,version);
  req.onsuccess = () => {
    window.heldDb = req.result;
    window.heldUpgrade = new Promise(resolve => {
      window.heldDb.onversionchange = event => resolve(event.newVersion);
    });
    ok();
  };
  req.onerror = () => no(req.error);
}),{name:dbName,version:oldDb});
const tryOldVersion = observer => observer.evaluate(({name,version}) => new Promise(ok => {
  const req = indexedDB.open(name,version);
  req.onerror = () => ok(req.error.name);
  req.onsuccess = () => { req.result.close(); ok('opened'); };
}),{name:dbName,version:oldDb});

async function exerciseOfflineLibrary(page,newPage,url,before) {
  const button = (p,name) => p.getByRole('button',{name,exact:true});
  const heading = (p,name) => p.getByRole('heading',{name,exact:true});
  const exercises = p => p.evaluate(async () => (await (await import('./save.mjs')).openWorkoutStore()).readExercises());
  await button(page,'Exercises').click();
  await heading(page,'No exercises yet').waitFor();
  assert.deepEqual(await exercises(page),[]);
  await shot(page,'s03b-offline-empty.png');
  await button(page,'＋ New exercise').click();
  await page.getByLabel('Exercise name').fill('Synthetic press');
  await page.getByLabel('Category').fill('Synthetic category');
  await page.getByLabel('Notes & setup').fill('Seat 4\nNeutral grip');
  await button(page,'Save exercise').click();
  await heading(page,'Synthetic press').waitFor();
  const [original] = await exercises(page);
  await button(page,'Duplicate').click();
  await heading(page,'Duplicate exercise').waitFor();
  assert.equal(await page.getByLabel('Notes & setup').inputValue(),'Seat 4\nNeutral grip');
  assert.equal(await page.getByLabel('Category').inputValue(),'Synthetic category');
  await button(page,'Save copy').click();
  await heading(page,'Synthetic press (copy)').waitFor();
  const saved = await exercises(page);
  assert.deepEqual(saved.map(row=>row.bib),[1,2]);
  assert.deepEqual(saved[0],original);
  assert.notEqual(saved[1].id,original.id);
  assert.equal(saved[1].category,original.category);
  assert.equal(saved[1].setup,original.setup);
  await shot(page,'s03b-offline-copy.png');
  await page.close();
  const reopened = await newPage();
  assert.equal((await reopened.goto(url)).fromServiceWorker(),true);
  await button(reopened,'Exercises').click();
  await reopened.getByRole('button',{name:/#02 Synthetic press \(copy\)/}).waitFor();
  assert.deepEqual(await exercises(reopened),saved);
  assert.deepEqual(await snapshot(reopened),{...before,version:newDb});
  console.log('PASS: empty offline library, create and explicit copy, stable records and unchanged legacy data after a second cold tab reopen.');
  return reopened;
}

(async () => {
  let browser;
  try {
    if (evidence) await mkdir(evidence,{recursive:true});
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = origin+scope;
    browser = await chromium.launch({channel:'chrome'});
    console.log(`Chrome ${browser.version()} ${url}: ${base} → ${candidate}`);
    if (mediaUpgrade && !probeUnpinned) {
      const freshContext = await browser.newContext();
      try {
        served = newTree;
        const fresh = await freshContext.newPage();
        assert.equal((await fresh.goto(url)).fromServiceWorker(),false);
        await fresh.locator('#open').waitFor();
        assert.equal((await snapshot(fresh)).version,newDb);
        await control(fresh);
        console.log('PASS: direct fresh network boot opened DB v4 and installed its first scoped worker.');
      } finally {
        await freshContext.close();
        served = oldTree;
      }
    }
    const ctx = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    ctx.setDefaultTimeout(15000);
    const errors = [];
    const newPage = async () => {
      const page = await ctx.newPage();
      page.on('pageerror',error => errors.push(error.message));
      return page;
    };
    const observer = await newPage();
    await observer.goto(origin+'/observer');
    await observer.evaluate(async key => {
      await (await caches.open(key)).put('/sentinel',new Response('retained'));
    },unrelated);
    const a = await newPage();
    await a.goto(url);
    await control(a);
    await click(a,'settings');
    await click(a,'pr-celebrations');
    await a.locator('#pr-celebrations[aria-checked=false]').waitFor();
    await click(a,'home');
    if (exerciseUpgrade || mediaUpgrade) {
      await click(a,'my-gyms');
      await click(a,'gym-add');
      await a.locator('#gym-name').fill('Synthetic legacy gym');
      await a.locator('#gym-address').fill('18 Test Lane');
      await click(a,'gym-save');
      await a.locator('.gym-pick').click();
      await a.locator('.gym-pick[aria-pressed=true]').waitFor();
      await click(a,'home');
    }
    if (mediaUpgrade) await require('./media-upgrade-browser.cjs').seedLegacyExercises(a);
    await logSet(a,'80','8');
    await stopAndFinish(a);
    await click(a,'home');
    await logSet(a,'85','8');
    const before = await snapshot(a);
    assert.equal(before.version,oldDb);
    assert.deepEqual(await keys(observer),[prefix+oldShell,unrelated]);
    const b = await newPage();
    assert.equal((await b.goto(url)).fromServiceWorker(),true);
    await b.locator('#open').waitFor();
    served = newTree;
    await a.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await a.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
    assert.deepEqual(await keys(observer),[prefix+oldShell,prefix+newShell,unrelated].sort());
    // Model a network/cache-bypassing refresh without touching the other tabs.
    const bypass = await newPage();
    await bypass.goto(url);
    await bypass.locator('#open').waitFor();
    const cdp = await ctx.newCDPSession(bypass);
    await cdp.send('Network.enable');
    await cdp.send('Network.setBypassServiceWorker',{bypass:true});
    const [bypassed] = await Promise.all([
      bypass.waitForResponse(response => response.url() === url && response.request().isNavigationRequest()),
      cdp.send('Page.reload',{ignoreCache:true})
    ]);
    assert.equal(bypassed.fromServiceWorker(),false);
    if (probeUnpinned) {
      await bypass.locator('#my-gyms').waitFor();
      assert.equal(await b.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting),true);
      assert.deepEqual(await snapshot(observer),{...before,version:newDb});
      assert.deepEqual(await keys(observer),[prefix+oldShell,prefix+newShell,unrelated].sort());
      await shot(bypass,'s03c-bypass-migrated-while-waiting.png');
      assert.equal((await b.reload()).fromServiceWorker(),true);
      const failure = b.getByRole('alert');
      await failure.waitFor();
      assert.equal(await b.locator('#open').count(),0);
      assert.equal(await tryOldVersion(observer),'VersionError');
      await shot(b,'s03c-bypass-old-shell-reopen.png');
      assert.deepEqual(errors,[]);
      console.log(`REPRO: unpinned network bypass committed DB v${newDb} while v${newShell} waited; worker-served v${oldShell} cannot reopen: ${await failure.innerText()}`);
      return;
    }
    const handover = bypass.getByRole('alert').filter({hasText:'Close other Spottr tabs'});
    if (mediaUpgrade) {
      await handover.or(bypass.locator('#my-gyms')).waitFor();
      assert.deepEqual(await snapshot(observer),before,'Network bytes must not upgrade DB v3 while the previous worker is active');
    }
    await handover.waitFor();
    assert.equal(await bypass.locator('#open').count(),0);
    if (mediaUpgrade) {
      await bypass.locator('#notice:focus').waitFor();
      await shot(bypass,'s03c-bypass-handover.png');
      await bypass.keyboard.press('Tab');
      await bypass.locator('#retry-boot:focus').waitFor();
      await bypass.keyboard.press('Enter');
      await bypass.locator('#notice:focus').waitFor();
      await handover.waitFor();
      assert.equal(await bypass.locator('#open').count(),0);
      assert.equal(await b.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting),true);
      assert.deepEqual(await snapshot(observer),before);
      assert.equal(await tryOldVersion(observer),'opened');
    } else assert.deepEqual(await snapshot(a),before);
    await bypass.close();

    await ctx.setOffline(true);
    served = null; // No network fallback, including from the worker process.
    assert.equal((await b.reload()).fromServiceWorker(),true);
    if (exerciseUpgrade || mediaUpgrade) {
      await b.locator('#my-gyms').filter({hasText:'Synthetic legacy gym'}).waitFor();
      assert.equal(await b.getByRole('button',{name:'Exercises',exact:true}).count(),mediaUpgrade ? 1 : 0);
    } else assert.equal(await b.locator('#my-gyms').count(),0);
    await click(b,'open');
    await b.locator('#stop').waitFor();
    if (mediaUpgrade) await shot(b,'s03c-v15-reopened-while-waiting.png');
    await a.close();
    assert.equal(await b.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting),true);
    assert.deepEqual(await snapshot(b),before);
    // An independent legacy DB connection tests a real IDB blocked event even
    // after the last old controlled tab has left.
    await holdLegacy(observer);
    await b.close();
    await observer.waitForFunction(async key => !(await caches.has(key)),prefix+oldShell);
    const next = await newPage();
    assert.equal((await next.goto(url)).fromServiceWorker(),true);
    await next.getByRole('alert').filter({hasText:'Close other Spottr tabs'}).waitFor();
    if (mediaUpgrade) {
      await observer.waitForFunction(async () => await window.heldUpgrade === 4);
      assert.deepEqual(await snapshot(observer,true),before);
    }
    await next.locator('#notice:focus').waitFor();
    await shot(next,mediaUpgrade ? 's03c-upgrade-blocked.png' : exerciseUpgrade ? 's03b-upgrade-blocked.png' : 's03a-upgrade-blocked.png');
    assert.equal(await next.evaluate(() => navigator.onLine),false);
    await assert.rejects(next.evaluate(() => fetch('online.txt')));
    await observer.evaluate(() => window.heldDb.close());
    await next.keyboard.press('Tab');
    await next.locator('#retry-boot:focus').waitFor();
    await next.keyboard.press('Enter');
    await next.locator('#my-gyms').waitFor();
    assert.deepEqual(await snapshot(next),{...before,version:newDb});
    assert.equal((await next.reload()).fromServiceWorker(),true);
    await next.locator('#my-gyms').waitFor();
    assert.equal(await observer.evaluate(async key => (await (await caches.open(key)).match('/sentinel')).text(),unrelated),'retained');
    assert.deepEqual(await keys(observer),[prefix+newShell,unrelated]);
    console.log(`PASS: v${oldShell} last-client wait and offline reload; bypass fence${mediaUpgrade?' and Retry without a held DB connection':''}; real IDB blocked recovery; exact prior data preserved; unrelated cache retained.`);

    await click(next,'settings');
    await next.locator('#pr-celebrations[aria-checked=false]').waitFor();
    await click(next,'home');
    await click(next,'history');
    await next.locator('.closeout-entry summary').click();
    assert.deepEqual(await next.locator('.logged-actual').allInnerTexts(),['80 kg × 8 reps']);
    await click(next,'home');
    if (mediaUpgrade) {
      await next.close();
      const result = await require('./media-upgrade-browser.cjs').exerciseMediaUpgrade({newPage,url,click,shot,snapshot,before,newDb,finishFromReady});
      assert.equal(await tryOldVersion(observer),'VersionError');
      assert.deepEqual(errors,[]);
      console.log('PASS: offline media migration, cold reopens, independent copies, frozen playback and v3 downgrade rejected.',result);
      return;
    }
    if (exerciseUpgrade) {
      await next.locator('#my-gyms').filter({hasText:'Synthetic legacy gym'}).waitFor();
      await next.close();
      const cold = await newPage();
      assert.equal((await cold.goto(url)).fromServiceWorker(),true);
      await cold.locator('#my-gyms').filter({hasText:'Synthetic legacy gym'}).waitFor();
      await shot(cold,'s03b-offline-reopened.png');
      const reopened = await exerciseOfflineLibrary(cold,newPage,url,before);
      await click(reopened,'rail-home');
      await click(reopened,'open');
      await reopened.locator('#stop').waitFor();
      await stopAndFinish(reopened);
      await click(reopened,'history');
      await reopened.locator('.closeout-entry[open] .logged-actual').filter({hasText:'85 kg × 8 reps'}).waitFor();
      assert.equal(await reopened.locator('.closeout-entry').count(),2);
      await shot(reopened,'s03b-offline-history.png');
      assert.deepEqual(errors,[]);
      console.log('PASS: prior gym, History and preference; preserved Rest finishes offline.');
      return;
    }
    await click(next,'my-gyms');
    await next.getByText('No gyms saved yet',{exact:false}).waitFor();
    await click(next,'gym-add');
    await next.locator('#gym-name').fill('Synthetic gym');
    await next.locator('#gym-address').fill('18 Test Lane');
    await click(next,'gym-save');
    await next.locator('.gym-pick').click();
    await next.locator('.gym-pick[aria-pressed=true]').waitFor();
    await next.locator('[id^=gym-edit-]').click();
    await next.locator('#gym-name').fill('Synthetic hall');
    await click(next,'gym-save');
    await next.locator('.gym-pick[aria-pressed=true]').filter({hasText:'Synthetic hall'}).waitFor();
    await next.close();
    const reopened = await newPage();
    assert.equal((await reopened.goto(url)).fromServiceWorker(),true);
    await reopened.locator('#my-gyms').filter({hasText:'Synthetic hall'}).waitFor();
    assert.match(await reopened.locator('#my-gyms').innerText(),/Workout: Foundry/);
    await shot(reopened,'s03a-offline-reopened.png');
    await click(reopened,'my-gyms');
    await click(reopened,'gym-clear');
    await reopened.locator('.gym-pick[aria-pressed=false]').waitFor();
    await click(reopened,'home');
    await click(reopened,'open');
    await reopened.locator('#stop').waitFor();
    assert.equal(await reopened.locator('.award').count(),0);
    await stopAndFinish(reopened);
    await click(reopened,'history');
    await reopened.locator('.closeout-entry[open]').waitFor();
    assert.equal(await reopened.locator('.closeout-entry').count(),2);
    assert.deepEqual(await reopened.locator('.closeout-entry[open] .logged-actual').allInnerTexts(),['85 kg × 8 reps']);
    assert.match(await reopened.locator('.closeout-entry[open]').innerText(),/Foundry/);
    await shot(reopened,'s03a-offline-history.png');
    assert.equal(await tryOldVersion(observer),'VersionError');
    assert.deepEqual(errors,[]);
    console.log('PASS: offline v9 edit/select/clear across reopen, prior History and preference, preserved Rest then finish, and v1 rollback rejected.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
