const assert = require('node:assert/strict');

async function exerciseRecovery({browser,url,abortNext,blockWrites}, scenario) {
  assert.ok(['home','dirty','save','save-no-forward'].includes(scenario),`Unknown recovery scenario: ${scenario}`);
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
    await page.reload();
    await button('Start workout →').waitFor();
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
        if (scenario==='dirty') {
          for (const decision of ['Keep editing','Discard changes']) {
            await page.evaluate(()=>history.go(-2));
            await button(decision).waitFor();
            assert.equal(await name.inputValue(),'Traversal press');
            assert.equal(await page.evaluate(()=>history.state.spottr),'exercise-new');
            await button(decision).click();
          }
          await heading('Exercises').waitFor();
          await heading('No exercises yet').waitFor();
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
