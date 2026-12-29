const assert = require('node:assert/strict');
const {join} = require('node:path');

const ui = page => ({
  $: selector=>page.locator(selector),
  click: id=>page.locator('#'+id).click(),
  heading: name=>page.getByRole('heading',{name,exact:true,level:1}).waitFor(),
  order: ()=>page.locator('[data-strip] h2').allTextContents(),
  button: name=>page.getByRole('button',{name,exact:true}),
  spot: label=>page.getByRole('button',{name:new RegExp('^'+label+',')})
});
const templateOrder = ['Chest press','Seated row','Lat pulldown','Cable curl'];
const reordered = ['Seated row','Chest press','Lat pulldown','Cable curl'];
const focused = locator => locator.evaluate(el=>el===document.activeElement);
const timer = page => page.locator('[role=timer]').textContent();
const shot = (page,folder,name) => folder && page.screenshot({path:join(folder,`s02-${name}.png`)});

async function reloadOffline(page){
  assert.equal((await page.reload()).fromServiceWorker(),true);
  await ui(page).click('open');
}

async function lineup({browser,url,evidence}) {
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const p = await ctx.newPage();p.setDefaultTimeout(5000);
    const {$,click,heading,button,spot,order} = ui(p);
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await reloadOffline(p);await heading('Chest press');
    await click('pass'); await p.getByText('Chest press · Set 1 skipped. Return from Set queue.',{exact:true}).filter({visible:true}).first().waitFor();
    assert.match(await $('.floor .wrap > .lab').innerText(),/Set 2 of 3/i);
    await click('skip');await heading('Skip Chest press?');
    assert.match(await $('main').innerText(),/Sets 2, 3 will be marked skipped/);
    await p.keyboard.press('Escape');await heading('Chest press');assert.ok(await focused($('#skip')));
    await click('skip'); await click('keep'); await heading('Chest press');assert.ok(await focused($('#skip')));
    await click('skip'); await click('omit');await heading('Seated row');assert.ok(await focused($('h1')));
    await click('queue');await heading('Set queue');assert.deepEqual(await order(),templateOrder);
    assert.match(await spot('Chest press · Set 1').innerText(),/Skipped/);
    await p.keyboard.press('Shift+Tab');assert.ok(await focused($('#back')));
    await p.keyboard.press('Tab');assert.ok(await focused(button('Move Chest press up')));
    await p.keyboard.press('Tab');assert.ok(await focused(button('Move Chest press down')));
    await p.keyboard.press('Enter');
    await p.getByText('Chest press moved to 2 of 4. This workout only.',{exact:true}).waitFor({state:'attached'});
    assert.deepEqual(await order(),reordered);assert.ok(await focused(button('Move Chest press down')));
    await p.keyboard.press('Space');
    await p.getByText('Chest press moved to 3 of 4. This workout only.',{exact:true}).waitFor({state:'attached'});
    await p.keyboard.press('Enter');
    await p.getByText('Chest press moved to 4 of 4. This workout only.',{exact:true}).waitFor({state:'attached'});
    assert.equal(await button('Move Chest press down').getAttribute('aria-disabled'),'true');
    assert.ok(await focused(button('Move Chest press down')));
    await p.keyboard.press('Space');
    assert.equal((await order()).at(-1),'Chest press');
    assert.ok(await p.evaluate(()=>document.querySelector('[data-strip]:last-child').getBoundingClientRect().bottom<=document.querySelector('.dock').getBoundingClientRect().top));
    assert.deepEqual(await p.evaluate(()=>[document.documentElement.scrollWidth>innerWidth,[...document.querySelectorAll('button')].filter(b=>b.offsetWidth<44||b.offsetHeight<44).length]),[false,0]);
    await shot(p,evidence,'short-queue-focus');
    await p.keyboard.press('Escape');await heading('Seated row');assert.ok(await focused($('#queue')));
    await p.goBack();await $('#open').waitFor();assert.match(await $('#open').innerText(),/Resume/);
    await reloadOffline(p);await heading('Seated row');await click('queue');
    assert.equal((await order()).at(-1),'Chest press');
    await spot('Chest press · Set 3').click();await heading('Chest press');assert.ok(await focused($('h1')));
    assert.match(await $('.load').innerText(),/75 kg × 10 reps/);
    await shot(p,evidence,'short-return-ready');
    await click('start');await $('#end').waitFor();assert.equal(await $('#queue, #pass, #skip').count(),0);
    await click('end');await $('#commit').waitFor();assert.equal(await $('#queue, #pass, #skip').count(),0);
    await click('commit');await heading('Rest');assert.match(await $('main').innerText(),/Chest press · Set 3\s+75 kg × 10 reps saved/);
    assert.match(await $('main').innerText(),/Next: Seated row · Set 1/); // wraps past the last strip
    await p.waitForFunction(()=>document.querySelector('[role=timer]').textContent>='00:02');
    await click('queue');await heading('Set queue');const elapsed=await timer(p);
    assert.ok(elapsed>='00:02');assert.equal(await spot('Chest press · Set 3').isDisabled(),true);
    await shot(p,evidence,'short-rest-dock');
    await p.setViewportSize({width:1366,height:768});await shot(p,evidence,'wide-rest-queue');
    await spot('Lat pulldown · Set 2').click();await heading('Rest');
    assert.match(await $('main').innerText(),/75 kg × 10 reps saved/);
    assert.match(await $('main').innerText(),/Next: Lat pulldown · Set 2/);assert.ok(await timer(p)>=elapsed);
    await reloadOffline(p);await heading('Rest');assert.ok(await timer(p)>=elapsed);
    await click('queue'); await click('stop');await heading('Lat pulldown');
    assert.match(await $('.load').innerText(),/55 kg × 10 reps/);
    for (let i=0;i<3;i++) {await click('skip');await click('omit');}
    await heading('Finish workout?');
    await click('queue');await heading('Set queue');assert.match(await $('li').last().innerText(),/Incomplete · 1\/3 logged/);
    await spot('Chest press · Set 2').click();await heading('Chest press');await click('pass');await heading('Finish workout?');
    await click('finish');await heading('Workout saved');
    await p.reload();await click('open');await heading('Chest press');await click('queue');assert.deepEqual(await order(),templateOrder);
    await click('back');await click('home');await click('history'); await $('summary').click();
    assert.deepEqual((await $('.closeout-occurrence h3').allTextContents()).map(s=>s.replace(/^\d+ /,'')),['Seated row','Lat pulldown','Cable curl','Chest press']);
    assert.deepEqual(await $('.closeout-occurrence td strong').allTextContents(),['Skipped','Skipped','Skipped','Skipped','Skipped','Skipped','Skipped','Skipped','Skipped','75 kg × 10 reps']);
    assert.match(await $('.closeout-spread').innerText(),/1 set logged · 9 skipped/);
    await shot(p,evidence,'frozen-history');assert.deepEqual(errors,[]);
    console.log('offline lineup, keyboard and short rest, wrap/return, and frozen history PASS');
  } finally {await ctx.close();}
}

async function races({browser,url,evidence,abortNext}) {
  const ctx = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try {
    const a=await ctx.newPage(),b=await ctx.newPage();
    for (const p of [a,b]) {p.setDefaultTimeout(5000);await p.goto(url);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);}
    await ctx.setOffline(true);
    const x=ui(a), y=ui(b);
    await reloadOffline(a);await x.click('queue');await x.heading('Set queue');
    await reloadOffline(b);await y.click('queue');await y.heading('Set queue');
    await abortNext(a,'put','sessions');
    const move = 'Move Chest press down';
    await x.button(move).click();await a.getByRole('alert').getByText('Queue not saved. Try again.').waitFor();
    assert.equal(await a.evaluate(()=>window.abortedAfterRequest),1);
    assert.deepEqual(await x.order(),templateOrder);assert.ok(await focused(x.button(move)));
    assert.match(await x.spot('Chest press · Set 1').innerText(),/Ready/);
    await shot(a,evidence,'queue-write-failure');
    await a.keyboard.press('Enter');
    await a.getByText('Chest press moved to 2 of 4. This workout only.',{exact:true}).waitFor({state:'attached'});
    // A stale relative move must neither reverse the winner nor move its row twice.
    await y.button(move).click();await y.$('#notice.problem').waitFor();
    assert.match(await y.$('#notice').innerText(),/Workout changed/);
    assert.deepEqual(await y.order(),reordered);assert.ok(await focused(y.button(move)));
    await y.spot('Lat pulldown · Set 2').click();await y.heading('Lat pulldown');
    await x.spot('Cable curl · Set 1').click();await x.$('#notice.problem').waitFor();
    assert.deepEqual(await x.order(),reordered);
    assert.match(await x.spot('Lat pulldown · Set 2').innerText(),/Ready/);
    await reloadOffline(a);await x.heading('Lat pulldown');assert.match(await x.$('.load').innerText(),/55 kg × 10 reps/);
    console.log('offline post-request abort, keyboard retry, and two stale queue mutations PASS');
  } finally {await ctx.close();}
}

// Seed persisted sessions through the real IndexedDB schema, as if they had
// been written before this shell loaded. No production fixtures or hooks.
async function seed(page,kind) {
  await page.evaluate(async kind=>{
    const {demo,newSession} = await import('./workout.mjs');
    const session = kind==='legacy' ? {id:'legacy',setId:'legacy:1',plan:{...demo},start:1000,started:2000,ended:3000,phase:'confirm',revision:2,draft:{kg:'83',reps:'9'}} :
      newSession('duplicate',1000,[{...demo,targets:[[80,8]]},{...demo,targets:[[75,10]]}]);
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open(`spottr-s01:${location.pathname}`,1);
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result, tx=db.transaction(['meta','sessions'],'readwrite');
        tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);
        tx.objectStore('meta').put(session.id,'active');tx.objectStore('sessions').add(session);
      };
    });
  },kind);
}

async function storedFixtures({browser,url}) {
  for (const kind of ['legacy','duplicate']) {
    const ctx=await browser.newContext();
    try {
      const p=await ctx.newPage();p.setDefaultTimeout(5000);const {$,click,heading,button}=ui(p);
      await p.goto(url);await $('#open').waitFor();await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await seed(p,kind);await ctx.setOffline(true);await reloadOffline(p);
      if (kind==='legacy') {
        await heading('Confirm set');assert.equal(await $('#kg').inputValue(),'83');
        await click('commit');await heading('Rest');assert.equal(await $('#queue').count(),0);
        await reloadOffline(p);await heading('Rest');await click('stop');
      } else {
        await click('queue');await heading('Set queue');
        await button('Move Chest press down').first().click();
        await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('moved to 2'));
        assert.equal(await $('[aria-current=step]').getAttribute('aria-label'),'Chest press · Set 1, Ready, 80 kg × 8');
        await click('back');await click('start');await click('end');await $('#kg').fill('82.5');await $('#reps').fill('9');await click('commit');
        await heading('Rest');assert.equal(await $('.award').innerText(),'Double PR!');
        await click('stop');await heading('Chest press');assert.match(await $('.load').innerText(),/75 kg × 10 reps/);
        await click('start');await click('end');await $('#kg').fill('82.5');await $('#reps').fill('9');await click('commit');
        await heading('Rest');assert.equal(await $('.award').count(),0);await click('stop');
      }
      await heading('Finish workout?');await click('finish');await heading('Workout saved');await p.reload();await click('history');await $('summary').click();
      assert.deepEqual(await $('.logged-actual').allTextContents(),kind==='legacy'?['83 kg × 9 reps']:['82.5 kg × 9 reps','82.5 kg × 9 reps']);
      console.log(`${kind} persisted session, actuals and records PASS`);
    } finally {await ctx.close();}
  }
}

exports.exerciseQueue = async options => {
  await lineup(options);
  await races(options);
  await storedFixtures(options);
};