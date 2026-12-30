// Run with PLAYWRIGHT_MODULE pointing to an installed Playwright and S01_EVIDENCE
// pointing to an external evidence directory. No browser dependency ships in the app.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFile, mkdir} = require('node:fs/promises');
const {join, extname, resolve} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const evidence = process.env.SPOTTR_EVIDENCE || process.env.S01_EVIDENCE;
const {exerciseQueue} = require('./queue-browser.cjs');
const {exerciseTemplate} = require('./template-browser.cjs');
const {exercisePreference} = require('./preference-browser.cjs');
const {exerciseCloseout} = require('./closeout-browser.cjs');
const {exerciseSettings} = require('./settings-browser.cjs');
const {exerciseGymUI} = require('./gym-ui-browser.cjs');
const {exerciseGymLocation} = require('./gym-location-browser.cjs');
const {exerciseGyms} = require('./gym-browser.cjs');
const {exerciseLibrary} = require('./exercise-browser.cjs');
const {exerciseLibraryUI} = require('./exercise-ui-browser.cjs');
const {exerciseSnapshots} = require('./snapshot-browser.cjs');
const {exerciseRecovery} = require('./exercise-recovery-browser.cjs');
const prefix = '/spottr-jasmine-concept/';
const root = resolve(__dirname,'..');
const mime = {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
let originDenied=false;
const server = createServer(async (req,res) => {
  if (originDenied) return res.writeHead(503).end();
  const pathname = new URL(req.url,'http://localhost').pathname;
  const name = pathname.slice(prefix.length) || 'index.html';
  if (!pathname.startsWith(prefix) || !/^[\w.-]+$/.test(name) || !mime[extname(name)]) return res.writeHead(404).end();
  try {
    const body = await readFile(join(root,name));
    res.writeHead(200,{'Content-Type':mime[extname(name)]}).end(body);
  } catch { res.writeHead(404).end(); }
});

// Hold a real overlapping write transaction with pending IDB requests. The
// app's write cannot acquire the store until the external transaction releases.
async function blockWrites(page,storeName='sets') {
  await page.evaluate(storeName => new Promise((resolve,reject) => {
    const opening = indexedDB.open(`spottr-s01:${location.pathname}`);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(storeName,'readwrite');
      const store = tx.objectStore(storeName);
      window.releaseWrites = false;
      tx.oncomplete = () => db.close();
      const keepAlive = () => {
        if (!window.releaseWrites) store.count().onsuccess = keepAlive;
      };
      store.count().onsuccess = () => { keepAlive(); resolve(); };
    };
  }),storeName);
}

// Abort the real transaction AFTER a write request succeeds. No production
// hook, and a resolver wired to request success instead of completion fails.
async function abortNext(page, method, storeName, key) {
  await page.evaluate(({method,storeName,key}) => {
    const original = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function(...args) {
      const result = original.apply(this,args);
      if (this.name === storeName && (key === undefined || args[0] === key)) {
        IDBObjectStore.prototype[method] = original;
        result.addEventListener('success', () => {
          window.abortedAfterRequest = (window.abortedAfterRequest ?? 0) + 1;
          this.transaction.abort();
        }, {once:true});
      }
      return result;
    };
  },{method,storeName,key});
}

// S01 checks still exercise the first set; explicitly skip the other planned slots.
async function finishLineup(page) {
  const click = id => page.locator('#'+id).click();
  for (let i=0;i<4;i++) {await click('skip');await click('omit');}
  await page.locator('#finish').waitFor();
}

(async () => {
  if (evidence) await mkdir(evidence,{recursive:true});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}${prefix}`;
  const browser = await chromium.launch({channel:'chrome'});
  console.log(`Chrome ${browser.version()} at ${url}`);
  try {
    if (process.env.SPOTTR_PERSONAL_ORDER_ONLY === '1') return await require('./personal-consent-browser.cjs').exercisePersonalOrder({browser,url,abortNext,denyOrigin:value=>{originDenied=value;}});
    if (process.env.SPOTTR_PERSONAL_CONSENT_ONLY === '1') return await require('./personal-consent-browser.cjs').exercisePersonalConsent({browser,url,abortNext,denyOrigin:value=>{originDenied=value;}});
    if (process.env.SPOTTR_RECOVERY_ONLY) return await exerciseRecovery({browser,url,abortNext,blockWrites,evidence},process.env.SPOTTR_RECOVERY_ONLY);
    if (process.env.SPOTTR_GYM_LOCATION_ONLY === '1') return await exerciseGymLocation({browser,url,abortNext,blockWrites,evidence});
    if (process.env.SPOTTR_GYM_UI_ONLY === '1') return await exerciseGymUI({browser,url,abortNext,evidence});
    if (process.env.SPOTTR_SNAPSHOT_ONLY === '1') return await exerciseSnapshots({browser,url,abortNext,blockWrites});
    if (process.env.SPOTTR_READY_MEDIA_ONLY === '1') return await require('./ready-media-browser.cjs').exerciseReadyMedia({browser,url,evidence,denyOrigin:value=>{originDenied=value;}});
    if (process.env.SPOTTR_EXERCISE_COPY_ONLY === '1') return await require('./exercise-copy-browser.cjs').exerciseCopy({browser,url,abortNext});
    if (process.env.SPOTTR_EXERCISE_EDITOR_ONLY === '1') return await require('./exercise-editor-browser.cjs').exerciseEditor({browser,url,abortNext});
    if (process.env.SPOTTR_LOCAL_VIEWER_ONLY === '1') return await require('./local-media-viewer-browser.cjs').exerciseViewer({browser,url,blockWrites,evidence,denyOrigin:value=>{originDenied=value;}});
    if (process.env.SPOTTR_EXERCISE_MEDIA_ONLY === '1') return await require('./exercise-media-editor-browser.cjs').exerciseMediaEditor({browser,url,abortNext,denyOrigin:value=>{originDenied=value;}});
    if (process.env.SPOTTR_EXERCISE_UI_ONLY === '1') return await exerciseLibraryUI({browser,url,blockWrites});
    if (process.env.SPOTTR_EXERCISE_ONLY === '1') return await exerciseLibrary({browser,url,abortNext});
    if (process.env.SPOTTR_GYM_ONLY === '1') return await exerciseGyms({browser,url,abortNext});
    if (process.env.SPOTTR_SETTINGS_ONLY === '1') return await exerciseSettings({browser,url,evidence,abortNext,blockWrites});
    if (process.env.SPOTTR_CLOSEOUT_ONLY === '1') return await exerciseCloseout({browser,url,evidence,abortNext});
    if (process.env.SPOTTR_PREFERENCE_ONLY === '1') return await exercisePreference({browser,url,abortNext});
    if (process.env.SPOTTR_TEMPLATE_ONLY === '1') return await exerciseTemplate({browser,url,evidence,abortNext,blockWrites});
    const journeys = [
      ['both-retry',320,640,'82.50','9','Double PR!'],
      ['weight-finish-retry',390,844,'85','7','Weight PR!'],
      ['tablet-volume',768,1024,'75','9','Set volume PR!'],
      ['tie',390,844,'80','8',''],
      ['reduced',390,844,'85','8','Double PR!']
    ];
    for (const [name,width,height,kg,reps,award] of journeys) {
      const retry = name === 'both-retry';
      const ctx = await browser.newContext({viewport:{width,height},reducedMotion:name === 'reduced'?'reduce':'no-preference'});
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror',e => errors.push(e.message));
      page.on('console',m => {
        // The explicit uncached probe below must fail; app assets must not.
        if (m.location().url === new URL('network-only.txt',url).href && m.text().includes('ERR_INTERNET_DISCONNECTED')) return;
        if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.location().url} ${m.text()}`);
      });
      const $ = sel => page.locator(sel);
      const click = id => $('#'+id).click();
      const wait = sel => $(sel).waitFor();
      const shot = file => evidence && page.screenshot({path:join(evidence,file+'.png'),fullPage:true});
      async function fit() {
        assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth,
          ...[...document.querySelectorAll('button,input,summary')].filter(e => e.offsetWidth < 44 || e.offsetHeight < 44).map(e => e.outerHTML)]),[false]);
      }
      try {
        await page.goto(url);
        await wait('#open');
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await ctx.setOffline(true);
        assert.equal((await page.reload()).fromServiceWorker(),true);
        await wait('#open');
        assert.match(await $('.demo').innerText(),/Offline/);
        assert.match(await $('#open').innerText(),/Start workout/);
        await assert.rejects(page.evaluate(() => fetch('network-only.txt')));
        await fit();
        await click('open'); await click('start'); await wait('#end');
        await page.waitForFunction(() => document.querySelector('[role=timer]').textContent !== '00:00');
        await page.reload(); await wait('#open');
        assert.match(await $('#open').innerText(),/Resume/);
        if (retry) {
          await page.setViewportSize({width:1366,height:900}); await fit(); await shot('desktop-resume');
          await page.setViewportSize({width,height});
        }
        await click('open'); await wait('#end');
        assert.notEqual(await $('[role=timer]').innerText(),'00:00');
        await click('end'); await fit();
        assert.equal(await $('#kg').inputValue(),'80');
        await $('#reps').fill('2.5'); await click('commit');
        assert.match(await $('#notice').innerText(),/whole reps/);
        await $('#kg').fill(kg); await $('#reps').fill(reps);
        await click('home'); await click('open'); await wait('#commit');
        if (retry) {
          await page.reload(); await click('open'); await wait('#commit');
          assert.equal(await $('#kg').inputValue(),kg);
          assert.equal(await $('#reps').inputValue(),reps);
          await blockWrites(page);
          try {
            await abortNext(page,'put','sessions');
            await click('commit');
            assert.equal(await $('#commit').innerText(),'Saving set…');
            assert.equal(await $('#commit').isDisabled(),true);
            assert.equal(await $('#kg').getAttribute('readonly'),'');
            assert.equal(await $('.award, #stop').count(),0);
            await page.evaluate(() => document.querySelector('#commit').click());
            await shot('short-phone-pending');
          } finally { await page.evaluate(() => {window.releaseWrites = true;}); }
          await wait('#notice.problem'); await fit(); await shot('short-phone-retry');
          assert.equal(await page.evaluate(() => window.abortedAfterRequest),1);
          assert.match(await $('#notice').innerText(),/Set not saved/);
          assert.equal(await $('#kg').inputValue(),kg);
          assert.equal(await $('#reps').inputValue(),reps);
          assert.equal(await $('.award, #stop').count(),0);
          assert.equal(await page.evaluate(() => document.activeElement.id),'commit');
          await page.keyboard.press('Enter');
        } else await click('commit');
        await wait('#stop'); await fit();
        assert.deepEqual(await $('.award').allInnerTexts(),award?[award]:[]);
        assert.equal(await $('#stop').isEnabled(),true);
        if (name === 'tablet-volume') await shot('tablet-volume-rest');
        if (name === 'reduced') {
          assert.equal(await $('.award').evaluate(el => getComputedStyle(el).animationName),'none');
          await shot('phone-reduced-motion-rest');
        }
        if (retry) {
          await page.waitForFunction(() => document.querySelector('[role=timer]').textContent !== '00:00');
          await page.reload(); await click('open'); await wait('#stop');
          assert.notEqual(await $('[role=timer]').innerText(),'00:00');
          assert.equal(await $('.award').count(),0);
          assert.match(await $('.quiet-pr').innerText(),/Weight PR.*82.5 kg[\s\S]*Set volume PR.*742.5 kg/);
        }
        await click('stop'); await finishLineup(page);
        if (name === 'weight-finish-retry') await abortNext(page,'delete','meta','active');
        await click('finish');
        if (name === 'weight-finish-retry') {
          await wait('#notice.problem');
          assert.equal(await page.evaluate(() => window.abortedAfterRequest),1);
          await page.reload(); await click('open'); await wait('#finish');
          await click('finish');
        }
        await wait('#history');
        assert.equal(await $('h1').innerText(),'Workout saved');
        await page.reload(); await wait('#open'); assert.match(await $('#open').innerText(),/Start/);
        await click('history'); await wait('summary');
        assert.equal(await $('details').count(),1);
        await $('summary').click();
        assert.deepEqual(await $('.logged-actual').allInnerTexts(),[`${Number(kg)} kg × ${reps} reps`]);
        assert.match(await $('.closeout-spread').innerText(),/1 set logged · 9 skipped/);
        if (retry) {
          assert.match(await $('.closeout-spread').innerText(),/742.5 kg/);
          assert.match(await $('.closeout-spread').innerText(),/Set 1 · Weight PR · Set volume PR/);
          await shot('short-phone-history');
          // The next set equals the previous real PR, so the demo seed no
          // longer qualifies it. Finish to prove retry did not add a row.
          await click('home'); await click('open'); await click('start'); await click('end');
          await $('#kg').fill(kg); await $('#reps').fill(reps); await click('commit'); await wait('#stop');
          assert.equal(await $('.award').count(),0);
          await click('stop'); await finishLineup(page); await click('finish'); await click('history');
          await page.waitForFunction(() => document.querySelectorAll('details').length === 2);
        }
        assert.deepEqual(errors,[]);
        console.log(`${name} PASS`);
      } finally { await ctx.close(); }
    }
    const shared = await browser.newContext();
    try {
      const [first, second] = await Promise.all([shared.newPage(),shared.newPage()]);
      await first.goto(url);
      await first.waitForFunction(() => !!navigator.serviceWorker.controller);
      await second.goto(url);
      await shared.setOffline(true);
      for (const page of [first,second]) assert.equal((await page.reload()).fromServiceWorker(),true);
      await Promise.all([first,second].map(p => p.locator('#open').click()));
      await Promise.all([first,second].map(p => p.locator('#start').waitFor()));
      await first.locator('#start').click();
      await first.locator('#end').click();
      await first.locator('#kg').fill('82.50');
      await first.locator('#reps').fill('9');
      await first.locator('#home').click();
      await first.locator('#open').click();
      await second.reload();
      await second.locator('#open').click();
      assert.equal(await second.locator('#kg').inputValue(),'82.50');
      await second.locator('#kg').fill('82,5');
      await first.locator('#commit').click();
      await first.locator('#stop').waitFor();
      await second.locator('#commit').click();
      await second.locator('#stop').waitFor();
      assert.equal(await second.locator('.award').count(),0);
      assert.match(await second.locator('.quiet-pr').innerText(),/Weight PR.*82.5 kg[\s\S]*Set volume PR.*742.5 kg/);
      assert.equal(await second.locator('#status').innerText(),'');
      await first.locator('#stop').click(); await finishLineup(first);
      await second.reload(); await second.locator('#open').click();
      await Promise.all([first,second].map(p => p.locator('#finish').click()));
      await second.locator('#history').click();
      await second.locator('.closeout-entry[open] summary').waitFor();
      assert.equal(await second.locator('details').count(),1);
      assert.deepEqual(await second.locator('.logged-actual').allInnerTexts(),['82.5 kg × 9 reps']);
      console.log('two-tab-idempotent-retries PASS');
    } finally { await shared.close(); }
    const cases = [['75','9','Rest'],['82.50','8','Finish workout?'],['75.00','9','History']];
    for (const [kg,reps,destination] of cases) {
      const ctx = await browser.newContext({viewport:destination.startsWith('Finish')?{width:320,height:568}:{width:390,height:844}});
      try {
        const a = await ctx.newPage(), b = await ctx.newPage();
        const errors = [];
        for (const page of [a,b]) {
          page.setDefaultTimeout(5000);
          page.on('pageerror',e => errors.push(e.message));
        }
        const click = (page,id) => page.locator('#'+id).click();
        await a.goto(url);
        await a.waitForFunction(() => !!navigator.serviceWorker.controller);
        await b.goto(url);
        await ctx.setOffline(true);
        for (const page of [a,b]) assert.equal((await page.reload()).fromServiceWorker(),true);
        for (const id of ['open','start','end']) await click(a,id);
        await a.locator('#kg').fill('82.5'); await a.locator('#reps').fill('9');
        await click(a,'home'); await click(a,'open');
        await b.reload(); await click(b,'open');
        await b.locator('#kg').fill(kg); await b.locator('#reps').fill(reps);
        await click(a,'commit'); await a.locator('#stop').waitFor();
        assert.match(await a.locator('main').innerText(),/82\.5 kg × 9 reps saved/);
        if (destination === 'History') {
          await click(a,'stop'); await finishLineup(a); await click(a,'finish');
          await a.getByRole('heading',{name:'Workout saved'}).waitFor();
        }
        await click(b,'commit');
        await b.locator('#stop, #notice.problem, #history').waitFor();
        assert.equal(await b.locator('h1').innerText(),'Your numbers were not saved');
        assert.equal(await b.locator('h1').evaluate(el => el === document.activeElement),true);
        assert.deepEqual(await b.locator('input').evaluateAll(inputs => inputs.map(i=>[i.value,i.readOnly])),[[kg,true],[reps,true]]);
        assert.match(await b.locator('#notice').innerText(),/Another tab logged this set:\s+82\.5 kg × 9 reps/);
        assert.doesNotMatch(await b.locator('main').innerText(),/\bPR\b|reps saved|retry/i);
        assert.equal(await b.locator('#status').innerText(),'');
        const action = b.getByRole('button',{name:'Continue from saved set'});
        assert.equal(await b.getByRole('button').count(),1);
        assert.ok((await action.boundingBox()).height >= 61);
        assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.match(await b.locator('.demo').innerText(),/Offline/);
        if (evidence && kg === '75') await b.screenshot({path:join(evidence,'phone-conflicting-actuals.png'),fullPage:true});
        if (destination.startsWith('Finish')) {await click(a,'stop');await finishLineup(a);}
        for (const control of [b.getByLabel('Your kg'),b.getByLabel('Your reps'),action]) {
          await b.keyboard.press('Tab');
          assert.equal(await control.evaluate(el => el === document.activeElement),true);
        }
        assert.deepEqual(await b.locator('input').evaluateAll(inputs => inputs.map(i=>i.value)),[kg,reps]);
        if (destination === 'Rest') {
          await a.waitForFunction(() => document.querySelector('[role=timer]').textContent >= '00:02');
          // A real transaction abort on the read-only handoff must keep the draft.
          await abortNext(b,'get','sessions');
          await b.keyboard.press('Enter');
          await b.getByText('Could not open the saved set. Your draft is still here.',{exact:true}).filter({visible:true}).first().waitFor();
          assert.equal(await b.evaluate(() => window.abortedAfterRequest),1);
          assert.deepEqual(await b.locator('input').evaluateAll(inputs => inputs.map(i=>[i.value,i.readOnly])),[[kg,true],[reps,true]]);
          assert.equal(await action.evaluate(el => el === document.activeElement),true);
        }
        await b.keyboard.press('Enter');
        const heading = b.getByRole('heading',{name:destination,exact:true});
        await heading.waitFor();
        assert.equal(await heading.evaluate(el => el === document.activeElement),true);
        assert.doesNotMatch(await b.locator('main').innerText(),/PR!|Double PR|reps saved/i);
        assert.equal(await b.locator('.award, .closeout-marks.print').count(),0);
        if (destination==='History') assert.match(await b.locator('.closeout-flags').innerText(),/Set 1 · Weight PR · Set volume PR/);
        assert.equal(await b.locator('#status').innerText(),'');
        if (destination === 'Rest') {
          assert.ok(await b.locator('[role=timer]').innerText() >= '00:02');
          await click(b,'stop'); await finishLineup(b);
        }
        if (destination !== 'History') { await click(b,'finish'); await click(b,'history'); await b.locator('.closeout-entry[open] summary').waitFor(); }
        assert.equal(await b.locator('details[open]').count(),1);
        assert.equal(await b.locator('details').count(),1);
        assert.deepEqual(await b.locator('.logged-actual').allInnerTexts(),['82.5 kg × 9 reps']);
        assert.match(await b.locator('.closeout-spread').innerText(),/742\.5 kg/);
        assert.deepEqual(errors,[]);
        console.log(`two-tab-offline-conflict ${kg} × ${reps} → ${destination} PASS`);
      } finally { await ctx.close(); }
    }
    console.log(`${journeys.length + 1 + cases.length} S01 regression journeys passed`);
    await exerciseLibraryUI({browser,url,blockWrites});
    await require('./exercise-copy-browser.cjs').exerciseCopy({browser,url,abortNext});
    await exerciseSnapshots({browser,url,abortNext,blockWrites});
    for (const scenario of ['home','dirty','dirty-deep','dirty-no-forward','stale-no-forward','save','save-no-forward','copy-native','copy-two-drops','copy-missing']) await exerciseRecovery({browser,url,abortNext,blockWrites,evidence},scenario);
    await exerciseQueue({browser,url,evidence,abortNext});
    await exerciseTemplate({browser,url,evidence,abortNext,blockWrites});
    await exercisePreference({browser,url,abortNext});
    await exerciseGyms({browser,url,abortNext});
    await exerciseCloseout({browser,url,evidence,abortNext});
    await exerciseSettings({browser,url,evidence,abortNext,blockWrites});
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  server.close();
  server.closeAllConnections();
});
