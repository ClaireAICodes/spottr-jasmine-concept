const assert = require('node:assert/strict');
const {readFileSync, mkdirSync} = require('node:fs');
const {createServer} = require('node:http');
const {join, extname} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const types = {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const root = process.env.SPOTTR_ROOT || join(__dirname,'..');
const proof = process.env.SPOTTR_PROOF;
let online = true;
const server = createServer((req,res) => {
  const match = /^\/spottr\/([\w.-]+)?$/.exec(req.url);
  const name = match && (match[1] || 'index.html');
  try {
    if (!online || !name || !types[extname(name)]) throw new Error();
    const bytes = readFileSync(join(root,name));
    res.writeHead(200,{'Content-Type':types[extname(name)]}).end(bytes);
  } catch { res.writeHead(404).end(); }
});

async function inspect(page, action, key) {
  const button = page.getByRole('button',{name:action});
  await button.waitFor(); // Visibility wait does not scroll or focus.
  const box = await button.evaluate(el => {
    const main = document.querySelector('main');
    const r = el.getBoundingClientRect(), m = main.getBoundingClientRect();
    const rail = document.querySelector('.primary-rail').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const label = range.getBoundingClientRect();
    const hit = (x,y) => el.contains(document.elementFromPoint(x,y));
    const limit = Math.min(m.bottom,rail.top,innerHeight);
    const inView = rect => rect.width > 0 && rect.height > 0 && rect.top >= Math.max(0,m.top)
      && rect.bottom <= limit && rect.left >= Math.max(0,m.left) && rect.right <= Math.min(m.right,innerWidth);
    const home = document.querySelector('#home');
    const art = home.querySelector('.art img');
    const a = art?.getBoundingClientRect(), h = home.querySelector('h1').getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,limit,full:inView(r),
      center:hit(r.x+r.width/2,r.y+r.height/2),bottomHit:hit(r.x+r.width/2,r.bottom-2),
      label:inView(label)&&hit(label.x+label.width/2,label.y+label.height/2),
      cold:!main.scrollTop&&!scrollY&&[document.body,home.querySelector('h1')].includes(document.activeElement),
      offline:!navigator.onLine&&!!navigator.serviceWorker.controller,
      separate:!el.textContent.startsWith('Resume')||!a?.width||a.left>=h.right||a.right<=h.left||a.top>=h.bottom||a.bottom<=h.top,
      single:main.scrollWidth===main.clientWidth&&document.documentElement.scrollWidth===innerWidth&&
        ![home,...home.querySelectorAll('*')].some(e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight),
      x:r.x+r.width/2,y:r.bottom-2};
  });
  if (proof) await page.screenshot({path:join(proof,`${key}.png`)});
  console.log(JSON.stringify({key,...box}));
  for (const prop of ['cold','offline','single','full','center','bottomHit','label','separate']) {
    assert.equal(box[prop],true,`${key}: ${prop}`);
  }
  return box;
}

async function inspectReady(page, title, key) {
  const exercise = title ? 'Seated press' : 'Chest press';
  await page.getByRole('heading',{name:exercise,exact:true}).waitFor();
  const label = page.getByText(title ?? 'Upper body',{exact:true});
  assert.equal(await label.textContent(),title ?? 'Upper body');
  const layout = await label.evaluate(el => {
    const main = document.querySelector('main'), row = el.parentElement;
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = [...range.getClientRects()].map(r=>r.toJSON());
    const badge = row.querySelector('[data-online-label]').getBoundingClientRect();
    const bounds = row.getBoundingClientRect(), viewport = main.getBoundingClientRect();
    return {lines,width:innerWidth,main:main.scrollWidth,document:document.documentElement.scrollWidth,
      full:lines.length>0&&lines.every(r=>r.width>0&&r.left>=Math.max(0,bounds.left,viewport.left)&&
        r.right<=Math.min(innerWidth,bounds.right,viewport.right)&&r.top>=Math.max(0,viewport.top)&&
        r.bottom<=Math.min(innerHeight,viewport.bottom)),
      separate:lines.every(r=>r.right<=badge.left||r.left>=badge.right||r.bottom<=badge.top||r.top>=badge.bottom)};
  });
  if (proof) await page.screenshot({path:join(proof,`${key}-ready.png`)});
  console.log(JSON.stringify({key:`${key}-ready`,...layout}));
  assert.ok(layout.document<=layout.width&&layout.main<=layout.width,`${key}: Ready horizontal overflow`);
  assert.ok(layout.full&&layout.separate,`${key}: Ready title clipped or overlapping badge`);
  await page.getByText(title?'On this device · Offline':'Demo · Offline',{exact:true}).waitFor();
  if (title) {
    await page.getByText('Seat three',{exact:true}).waitFor();
    assert.match(await page.locator('main > section .wrap > .lab').innerText(),/Ready · Set 1 of 2/i);
  }
  assert.match(await page.locator('.load').innerText(),title?/20 kg × 15 reps/:/80 kg × 8 reps/);
  const start = page.getByRole('button',{name:/^Start set/});
  await start.click({trial:true});
  await page.getByRole('button',{name:/^Set queue/}).click();
  await page.getByRole('heading',{name:'Set queue',exact:true}).waitFor();
  await page.getByRole('button',{name:/^Back to set/}).click();
  await page.getByRole('heading',{name:exercise,exact:true}).waitFor();
  await start.click();
  await page.getByRole('button',{name:'End set',exact:true}).waitFor();
}

(async()=>{
  if (proof) mkdirSync(proof,{recursive:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}/spottr/`;
  let browser;
  const failures=[];
  try {
    browser=await chromium.launch({channel:'chrome'});
    console.log(`Chrome ${browser.version()}`);
    for (const width of [320,860,1280]) {
      for (const [key,title] of [['solid','W'.repeat(48)],['long','Wednesday strength and conditioning at the waterfront'],['short','Upper strength'],['demo',null]]) {
        if (process.env.SPOTTR_SOLID_ONLY && key!=='solid') continue;
        online=true;
        const context=await browser.newContext({viewport:{width,height:width===320?568:800},hasTouch:width<1000,reducedMotion:width===1280?'no-preference':'reduce'});
        try {
          const setup=await context.newPage();
          await setup.goto(url);
          await setup.locator('#open').waitFor();
          await setup.waitForFunction(()=>!!navigator.serviceWorker.controller);
          if (title) {
            await setup.evaluate(async name=>{
              const store=await (await import('./save.mjs')).openWorkoutStore();
              await store.createGym('session-gym',{name:'New gym',address:'Pier 3'});
              await store.createGym('active-gym',{name:'Other gym',address:'Pier 9'});
              await store.setActiveGym((await store.readGyms()).selection,'active-gym');
              await store.createExercise('press',{name:'Seated press',category:'Push',setup:'Seat three'});
              const result = await store.savePersonalTemplate({id:'plan',operationId:'seed',expectedRevision:null,name,gymId:'session-gym',rows:[{key:'press-row',exerciseId:'press',slots:[{key:'warm',kg:'20',reps:'15'},{key:'work',kg:'37.5',reps:'8'}]}]});
              if (result.template?.name !== name) throw new Error('Personal fixture not saved');
            },title);
          }
          online=false;
          await context.setOffline(true);
          assert.equal(await setup.evaluate(()=>fetch('uncached').then(()=>true,()=>false)),false);
          if (title) {
            await setup.reload();
            await setup.locator('#rail-workouts').click();
            await setup.locator('#workout-row-plan').click();
            await setup.locator('#workout-start').click();
            await setup.locator('#start').waitFor();
            await setup.evaluate(async()=>{
              const store=await (await import('./save.mjs')).openWorkoutStore();
              await store.savePersonalTemplate({id:'plan',operationId:'rename',expectedRevision:1,name:'Edited after Start',gymId:null,rows:[]});
              const edited = await store.editExercise('press',1,{name:'Replacement press',category:'Pull',setup:'Replacement setup'},[]);
              if (edited.exercise?.name !== 'Replacement press') throw new Error('Exercise edit fixture not saved');
            });
          }
          await setup.close();
          const page=await context.newPage();
          const errors=[];
          page.on('pageerror',e=>errors.push(e.message));
          assert.ok((await page.goto(url)).fromServiceWorker());
          if (title) {
            await page.getByRole('heading',{name:title,exact:true}).waitFor();
            assert.equal(await page.locator('#home .place').innerText(),'New gym');
            assert.match(await page.locator('#my-gyms').innerText(),/Other gym[\s\S]*Workout: New gym/);
          } else {
            await page.getByText('Demo template',{exact:true}).waitFor();
          }
          const {x,y}=await inspect(page,title?/Resume workout/:/Start workout/,`${width}-${key}`);
          await page.mouse.click(x,y); // Real hit at the previously measured coordinate.
          await inspectReady(page,title,`${width}-${key}`);
          assert.deepEqual(errors,[]);
        } catch (error) { failures.push(error);console.error(`${width}-${key}`,error); }
        finally { await context.close(); }
      }
    }
    assert.equal(failures.length,0);
  } finally { await browser?.close();server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
