// Run with PLAYWRIGHT_MODULE pointing to an installed Playwright and S01_EVIDENCE
// pointing to an external evidence directory. No browser dependency ships in the app.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFile, mkdir} = require('node:fs/promises');
const {join, extname, resolve} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const evidence = process.env.S01_EVIDENCE;
const prefix = '/spottr-jasmine-concept/';
const root = resolve(__dirname,'..');
const mime = {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server = createServer(async (req,res) => {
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
async function blockWrites(page) {
  await page.evaluate(() => new Promise((resolve,reject) => {
    const opening = indexedDB.open(`spottr-s01:${location.pathname}`,1);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('sets','readwrite');
      const store = tx.objectStore('sets');
      window.releaseWrites = false;
      tx.oncomplete = () => db.close();
      const keepAlive = () => {
        if (!window.releaseWrites) store.count().onsuccess = keepAlive;
      };
      store.count().onsuccess = () => { keepAlive(); resolve(); };
    };
  }));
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

(async () => {
  if (evidence) await mkdir(evidence,{recursive:true});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}${prefix}`;
  const browser = await chromium.launch({channel:'chrome'});
  console.log(`Chrome ${browser.version()} at ${url}`);
  try {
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
          assert.equal(await $('.award').evaluate(el => getComputedStyle(el).animationName),'none');
        }
        await click('stop'); await wait('#finish');
        if (name === 'weight-finish-retry') await abortNext(page,'delete','meta','active');
        await click('finish');
        if (name === 'weight-finish-retry') {
          await wait('#notice.problem');
          assert.equal(await page.evaluate(() => window.abortedAfterRequest),1);
          await page.reload(); await click('open'); await wait('#finish');
          await click('finish');
        }
        await wait('#history');
        assert.equal(await $('h1').innerText(),'Nice work!');
        await page.reload(); await wait('#open'); assert.match(await $('#open').innerText(),/Start/);
        await click('history'); await wait('summary');
        assert.equal(await $('details').count(),1);
        await $('summary').click();
        assert.deepEqual(await $('.result strong').allInnerTexts(),[`${Number(kg)} kg × ${reps} reps`]);
        assert.match(await $('.record').innerText(),/1 set logged · 0 skipped/);
        if (retry) {
          assert.match(await $('.record').innerText(),/742.5 kg/);
          assert.match(await $('.record').innerText(),/Weight \+ set volume PRs/);
          await shot('short-phone-history');
          // The next set equals the previous real PR, so the demo seed no
          // longer qualifies it. Finish to prove retry did not add a row.
          await click('home'); await click('open'); await click('start'); await click('end');
          await $('#kg').fill(kg); await $('#reps').fill(reps); await click('commit'); await wait('#stop');
          assert.equal(await $('.award').count(),0);
          await click('stop'); await click('finish'); await click('history');
          await page.waitForFunction(() => document.querySelectorAll('details').length === 2);
        }
        assert.deepEqual(errors,[]);
        console.log(`${name} PASS`);
      } finally { await ctx.close(); }
    }
    const shared = await browser.newContext();
    try {
      const [first, second] = await Promise.all([shared.newPage(),shared.newPage()]);
      await Promise.all([first.goto(url),second.goto(url)]);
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
      await first.locator('#commit').click();
      await first.locator('#stop').waitFor();
      await second.locator('#commit').click();
      await second.locator('#stop').waitFor();
      assert.equal(await second.locator('.award').evaluate(el => getComputedStyle(el).animationName),'none');
      await first.locator('#stop').click();
      await second.reload(); await second.locator('#open').click();
      await Promise.all([first,second].map(p => p.locator('#finish').click()));
      await second.locator('#history').click();
      await second.locator('summary').click();
      assert.equal(await second.locator('details').count(),1);
      assert.deepEqual(await second.locator('.result strong').allInnerTexts(),['82.5 kg × 9 reps']);
      console.log('two-tab-idempotent-retries PASS');
    } finally { await shared.close(); }
    console.log(`${journeys.length + 1} Chromium journeys passed`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
