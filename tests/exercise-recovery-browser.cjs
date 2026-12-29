const assert = require('node:assert/strict');

async function exerciseRecovery({browser,url,abortNext,blockWrites,evidence}, scenario) {
  assert.ok(['home','dirty','dirty-deep','dirty-no-forward','save','save-no-forward'].includes(scenario),`Unknown recovery scenario: ${scenario}`);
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
      if (scenario==='home') {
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
          await page.goForward();
          await name.waitFor();
          assert.deepEqual(await Promise.all([name.inputValue(),category.inputValue(),setup.inputValue()]),['','','']);
        } else {
          await blockWrites(page,'exercises');
          await page.evaluate(()=>{
            const original=IDBDatabase.prototype.transaction;
            IDBDatabase.prototype.transaction=function(...args) {
              const tx=original.apply(this,args);
              if (tx.mode==='readwrite' && tx.objectStoreNames.contains('exercises')) {
                IDBDatabase.prototype.transaction=original;
                window.saveQueued=true;
                tx.addEventListener('complete',()=>{window.saveCommitted=true;});
              }
              return tx;
            };
            addEventListener('popstate',event=>{
              if (event.state?.spottr==='home') window.releaseWrites=true;
            },{once:true});
          });
          await button('Save exercise').click();
          await page.waitForFunction(()=>window.saveQueued);
          if (scenario==='save-no-forward') {
            // Model a browser that drops the recovery request without a popstate.
            await page.evaluate(()=>{history.forward=()=>{};});
          }
          await page.evaluate(()=>history.go(-2));
          await page.waitForFunction(()=>window.saveCommitted);
          if (scenario==='save-no-forward') {
            await button('Start workout →').waitFor();
            assert.equal(await page.evaluate(()=>history.state.spottr),'home');
            await button('Exercises').click();
          } else {
            await heading('Traversal press').waitFor();
            await button('← Back to Exercises').click();
            await page.goForward();
            await heading('Traversal press').waitFor();
            await page.reload();
            await heading('Traversal press').waitFor();
            await button('← Back to Exercises').click();
          }
          const row=page.getByRole('button',{name:/#01 Traversal press/});
          await row.waitFor();
          assert.equal(await page.locator('.exercise-row').count(),1);
        }
      }
      assert.deepEqual(errors,[]);
      console.log(`Offline exercise recovery (${scenario}) passed`);
    } catch (error) {
      console.error(scenario, await page.evaluate(()=>({route:history.state?.spottr,heading:document.querySelector('h1')?.innerText,aborted:window.abortedAfterRequest,committed:window.saveCommitted})),errors);
      throw error;
    }
  } finally {await context.close();}
}
module.exports={exerciseRecovery};
