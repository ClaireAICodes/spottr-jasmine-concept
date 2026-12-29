const assert = require('node:assert/strict');

async function exerciseEditor({browser,url,abortNext}) {
  const context = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const button = name => page.getByRole('button',{name,exact:true});
    const heading = name => page.getByRole('heading',{name,exact:true});
    const name = page.getByLabel('Exercise name');
    const setup = page.getByLabel('Notes & setup');
    async function recovery(text,action) {
      const alert=page.getByRole('alert').filter({hasText:text});
      await alert.waitFor();
      assert.equal(await alert.evaluate(el=>el===document.activeElement),true);
      for (const control of [alert,button(action)]) assert.equal(await control.evaluate(el=>{
        const {top,bottom}=el.getBoundingClientRect();
        return top>=0 && bottom<=innerHeight;
      }),true);
      await page.keyboard.press('Tab');
      assert.equal(await button(action).evaluate(el=>el===document.activeElement),true);
    }
    await page.goto(url);
    await button('Exercises').click();
    await button('＋ New exercise').click();
    await button('Save exercise').click();
    assert.equal(await name.getAttribute('aria-invalid'),'true');
    await name.fill(' Press ');
    await page.getByLabel('Category').fill('Chest');
    await setup.fill('Seat 4');
    await setup.press('Enter');
    assert.equal(await setup.inputValue(),'Seat 4\n');
    await setup.fill('Seat 4\nGrip');
    await page.goBack();
    await button('Keep editing').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await setup.inputValue(),'Seat 4\nGrip');
    await abortNext(page,'add','exercises');
    await name.press('Enter');
    await recovery('Couldn’t save','Retry save');
    assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
    await page.keyboard.press('Enter');
    await heading('Press').waitFor();
    await page.reload();
    await heading('Press').waitFor();
    assert.equal(await page.getByText('#01',{exact:true}).count(),1);
    await button('← Back to Exercises').click();
    const query=page.getByRole('searchbox');
    await query.fill('Press');
    await button('＋ New exercise').click();
    await name.fill('ＰＲＥＳＳ');
    await page.getByText('Same name, separate entries. Check the number.').waitFor();
    await name.press('Escape');
    await button('Discard changes').click();
    assert.equal(await query.inputValue(),'Press');
    assert.equal(await button('＋ New exercise').evaluate(el=>el===document.activeElement),true);
    await page.getByRole('button',{name:/#01 Press/}).click();
    const edit = button('Edit exercise');
    await edit.click();
    await name.fill('Draft');
    await page.evaluate(async()=>{
      const db=await (await import('./save.mjs')).openWorkoutStore();
      const [row]=await db.readExercises();
      assertSaved(await db.editExercise(row.id,row.revision,{...row,setup:'Other writer'}));
      function assertSaved(result) {if (result.status!=='saved') throw new Error('Competing edit did not commit');}
    });
    await button('Save changes').click();
    await recovery('changed elsewhere','Reload saved version');
    await page.keyboard.press('Enter');
    await button('Keep editing').click();
    assert.equal(await name.inputValue(),'Draft');
    await button('Reload saved version').click();
    await button('Replace draft').click();
    await page.waitForFunction(()=>document.querySelector('#exercise-setup')?.value==='Other writer');
    await name.fill('Fly');
    await button('Save changes').click();
    await heading('Fly').waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='exercise-edit');
    await page.reload();
    await heading('Fly').waitFor();
    await button('← Back to Exercises').click();
    await heading('No matches').waitFor();
    assert.equal(await query.inputValue(),'Press');
    assert.equal(await query.evaluate(el=>el===document.activeElement),true);
    console.log('Exercise editor: short phone create/abort/retry, dirty Back/Escape, stale review, rename/reload and filtered return passed');
  } finally {await context.close();}
}
module.exports={exerciseEditor};