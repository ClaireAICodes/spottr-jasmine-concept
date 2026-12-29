const assert = require('node:assert/strict');

async function exerciseCopy({browser,url,abortNext}) {
  const ctx=await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  try {
    const page=await ctx.newPage();
    page.setDefaultTimeout(5000);
    const button=name=>page.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const name=page.getByLabel('Exercise name');
    const setup=page.getByLabel('Notes & setup');
    const query=page.getByRole('searchbox');
    const duplicate=button('Duplicate');
    const focused=id=>page.waitForFunction(id=>document.activeElement?.id===id,id);
    const original=page.getByRole('button',{name:/#01 Press/});
    const store=(method,...args)=>page.evaluate(async ([method,...args])=>{
      const db=await (await import('./save.mjs')).openWorkoutStore();
      return db[method](...args);
    },[method,...args]);
    const count=async expected=>assert.equal((await store('readExercises')).length,expected);

    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await button('Exercises').click();
    await button('＋ New exercise').click();
    await name.fill('Press');
    await page.getByLabel('Category').fill('Chest');
    await setup.fill('Seat 4\nGrip');
    await button('Save exercise').click();
    await heading('Press').waitFor();
    const [source]=await store('readExercises');
    await ctx.setOffline(true);
    await assert.rejects(page.evaluate(()=>fetch('uncached-copy-proof.txt')));
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await button('← Back to Exercises').click();
    await query.fill('Chest');
    await original.press('Enter');
    await duplicate.press('Enter');
    await heading('Duplicate exercise').waitFor();
    assert.equal(await name.inputValue(),'Press (copy)');
    assert.equal(await page.getByLabel('Category').inputValue(),'Chest');
    assert.equal(await setup.inputValue(),'Seat 4\nGrip');
    await page.getByText('#01',{exact:true}).waitFor();
    await page.getByText('New',{exact:true}).waitFor();
    await name.press('Enter');
    await count(1);
    await page.goBack();
    await focused('exercise-copy');
    await page.goForward();
    await name.fill('Discard me');
    await button('Cancel').click();
    await button('Discard changes').click();
    await focused('exercise-copy');
    await count(1);

    await duplicate.press('Enter');
    await name.fill('Stale draft');
    const changed=await store('editExercise',source.id,source.revision,{...source,setup:'Other writer\nGrip'});
    assert.equal(changed.status,'saved');
    await button('Save copy').press('Enter');
    const stale=page.getByRole('alert').filter({hasText:'changed elsewhere'});
    await stale.waitFor();
    assert.equal(await name.inputValue(),'Stale draft');
    await count(1);
    assert.equal(await stale.evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Tab');
    await focused('exercise-save');
    await page.keyboard.press('Enter');
    await button('Keep editing').press('Enter');
    assert.equal(await name.inputValue(),'Stale draft');
    await button('Reload saved version').press('Enter');
    await button('Replace draft').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#exercise-setup')?.value==='Other writer\nGrip');
    await name.fill('Press');
    await page.getByText('Same name, separate entries. Check the number.').waitFor();

    await page.evaluate(()=>{
      const add=IDBObjectStore.prototype.add;
      window.copyAttempts=[];
      IDBObjectStore.prototype.add=function(...args) {
        if (this.name==='exercises') window.copyAttempts.push(structuredClone(args[0]));
        return add.apply(this,args);
      };
    });
    await abortNext(page,'add','exercises');
    await button('Save copy').press('Enter');
    const retry=button('Retry save');
    const alert=page.getByRole('alert').filter({hasText:'Couldn’t save'});
    await alert.waitFor();
    assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
    await count(1);
    assert.equal(await alert.evaluate(el=>el===document.activeElement),true);
    for (const control of [alert,retry]) assert.equal(await control.evaluate(el=>{
      const {top,bottom}=el.getBoundingClientRect();return top>=0 && bottom<=innerHeight;
    }),true);
    await page.keyboard.press('Tab');
    await focused('exercise-save');
    await page.keyboard.press('Enter');
    await page.getByText('Copy saved as #02. Original unchanged.').waitFor();
    const attempts=await page.evaluate(()=>window.copyAttempts);
    assert.equal(attempts.length,2);
    assert.deepEqual(attempts[0],attempts[1]);
    assert.deepEqual(await store('readExercise',source.id),changed.exercise);

    await button('← Back to Original').press('Enter');
    await focused('exercise-copy');
    await button('← Back to Exercises').press('Enter');
    await original.waitFor();
    assert.equal(await original.evaluate(el=>el===document.activeElement),true);
    assert.equal(await query.inputValue(),'Chest');
    await page.goForward();
    await focused('exercise-copy');
    await page.goForward();
    await page.getByText('#02',{exact:true}).waitFor();
    await count(2);
    await button('Edit exercise').click();
    await name.fill('Independent Press');
    await setup.fill('Independent setup');
    await button('Save changes').click();
    await heading('Independent Press').waitFor();
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await heading('Independent Press').waitFor();
    await page.getByText('Independent setup',{exact:true}).waitFor();
    await page.goForward();
    await heading('Independent Press').waitFor();
    await button('← Back to Original').press('Enter');
    await focused('exercise-copy');
    assert.deepEqual(await store('readExercise',source.id),changed.exercise);
    await count(2);
    console.log('Exercise copy: offline short-phone keyboard, no-write entry/Back/Forward/discard, stale recovery, post-request abort and identical retry, independent edit and filtered focus passed');
  } finally {await ctx.close();}
}
module.exports={exerciseCopy};