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
    console.log(`PASS Chrome ${browser.version()}: offline draft save and reopen`);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
