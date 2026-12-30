const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseLibraryUI({browser,url,blockWrites}) {
  const ctx=await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const page=await ctx.newPage();
    page.setDefaultTimeout(7500);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const $=selector=>page.locator(selector);
    const click=id=>$('#'+id).click();
    const key=name=>page.keyboard.press(name);
    const focused=selector=>page.waitForFunction(selector=>document.activeElement.matches(selector),selector);
    const heading=name=>page.getByRole('heading',{name,exact:true,level:1}).waitFor();
    const checkAccess=async()=>{
      if (!process.env.SPOTTR_AXE_MODULE) return;
      if (!await page.evaluate(()=>!!window.axe)) await page.addScriptTag({path:join(process.env.SPOTTR_AXE_MODULE,'axe.min.js')});
      const issues=await page.evaluate(async()=> (await window.axe.run()).violations
        .filter(issue=>['serious','critical'].includes(issue.impact)).map(issue=>issue.id));
      assert.deepEqual(issues,[]);
    };
    const search=$('#exercise-query');
    const row=id=>$(`[data-exercise-id="${id}"]`);
    const offlineReload=async()=>assert.equal((await page.reload()).fromServiceWorker(),true);
    const store=(method,...args)=>page.evaluate(async ([method,args])=>{
      window.fixtureStore ??= await (await import('./save.mjs')).openWorkoutStore();
      return window.fixtureStore[method](...args);
    },[method,args]);
    const fixture=(method,...args)=>page.evaluate(([method,args])=>new Promise((resolve,reject)=>{
      const request=indexedDB.open(`spottr-s01:${location.pathname}`);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('exercises','readwrite');
        tx.objectStore('exercises')[method](...args);
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    }),[method,args]);
    const failRead=method=>page.evaluate(method=>{
      const original=IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method]=function(...args) {
        if (this.name==='exercises') {
          IDBObjectStore.prototype[method]=original;
          throw new Error('Synthetic read fault');
        }
        return original.apply(this,args);
      };
    },method);

    await page.goto(url);
    await $('#open').waitFor();
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    assert.deepEqual(await $('.primary-rail button').allTextContents(),['Home','Exercises','Workouts','History','Settings']);
    await $('#rail-exercises').focus();await key('Enter');await focused('h1');
    await page.getByRole('heading',{name:'No exercises yet'}).waitFor();
    assert.equal(await search.count(),0);
    assert.equal(await page.getByRole('button',{name:/new exercise/i}).count(),1);
    assert.equal(await page.getByRole('button',{name:/duplicate|edit exercise/i}).count(),0);

    const press={name:'Ｃhest press <Bench>',category:'Push',setup:'Seat <12>\nKeep wrists straight.'};
    assert.equal((await store('createExercise','demo-chest-press',press)).status,'saved');
    assert.equal((await store('createExercise','other',{...press,name:'Chest press <Bench>',setup:'Second station'})).status,'saved');
    for (let i=0;i<12;i++) await store('createExercise',`later-${i}`,{name:`Pull ${i}`,category:'Push'});
    const long={name:'ط'.repeat(90)+'<tag>',category:'Pull <A>',setup:'First line\nSecond line'};
    await store('createExercise','imported',long);
    await fixture('put',{...(await store('readExercise','imported')),origin:'imported'});

    const writer=await ctx.newPage();
    await writer.goto(url);await writer.locator('#open').waitFor();
    await ctx.setOffline(true);
    await assert.rejects(page.evaluate(()=>fetch('uncached-proof.txt')));
    await offlineReload();await focused('h1');await search.waitFor();
    const [panel,rail]=await Promise.all([$('main').boundingBox(),$('.primary-rail').boundingBox()]);
    assert.equal(panel.y+panel.height,rail.y);
    assert.equal(rail.y+rail.height,568);
    await checkAccess();
    await search.focus();await page.keyboard.type('chest');await focused('#exercise-query');
    assert.equal(await $('.exercise-count').textContent(),'2 of 15 exercises');
    assert.match(await row('demo-chest-press').textContent(),/#01.*Seat <12>/s);
    assert.match(await row('other').textContent(),/#02.*Second station/s);
    await key('Tab');await focused('#exercise-clear');
    await key('Tab');await focused('#exercise-new');
    await key('Tab');await focused('[data-exercise-id="demo-chest-press"]');
    await key('Enter');await heading(press.name);await focused('h1');
    assert.equal(await $('.exercise-notes').textContent(),press.setup);
    assert.equal(await $('.exercise-notes').locator('*').count(),0);
    assert.equal(await $('.primary-rail').isVisible(),false);
    await checkAccess();
    await offlineReload();await heading(press.name);
    await focused('h1');await key('Shift+Tab');await focused('#exercise-back');await key('Enter');
    await focused('[data-exercise-id="demo-chest-press"]');assert.equal(await search.inputValue(),'chest');
    await page.goForward();await heading(press.name);await page.goBack();await focused('[data-exercise-id="demo-chest-press"]');

    await search.fill('no match');await page.getByRole('heading',{name:'No matches'}).waitFor();
    await $('[data-clear-query]').press('Enter');await focused('#exercise-query');assert.equal(await search.inputValue(),'');
    await search.fill('pull <a>');assert.equal(await $('.exercise-count').textContent(),'1 of 15 exercises');
    assert.match(await row('imported').textContent(),/Imported/);
    await row('imported').click();await heading(long.name);
    await page.setViewportSize({width:1024,height:768});
    const [identity,setup]=await Promise.all([$('.exercise-patch').boundingBox(),$('.exercise-notes').boundingBox()]);
    assert.ok(identity.x+identity.width<setup.x);
    await page.setViewportSize({width:320,height:568});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await fixture('delete','imported');await offlineReload();
    await heading('Exercise unavailable');await click('exercise-back');await focused('#exercise-query');
    await search.fill('push');await row('later-9').scrollIntoViewIfNeeded();
    const before=await $('main').evaluate(el=>el.scrollTop);assert.ok(before>100);
    await row('later-9').click();await heading('Pull 9');await page.goBack();
    await focused('[data-exercise-id="later-9"]');assert.equal(await search.inputValue(),'push');
    assert.ok(Math.abs(await $('main').evaluate(el=>el.scrollTop)-before)<20);

    await click('rail-history');await heading('History');await click('home');await focused('#rail-history');
    await click('rail-settings');await heading('Settings');await page.getByRole('switch').waitFor();
    await page.goBack();await focused('#rail-settings');assert.equal(await search.inputValue(),'push');
    await click('rail-home');await focused('#rail-exercises');
    assert.match(await $('.art .count').textContent(),/Ｃhest press <Bench>/);
    await blockWrites(writer,'exercises');
    try {
      await click('rail-exercises');
      await page.getByText('Loading exercises…',{exact:true}).waitFor();
      await click('rail-settings');await heading('Settings');
      await page.getByRole('switch').waitFor();
    } finally {await writer.evaluate(()=>{window.releaseWrites=true;});}
    // Queue behind the held write and the old roster read before checking for stale rendering.
    await store('readExercises');await heading('Settings');
    await click('rail-home');await $('#open').waitFor();
    await failRead('getAll');await click('rail-exercises');await focused('.exercise-read-error [role=alert]');
    assert.equal(await page.getByRole('heading',{name:'No exercises yet'}).count(),0);
    await key('Tab');await focused('.exercise-read-error button');await key('Enter');await row('demo-chest-press').waitFor();
    await failRead('get');await row('demo-chest-press').click();await focused('.exercise-read-error [role=alert]');
    await key('Tab');await focused('.exercise-read-error button');await key('Enter');await heading(press.name);
    await click('exercise-back');await focused('[data-exercise-id="demo-chest-press"]');
    await search.fill('chest');await row('demo-chest-press').click();await heading(press.name);
    await store('editExercise','demo-chest-press',1,{name:'New start',category:'Push',setup:press.setup});
    await click('exercise-back');await focused('#exercise-query');
    await click('rail-home');await click('open');await heading('New start');
    assert.equal(await $('.ready-setup span').textContent(),press.setup);
    await store('editExercise','demo-chest-press',2,{name:'Future only',category:'Push',setup:'Different setup'});
    await click('home');assert.match(await $('.art .count').textContent(),/New start/);
    await click('open');await heading('New start');assert.equal(await $('.ready-setup span').textContent(),press.setup);
    assert.deepEqual(errors,[]);
    console.log('Exercise UI: controlled offline list/detail/reload; stable bibs, Unicode search, escaped setup, keyboard return and retries; frozen active Home/Ready PASS');
  } finally {await ctx.close();}
}

module.exports={exerciseLibraryUI};