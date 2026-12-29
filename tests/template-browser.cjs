const assert = require('node:assert/strict');
const {join} = require('node:path');
const axeModule = process.env.SPOTTR_AXE_MODULE;

const views = page => {
  const $ = selector=>page.locator(selector);
  return {$, click:id=>$('#'+id).click(), heading:name=>page.getByRole('heading',{name,level:1,exact:true}).waitFor(),
    button:name=>page.getByRole('button',{name,exact:true}), text:s=>$(s).innerText()};
};
const timer = page=>page.locator('[role=timer]').textContent();
const shot = (page,folder,name)=>folder && page.screenshot({path:join(folder,`s02b-${name}.png`),fullPage:true});
const viewportShot = (page,folder,name)=>folder && page.screenshot({path:join(folder,`s02b-${name}.png`)});
async function focusedInViewport(page) {
  return page.evaluate(()=>{
    const el=document.activeElement, {top,bottom,left,right}=el.getBoundingClientRect();
    const {outlineStyle,outlineWidth}=getComputedStyle(el);
    return {id:el.id||el.tagName, top:Math.round(top), bottom:Math.round(bottom),
      visible:top>=0 && bottom<=innerHeight && left>=0 && right<=innerWidth && bottom>top,
      outlined:outlineStyle!=='none' && parseFloat(outlineWidth)>0};
  });
}

async function recordRecovery(page,evidence,name,controls) {
  const states=[];
  for (const [i,id] of controls.entries()) {
    if (i) await page.keyboard.press('Tab');
    const state=await focusedInViewport(page);
    console.log(`320x568 ${name} expected ${id}: ${JSON.stringify(state)}`);
    await viewportShot(page,evidence,`${name}-${id}`);
    states.push({expected:id,actual:state.id,visible:state.visible,outlined:state.outlined});
  }
  return states;
}
async function offlineOpen(page) {
  assert.equal((await page.reload()).fromServiceWorker(),true);
  await views(page).click('open');
}
async function load(page,url) {
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.locator('#open').waitFor();
}
async function finish(page,count) {
  const {click,heading} = views(page);
  for (let i=0;i<count;i++) {await click('skip');await click('omit');}
  await heading('Finish workout?');await click('finish');await heading('Workout saved');
}
async function fit(page) {
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,
    [...document.querySelectorAll('main button')].filter(b=>b.getBoundingClientRect().width<44||b.getBoundingClientRect().height<44).map(b=>b.id)]),[false,[]]);
  if (axeModule) {
    if (!await page.evaluate(()=>!!window.axe)) await page.addScriptTag({path:join(axeModule,'axe.min.js')});
    const violations = await page.evaluate(async ()=>(await window.axe.run()).violations
      .filter(v=>['serious','critical'].includes(v.impact)).map(v=>[v.id,v.nodes.map(n=>n.target)]));
    assert.deepEqual(violations,[]);
  }
}

async function decisions({browser,url,evidence,abortNext},choice) {
  const acceptRest = choice==='accept-rest', acceptReady = choice==='promote-ready';
  const width = acceptRest?320:acceptReady?390:1280, height = acceptRest?568:acceptReady?844:800;
  const ctx = await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  try {
    const page = await ctx.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const recovery=[];
    const {$,click,heading,button,text} = views(page);
    await load(page,url);await ctx.setOffline(true);await offlineOpen(page);
    await heading('Chest press');await click('adjust');await heading('Adjust target');
    await $('#kg').fill('0');await click('apply');assert.equal(await $('#kg').getAttribute('aria-invalid'),'true');
    await $('#kg').fill('75');await page.keyboard.press('Escape');await heading('Chest press');
    assert.match(await text('.load'),/80 kg × 8 reps/);
    await click('adjust');await $('#kg').fill('75');await fit(page);await shot(page,evidence,`${choice}-adjust`);
    if (acceptRest) {
      await abortNext(page,'put','sessions');await $('#apply').press('Enter');
      await page.getByRole('alert').getByText('Target not applied. Try again.').waitFor();
      assert.equal(await $('#kg').inputValue(),'75');
      assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
      recovery.push(...await recordRecovery(page,evidence,'failed-apply',['notice','apply']));
    }
    await click('apply');await heading('Chest press');await $('#save-template').waitFor();
    await page.waitForFunction(()=>document.activeElement.id==='adjust');await fit(page);
    if (acceptRest) assert.ok(await $('#start').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight &&
      b.compareDocumentPosition(document.querySelector('#target-copy')) & Node.DOCUMENT_POSITION_FOLLOWING));
    await shot(page,evidence,`${choice}-ready`);
    assert.match(await text('.load'),/75 kg × 8 reps/);
    await offlineOpen(page);await $('#save-template').waitFor();
    if (acceptReady) await click('save-template');
    else await click('keep-template');
    assert.match(await text('#copy-receipt'),acceptReady?/Target saved · 75/:/Not updated · 80/);
    await offlineOpen(page);await $('#copy-receipt').waitFor();assert.equal(await $('#save-template').count(),0);
    await click('queue');
    assert.match(await $('[aria-current=step]').getAttribute('aria-label'),/75 kg × 8/);
    await click('back');await heading('Chest press');
    await click('start');await $('#end').waitFor();assert.match(await text('main'),/Target: 75 kg × 8 reps/);
    await click('end');await $('#commit').waitFor();assert.equal(await $('#kg').inputValue(),'75');
    await $('#kg').fill('85');await click('commit');await heading('Rest');
    await page.waitForFunction(()=>document.querySelector('[role=timer]').textContent>='00:01');
    assert.match(await text('.stub'),/Chest press · Set 1/);
    assert.match(await text('.stub'),acceptReady?/75 kg × 8\s+→\s+85 kg × 8/:/80 kg × 8\s+→\s+85 kg × 8/);
    assert.match(await text('main'),/Next: Chest press · Set 2/);
    assert.match(await text('.award'),/Double PR!/);
    if (acceptRest) {
      assert.ok(await $('#stop').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight &&
        document.querySelector('.floor .wrap > h2').getBoundingClientRect().bottom<=b.getBoundingClientRect().top));
      await viewportShot(page,evidence,'short-rest-viewport');
    }
    await fit(page);await shot(page,evidence,`${choice}-rest`);
    if (acceptRest) {
      // Abort after the session put: the template request has already succeeded,
      // but neither copy nor receipt may become durable.
      const elapsed=await timer(page);
      for (let i=0;i<10 && (await focusedInViewport(page)).id!=='save-template';i++) await page.keyboard.press('Tab');
      assert.equal((await focusedInViewport(page)).id,'save-template');
      await abortNext(page,'put','sessions');await page.keyboard.press('Enter');
      await page.getByRole('alert').getByText('Template not saved.').waitFor();
      assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1); // fresh document after reopen
      assert.match(await text('.stub'),/80 kg × 8\s+→\s+85 kg × 8/);
      assert.equal(await $('#copy-receipt').count(),0);
      recovery.push(...await recordRecovery(page,evidence,'failed-rest-copy',['copy-error','keep-template','save-template']));
      assert.equal(await $('#stop').isEnabled(),true);
      await page.waitForFunction(t=>document.querySelector('[role=timer]').textContent>t,elapsed);
      await shot(page,evidence,'aborted-rest-copy');
      await offlineOpen(page);await heading('Rest');
      assert.match(await text('.stub'),/80 kg × 8\s+→\s+85 kg × 8/);
      await click('save-template');
    } else await click('keep-template');
    assert.match(await text('#copy-receipt'),acceptRest?/Target saved · 85/:acceptReady?/Not updated · 75/:/Not updated · 80/);
    const elapsed = await timer(page);
    await offlineOpen(page);await $('#copy-receipt').waitFor();
    assert.equal(await $('#save-template').count(),0);assert.ok(await timer(page)>=elapsed);
    assert.equal(await $('.award').count(),0);
    assert.match(await text('.quiet-pr'),/Weight PR.*85 kg[\s\S]*Set volume PR.*680 kg/);
    await click('stop');await heading('Chest press');assert.match(await text('.load'),/80 kg × 8 reps/);
    await finish(page,4);
    await $('.closeout-review summary').click();
    assert.deepEqual(await $('.logged-actual').allTextContents(),['85 kg × 8 reps']);
    assert.match(await text('.closeout-occurrence tbody tr:first-child td >> nth=0'),/75 kg × 8 reps\s*Adjusted/);
    await click('history');await $('.closeout-entry[open] summary').waitFor();
    const history = await $('.closeout-spread').innerText();
    await click('home');
    const expected = acceptRest?85:acceptReady?75:80;
    assert.match(await text('.days'),new RegExp(`${expected} kg × 8 reps`));
    await click('open');await heading('Chest press');assert.match(await text('.load'),new RegExp(`${expected} kg × 8 reps`));
    await click('queue');assert.match(await button('Chest press · Set 2, Remaining, 80 kg × 8').innerText(),/Remaining/);
    await click('back');await click('home');await click('history');await $('summary').click();
    assert.equal(await $('.closeout-spread').innerText(),history);assert.deepEqual(errors,[]);
    assert.deepEqual(recovery.filter(({expected,actual,visible,outlined})=>expected!==actual||!visible||!outlined),[],
      'Failed writes must focus the visible inline alert, then Tab to visible recovery controls');
    console.log(`offline override → ${choice}; reopen, fresh slot targets and immutable History PASS`);
  } finally {await ctx.close();}
}

// External records are fixtures used to exercise legitimate later template
// revisions or ambiguous source data; all consent uses the real served UI.
async function mutateTemplate(page,kind) {
  await page.evaluate(async kind=>{
    const {defaultTemplate} = await import('./workout.mjs');
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open(`spottr-s01:${location.pathname}`);
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result, tx=db.transaction('meta','readwrite');
        tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);
        const meta = tx.objectStore('meta'), key='template:demo-upper';
        if (kind==='deleted') {meta.delete(key);return;}
        if (kind==='duplicate') {
          const t=defaultTemplate(), first=t.rows[0];
          t.rows.splice(1,0,{...first,key:'second-press',slots:[{key:'second-press-first',targetKg:65,targetReps:9}]});
          meta.put(t,key);return;
        }
        const get=meta.get(key);
        get.onsuccess=()=>{
          const t=get.result;
          if (kind==='changed') {t.revision++;t.rows[0].slots[0].targetKg=82;}
          if (kind==='ambiguous') t.rows[0].slots[1].key=t.rows[0].slots[0].key;
          meta.put(t,key);
        };
      };
    });
  },kind);
}

async function orderAndRepeats({browser,url,evidence}) {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  try {
    const p=await ctx.newPage();const {$,click,heading,button,text}=views(p);
    await load(p,url);await mutateTemplate(p,'duplicate');await ctx.setOffline(true);await offlineOpen(p);
    await click('queue');await heading('Set queue');assert.equal(await $('#review').count(),0);
    await button('Move Chest press down').first().click();await $('#review').waitFor();
    await click('review');await heading('Save this order?');
    assert.deepEqual(await $('.review tbody .moved td').allTextContents(),['Chest press (1)','Chest press (2)','Chest press (2)','Chest press (1)']);
    await fit(p);await shot(p,evidence,'wide-order-review');
    await p.keyboard.press('Escape');await heading('Set queue');await p.waitForFunction(()=>document.activeElement.id==='review');
    await click('review');await p.goBack();await heading('Set queue');
    await click('review');await click('keep-template');await heading('Set queue');assert.equal(await $('#review').count(),0);
    await offlineOpen(p);await click('queue');assert.equal(await $('#review').count(),0);
    await button('Move Chest press up').nth(1).click();await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('moved to 1'));
    assert.equal(await $('#review').count(),0); // exact original order
    await button('Move Chest press down').first().click();await click('review');await click('save-template');
    assert.equal(await text('#copy-receipt'),'Template order saved');await shot(p,evidence,'wide-order-receipt');
    await offlineOpen(p);await click('queue');await $('#copy-receipt').waitFor();assert.equal(await $('#review').count(),0);
    await button('Chest press · Set 1, Remaining, 65 kg × 9').click();await click('start');await click('end');
    await $('#reps').fill('7');await click('commit');await heading('Rest');assert.equal(await $('.award').count(),0);
    await click('save-template');assert.match(await text('#copy-receipt'),/65 kg × 7/);
    await click('queue');await button('Move Chest press down').first().click();
    await click('review');await heading('Save this order?');
    await click('stop');await finish(p,4); // the second order proposal was not copied
    await click('history');await $('.closeout-entry[open] summary').waitFor();assert.deepEqual(await $('.logged-actual').allTextContents(),['65 kg × 7 reps']);
    await click('home');assert.match(await text('.days'),/65 kg × 7 reps/);
    await click('open');await heading('Chest press');assert.match(await text('.load'),/65 kg × 7 reps/);
    await click('queue');assert.equal(await button('Chest press · Set 1, Remaining, 80 kg × 8').count(),1);
    console.log('offline order opt-in, Back/decline/reopen, duplicate occurrence and fewer-rep target PASS');
  } finally {await ctx.close();}
}

async function conflicts({browser,url,evidence}) {
  for (const kind of ['changed','deleted','ambiguous','stale-tab']) {
    const ctx=await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
    try {
      const a=await ctx.newPage(), b=await ctx.newPage();
      await load(a,url);await load(b,url);await ctx.setOffline(true);
      const x=views(a), y=views(b);
      await offlineOpen(a);await x.click('start');await x.click('end');await x.$('#kg').fill('85');await x.click('commit');await x.heading('Rest');
      await offlineOpen(b);await y.heading('Rest');
      if (kind==='stale-tab') {
        await x.click('keep-template');await x.$('#copy-receipt').waitFor();
        await y.click('save-template');await b.getByRole('alert').getByText('Workout changed in another view.',{exact:false}).waitFor();
        assert.match(await y.text('#copy-receipt'),/Not updated · 80/);
      } else {
        await mutateTemplate(a,kind);
        await y.click('save-template');await y.$('#copy-receipt').waitFor();
        assert.match(await y.text('#copy-receipt'),kind==='changed'?/Template changed elsewhere/:/No matching template slot/);
        assert.equal(await y.$('.pair, #save-template').count(),0);
        await offlineOpen(b);await y.$('#copy-receipt').waitFor();assert.equal(await y.$('#save-template').count(),0);
      }
      await fit(b);if (kind==='changed') await shot(b,evidence,'short-source-conflict');
      await y.click('stop');await finish(b,4);
      await y.click('history');await y.$('.closeout-entry[open] summary').waitFor();assert.deepEqual(await y.$('.logged-actual').allTextContents(),['85 kg × 8 reps']);
      await y.click('home');
      if (kind==='deleted' || kind==='ambiguous') {
        // A broken future template now requires repair, not a demo fallback.
        await b.getByRole('alert').getByText(/needs repair/).waitFor();
        assert.equal(await y.$('#open').count(),0);
        assert.doesNotMatch(await y.text('.days'),/80 kg × 8 reps/);
      } else assert.match(await y.text('.days'),kind==='changed'?/82 kg × 8 reps/:/80 kg × 8 reps/);
      console.log(`${kind} rejects stale consent; saved actual remains immutable PASS`);
    } finally {await ctx.close();}
  }
}

async function stopDuringCopy({browser,url,evidence,blockWrites}) {
  const ctx=await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const a=await ctx.newPage(), b=await ctx.newPage();
    await load(a,url);await load(b,url);await ctx.setOffline(true);
    const x=views(a);
    await offlineOpen(a);await x.click('start');await x.click('end');await x.click('commit');await x.heading('Rest');
    await x.click('queue');await x.button('Move Chest press down').click();await x.click('review');await x.heading('Save this order?');
    await fit(a);await shot(a,evidence,'short-rest-review');
    await blockWrites(b);
    try {
      await x.click('save-template');await x.button('Saving template…').waitFor();
      const before=await timer(a);
      await a.waitForFunction(t=>document.querySelector('[role=timer]').textContent>t,before);
      assert.equal(await x.$('#stop').isEnabled(),true);
      await x.click('stop');
    } finally {await b.evaluate(()=>{window.releaseWrites=true;});}
    await x.heading('Chest press');assert.match(await x.text('.load'),/80 kg × 8 reps/);
    await x.click('queue');assert.equal(await x.text('#copy-receipt'),'Template order saved');
    assert.equal(await x.$('[data-strip] h2').first().textContent(),'Seated row');
    console.log('held template transaction keeps Rest ticking and serializes nested Stop PASS');
  } finally {await ctx.close();}
}

exports.exerciseTemplate = async options => {
  for (const choice of ['accept-rest','promote-ready','decline']) await decisions(options,choice);
  await orderAndRepeats(options);
  await conflicts(options);
  await stopDuringCopy(options);
  if (axeModule) console.log('S02b snapshots: no serious/critical axe violations');
};
