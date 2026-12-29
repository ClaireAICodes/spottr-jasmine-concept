const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseCloseout({browser,url,evidence,abortNext}) {
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const page = await ctx.newPage();
    const $ = selector => page.locator(selector);
    const click = id => $('#'+id).click();
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await click('history');
    await $('text=No finished workouts yet.').waitFor();
    await page.goBack();
    await page.waitForFunction(() => document.activeElement.id === 'history');
    await click('open');
    for (let i=0;i<4;i++) {await click('skip');await click('omit');}
    await $('summary').filter({hasText:'Review sets'}).waitFor();
    await click('queue'); await click('close');
    await abortNext(page,'delete','meta','active');
    await click('finish');
    await page.waitForFunction(() => document.activeElement.textContent === 'Workout not finished. Your set choices are safe.');
    assert.equal(await page.evaluate(() => window.abortedAfterRequest),1);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id),'finish');
    await page.keyboard.press('Enter');
    await page.getByRole('heading',{name:'Workout saved'}).waitFor();
    assert.match(await $('.closeout-score').innerText(),/0 kg/);
    assert.match(await $('.closeout-score').innerText(),/No personal records/);
    assert.equal(await $('.closeout-banner img').count(),0);
    await click('history');
    await $('details[open] .closeout-ledger').waitFor();
    assert.equal(await $('.closeout-ledger tbody tr').count(),10);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await page.goBack();
    await page.getByRole('heading',{name:'Workout saved'}).waitFor();
    await page.reload();
    await click('history');
    await $('summary').waitFor();
    assert.equal(await $('details[open]').count(),0);
    console.log('Offline finish abort/retry, all skipped, History routing and reload PASS');
  } finally {await ctx.close();}
}
module.exports = {exerciseCloseout};