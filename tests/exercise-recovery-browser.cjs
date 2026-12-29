const assert = require('node:assert/strict');

async function copyReturn(page, scenario) {
  const drop=scenario!=='copy-native', missing=scenario==='copy-missing';
  const button=name=>page.getByRole('button',{name,exact:true});
  const query='Filtered', original='Filtered press 08';
  const id=await page.evaluate(async original=>{
    const db=await (await import('./save.mjs')).openWorkoutStore();
    let originalId;
    for (const name of [...Array.from({length:12},(_,i)=>`Filtered press ${String(i).padStart(2,'0')}`),'Unrelated squat']) {
      const id=crypto.randomUUID();
      const {status}=await db.createExercise(id,{name,category:'',setup:''});
      if (status!=='saved') throw new Error(`Fixture creation failed: ${status}`);
      if (name===original) originalId=id;
    }
    return originalId;
  },original);
  assert.equal((await page.reload()).fromServiceWorker(),true);
  await assert.rejects(page.evaluate(()=>fetch('./uncached-recovery-probe.txt')));
  const search=page.locator('#exercise-query'), rows=page.locator('.exercise-row');
  const row=rows.filter({hasText:original});
  await search.fill(query);
  assert.equal(await rows.count(),12);
  await row.scrollIntoViewIfNeeded();
  const y=await page.locator('main').evaluate(el=>el.scrollTop);
  assert.ok(y>0,'Fixture must capture nonzero roster scroll');
  await row.click();
  await button('Duplicate').click();
  const fields=['name','category','setup'].map(key=>page.locator(`#exercise-${key}`));
  const draft=['Unsaved copy name','Unsaved copy category','Unsaved copy setup\nSecond line'];
  for (let i=0;i<fields.length;i++) await fields[i].fill(draft[i]);
  const editorKey=await page.evaluate(drop=>{
    const transaction=IDBDatabase.prototype.transaction;
    const routes=[];
    const record=()=>routes.push({state:history.state,url:location.href});
    record();
    window.copyTrace={fields:[...document.querySelectorAll('.exercise-form input,.exercise-form textarea')],writes:0,drops:0,routes};
    IDBDatabase.prototype.transaction=function(...args) {
      const tx=transaction.apply(this,args);
      if (tx.mode==='readwrite' && tx.objectStoreNames.contains('exercises')) copyTrace.writes++;
      return tx;
    };
    for (const method of ['pushState','replaceState']) {
      const native=history[method];
      history[method]=function(...args) { native.apply(this,args); record(); };
    }
    addEventListener('popstate',record);
    if (drop) history.forward=()=>{copyTrace.drops++;};
    return history.state.editorKey;
  },drop);
  const keep=button('Keep editing');
  const checkDraft=async()=>{
    await keep.waitFor();
    assert.equal(await keep.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(await page.evaluate(()=>[
      history.state.editorKey,history.state.sourceId,
      copyTrace.fields.every((field,i)=>field===document.querySelectorAll('.exercise-form input,.exercise-form textarea')[i])
    ]),[editorKey,id,true]);
    assert.deepEqual(await Promise.all(fields.map(field=>field.inputValue())),draft);
  };
  await page.evaluate(()=>history.go(-2));
  await checkDraft();
  await page.keyboard.press('Enter');
  await page.locator('#exercise-setup:focus').waitFor();
  await page.evaluate(()=>history.back());
  await checkDraft();
  await page.keyboard.press('Tab');
  assert.equal(await button('Discard changes').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:original,exact:true}).waitFor();
  await page.locator('#exercise-copy:focus').waitFor();
  assert.deepEqual(await page.evaluate(()=>[copyTrace.drops,copyTrace.writes]),[drop?2:0,0]);
  if (missing) await page.evaluate(async id=>{
    // Rename out of the search from another store connection; no editor writes.
    const db=await (await import('./save.mjs')).openWorkoutStore();
    const row=await db.readExercise(id);
    const {status}=await db.editExercise(id,row.revision,{...row,name:'Renamed press'});
    if (status!=='saved') throw new Error(`Fixture rename failed: ${status}`);
  },id);
  await button('← Back to Exercises').click();
  await search.waitFor();
  assert.equal(await search.inputValue(),query,'Original must return to its invoking filter');
  assert.equal(await rows.count(),missing?11:12);
  assert.equal(await rows.filter({hasText:original}).count(),missing?0:1);
  if (missing) await page.locator('#exercise-query:focus').waitFor();
  else {
    await page.locator('.exercise-row:focus').waitFor();
    assert.equal(await page.locator('.exercise-row:focus').getAttribute('data-exercise-id'),id);
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),y);
  }
  assert.equal(await page.evaluate(()=>copyTrace.writes),missing?1:0);
  const routeTrace=await page.evaluate(()=>JSON.stringify(copyTrace.routes.map(({state,url})=>({state,url:decodeURIComponent(url)}))));
  assert.ok(draft.every(value=>!routeTrace.includes(value.split('\n')[0])));
}

async function exerciseRecovery({browser,url,abortNext,blockWrites,evidence}, scenario) {
  assert.ok(['home','dirty','dirty-deep','dirty-no-forward','stale-no-forward','save','save-no-forward','copy-native','copy-two-drops','copy-missing'].includes(scenario),`Unknown recovery scenario: ${scenario}`);
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(4000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const button=name=>page.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true});
    await page.goto(url);
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    await context.setOffline(true);
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await button('Start workout →').waitFor();
    const initialLength=await page.evaluate(()=>history.length);
    if (scenario==='dirty-deep') {
      for (let i=0;i<3;i++) {
        await button('Exercises').click();
        await button('＋ New exercise').waitFor();
        await button('Settings').click();
        await button('History').click();
        await heading('History').waitFor();
      }
    }
    await button('Exercises').click();
    await button('＋ New exercise').waitFor();
    try {
      if (scenario.startsWith('copy-')) {
        await copyReturn(page,scenario);
      } else if (scenario==='home') {
        await abortNext(page,'get','meta','active');
        await button('Home').click();
        await page.waitForFunction(()=>window.abortedAfterRequest===1);
        const alert=page.getByRole('alert').filter({hasText:'Couldn’t load Home'});
        await alert.waitFor();
        await heading('Home').waitFor();
        assert.equal(await alert.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Tab');
        assert.equal(await button('Retry').evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Enter');
        await button('Start workout →').waitFor();
        assert.equal(await page.evaluate(()=>history.state.spottr),'home');
      } else if (scenario==='stale-no-forward') {
        await button('＋ New exercise').click();
        const name=page.getByLabel('Exercise name'), setup=page.locator('#exercise-setup');
        await name.fill('Original press');
        await button('Save exercise').click();
        await button('Edit exercise').click();
        await name.fill('Unreviewed draft');
        await setup.fill('Seat 5\nSlow grip');
        const key=await page.evaluate(()=>history.state.editorKey);
        await page.evaluate(async()=>{
          const db=await (await import('./save.mjs')).openWorkoutStore();
          const [row]=await db.readExercises();
          const updated=await db.editExercise(row.id,row.revision,{...row,setup:'Concurrent revision'});
          if (updated.status!=='saved') throw new Error('Expected competing revision to commit');
          history.forward=()=>{};
          history.go(-3);
        });
        await button('Keep editing').click();
        assert.deepEqual(await page.evaluate(()=>[history.state.spottr,history.state.editorKey]),['exercise-edit',key]);
        await button('Save changes').click();
        await page.getByRole('alert').filter({hasText:'changed elsewhere'}).waitFor();
        assert.deepEqual(await Promise.all([name.inputValue(),setup.inputValue()]),['Unreviewed draft','Seat 5\nSlow grip']);
        await button('Reload saved version').click();
        await button('Replace draft').click();
        await page.waitForFunction(()=>document.querySelector('#exercise-setup')?.value==='Concurrent revision');
        assert.equal(await name.inputValue(),'Original press');
        await name.fill('Reviewed press');
        await button('Save changes').click();
        await heading('Reviewed press').waitFor();
        await page.locator('#exercise-edit:focus').waitFor();
      } else {
        await button('＋ New exercise').click();
        const name=page.getByLabel('Exercise name');
        await name.fill('Traversal press');
        if (scenario.startsWith('dirty')) {
          const category=page.locator('#exercise-category'), setup=page.locator('#exercise-setup');
          await category.fill('Strength');
          await setup.fill('Seat 8\nNeutral grip');
          await setup.focus();
          const original=await page.evaluate(()=>({key:history.state.editorKey,url:location.href,length:history.length}));
          const distance=scenario==='dirty-deep'?11:2;
          assert.equal(original.length-initialLength,distance);
          await page.evaluate(({distance,drop})=>{
            window.backLandings=[];
            window.discardWrites=0;
            const transaction=IDBDatabase.prototype.transaction;
            IDBDatabase.prototype.transaction=function(...args) {
              const tx=transaction.apply(this,args);
              if (tx.mode==='readwrite' && tx.objectStoreNames.contains('exercises')) window.discardWrites++;
              return tx;
            };
            addEventListener('popstate',event=>window.backLandings.push(event.state?.spottr));
            if (drop) history.forward=()=>{window.droppedForward=(window.droppedForward??0)+1;};
            history.go(-distance);
          },{distance,drop:scenario==='dirty-no-forward'});
          const keep=button('Keep editing');
          await keep.waitFor();
          assert.equal(await page.evaluate(()=>window.backLandings[0]),'home');
          if (scenario==='dirty-no-forward') assert.ok(await page.evaluate(()=>window.droppedForward>0));
          assert.deepEqual(await page.evaluate(()=>[history.state.spottr,history.state.editorKey,location.href]),['exercise-new',original.key,original.url]);
          await heading('New exercise').waitFor();
          assert.equal(await keep.evaluate(el=>el===document.activeElement),true);
          if (evidence) await page.screenshot({path:`${evidence}/${scenario}-confirm.png`});
          await page.keyboard.press('Escape');
          await page.locator('#exercise-setup:focus').waitFor();
          assert.deepEqual(await Promise.all([name.inputValue(),category.inputValue(),setup.inputValue()]),['Traversal press','Strength','Seat 8\nNeutral grip']);
          if (evidence) await page.screenshot({path:`${evidence}/${scenario}-kept.png`});
          await page.evaluate(()=>history.back());
          await keep.waitFor();
          await page.keyboard.press('Tab');
          assert.equal(await button('Discard changes').evaluate(el=>el===document.activeElement),true);
          await page.keyboard.press('Enter');
          await heading('Exercises').waitFor();
          await heading('No exercises yet').waitFor();
          await page.locator('#exercise-new:focus').waitFor();
          assert.equal(await page.evaluate(()=>window.discardWrites),0);
          await page.goForward();
          await name.waitFor();
          assert.deepEqual(await Promise.all([name.inputValue(),category.inputValue(),setup.inputValue()]),['','','']);
        } else {
          await blockWrites(page,'exercises');
          await page.evaluate(()=>{
            const original=IDBDatabase.prototype.transaction;
            window.exerciseWrites={queued:0,committed:0};
            IDBDatabase.prototype.transaction=function(...args) {
              const tx=original.apply(this,args);
              if (tx.mode==='readwrite' && tx.objectStoreNames.contains('exercises')) {
                window.exerciseWrites.queued++;
                tx.addEventListener('complete',()=>{window.exerciseWrites.committed++;});
              }
              return tx;
            };
            addEventListener('popstate',event=>{
              if (event.state?.spottr==='home') window.releaseWrites=true;
            },{once:true});
          });
          await button('Save exercise').click();
          await page.waitForFunction(()=>window.exerciseWrites.queued===1);
          if (scenario==='save-no-forward') {
            // Model a browser that drops the recovery request without a popstate.
            await page.evaluate(()=>{history.forward=()=>{};});
          }
          await page.evaluate(()=>history.go(-2));
          await page.waitForFunction(()=>window.exerciseWrites.committed===1);
          if (scenario==='save-no-forward') {
            await button('Start workout →').waitFor();
            assert.equal(await page.evaluate(()=>history.state.spottr),'home');
            await page.goForward();
            await button('＋ New exercise').waitFor();
            await page.goForward();
            await name.waitFor();
            assert.equal(await name.inputValue(),'');
            await page.goBack();
          } else {
            await heading('Traversal press').waitFor();
            await button('← Back to Exercises').click();
            await page.goForward();
            await heading('Traversal press').waitFor();
            assert.deepEqual(await page.evaluate(()=>window.exerciseWrites),{queued:1,committed:1});
            await page.reload();
            await heading('Traversal press').waitFor();
            await button('← Back to Exercises').click();
          }
          const row=page.getByRole('button',{name:/#01 Traversal press/});
          await row.waitFor();
          assert.equal(await page.locator('.exercise-row').count(),1);
          if (scenario==='save-no-forward') assert.deepEqual(await page.evaluate(()=>window.exerciseWrites),{queued:1,committed:1});
          assert.equal((await page.reload()).fromServiceWorker(),true);
          await row.waitFor();
          assert.equal(await page.locator('.exercise-row').count(),1);
        }
      }
      assert.deepEqual(errors,[]);
      console.log(`Offline exercise recovery (${scenario}) passed`);
    } catch (error) {
      console.error(scenario, await page.evaluate(()=>({route:history.state?.spottr,heading:document.querySelector('h1')?.innerText,aborted:window.abortedAfterRequest,writes:window.exerciseWrites})),errors);
      throw error;
    }
  } finally {await context.close();}
}
module.exports={exerciseRecovery};
