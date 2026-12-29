// Real Chrome, two exact Git trees, one disposable origin, no request routing.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdir} = require('node:fs/promises');
const {extname, join, resolve} = require('node:path');
const {createServer} = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = '3c827f4447a99a00b2ce49193192146ae52d00d3';
const git = (...args) => execFileSync('git',args,{cwd:resolve(__dirname,'..')});
const candidate = git('rev-parse',`${process.env.SPOTTR_CANDIDATE || 'HEAD'}^{commit}`).toString().trim();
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
const stopAndFinish = async page => {
  await click(page,'stop');
  for (let i=0;i<4;i++) { await click(page,'skip'); await click(page,'omit'); }
  await click(page,'finish');
  await page.getByRole('heading',{name:'Workout saved',exact:true}).waitFor();
};
const logSet = async (page,kg,reps) => {
  for (const id of ['open','start','end']) await click(page,id);
  await page.locator('#kg').fill(kg);
  await page.locator('#reps').fill(reps);
  await click(page,'commit');
  await page.locator('#stop').waitFor();
};
const snapshot = page => page.evaluate(name => new Promise((ok,no) => {
  const req = indexedDB.open(name);
  req.onerror = () => no(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction(['meta','sessions','sets']);
    const rows = [...tx.objectStoreNames].map(key => {
      const store = tx.objectStore(key);
      return [store.getAllKeys(),store.getAll()];
    });
    tx.oncomplete = () => { db.close(); ok({version:db.version,rows:rows.map(pair => pair.map(r => r.result))}); };
    tx.onabort = () => { db.close(); no(tx.error); };
  };
}),dbName);
const control = page => page.waitForFunction(() => !!navigator.serviceWorker.controller);
const keys = page => page.evaluate(async () => (await caches.keys()).sort());
const evidence = process.env.SPOTTR_EVIDENCE;
const shot = (page,name) => evidence && page.screenshot({path:join(evidence,name)});

(async () => {
  let browser;
  try {
    if (evidence) await mkdir(evidence,{recursive:true});
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = origin+scope;
    browser = await chromium.launch({channel:'chrome'});
    console.log(`Chrome ${browser.version()} ${url}: ${base} → ${candidate}`);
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
    await logSet(a,'80','8');
    await stopAndFinish(a);
    await click(a,'home');
    await logSet(a,'85','8');
    const before = await snapshot(a);
    assert.equal(before.version,1);
    assert.deepEqual(await keys(observer),[prefix+'8',unrelated]);
    const b = await newPage();
    assert.equal((await b.goto(url)).fromServiceWorker(),true);
    await b.locator('#open').waitFor();
    served = newTree;
    await a.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await a.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
    assert.deepEqual(await keys(observer),[prefix+'8',prefix+'9',unrelated]);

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
    await bypass.getByRole('alert').filter({hasText:'Close other Spottr tabs'}).waitFor();
    assert.equal(await bypass.locator('#open').count(),0);
    assert.deepEqual(await snapshot(a),before);
    await bypass.close();

    await ctx.setOffline(true);
    served = null; // No network fallback, including from the worker process.
    assert.equal((await b.reload()).fromServiceWorker(),true);
    assert.equal(await b.locator('#my-gyms').count(),0);
    await click(b,'open');
    await b.locator('#stop').waitFor();
    await a.close();
    assert.equal(await b.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting),true);
    assert.deepEqual(await snapshot(b),before);
    // An independent legacy DB connection tests a real IDB blocked event even
    // after the last v8 controlled tab has left.
    await observer.evaluate(name => new Promise((ok,no) => {
      const req = indexedDB.open(name,1);
      req.onsuccess = () => { window.heldDb = req.result; ok(); };
      req.onerror = () => no(req.error);
    }),dbName);
    await b.close();
    await observer.waitForFunction(async key => !(await caches.has(key)),prefix+'8');
    const next = await newPage();
    assert.equal((await next.goto(url)).fromServiceWorker(),true);
    await next.getByRole('alert').filter({hasText:'Close other Spottr tabs'}).waitFor();
    await next.locator('#notice:focus').waitFor();
    await shot(next,'s03a-upgrade-blocked.png');
    assert.equal(await next.evaluate(() => navigator.onLine),false);
    await assert.rejects(next.evaluate(() => fetch('online.txt')));
    await observer.evaluate(() => window.heldDb.close());
    await next.keyboard.press('Tab');
    await next.locator('#retry-boot:focus').waitFor();
    await next.keyboard.press('Enter');
    await next.locator('#my-gyms').waitFor();
    assert.deepEqual(await snapshot(next),{...before,version:2});
    assert.equal((await next.reload()).fromServiceWorker(),true);
    await next.locator('#my-gyms').waitFor();
    assert.equal(await observer.evaluate(async key => (await (await caches.open(key)).match('/sentinel')).text(),unrelated),'retained');
    assert.deepEqual(await keys(observer),[prefix+'9',unrelated]);
    console.log('PASS: v8 last-client wait and offline reload; bypass fence; real IDB blocked recovery; exact prior data preserved; unrelated cache retained.');

    await click(next,'settings');
    await next.locator('#pr-celebrations[aria-checked=false]').waitFor();
    await click(next,'home');
    await click(next,'history');
    await next.locator('.closeout-entry summary').click();
    assert.deepEqual(await next.locator('.logged-actual').allInnerTexts(),['80 kg × 8 reps']);
    await click(next,'home');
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
    assert.equal(await observer.evaluate(name => new Promise(ok => {
      const req = indexedDB.open(name,1);
      req.onerror = () => ok(req.error.name);
      req.onsuccess = () => { req.result.close(); ok('opened'); };
    }),dbName),'VersionError');
    assert.deepEqual(errors,[]);
    console.log('PASS: offline v9 edit/select/clear across reopen, prior History and preference, preserved Rest then finish, and v1 rollback rejected.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
