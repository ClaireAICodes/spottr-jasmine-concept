const assert = require('node:assert/strict');

async function exerciseGymLocation({browser,url}) {
  const ctx = await browser.newContext({serviceWorkers:'block',viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    await ctx.addInitScript(() => {
      window.fixes = [];
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        getCurrentPosition(ok,fail,options) {window.fixes.push({ok,fail,options});}
      }});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const $ = selector => page.locator(selector);
    await page.goto(url);
    await $('#my-gyms').click();
    await $('#gym-add').click();
    await $('#gym-name').fill('North Hall');
    await $('#gym-address').fill('18 Lane');
    assert.equal(await page.evaluate(() => fixes.length),0);
    await $('#gym-locate').press('Enter');
    assert.match(await $('#gym-locate').innerText(),/Cancel capture/);
    assert.deepEqual(await page.evaluate(() => fixes[0].options),{maximumAge:0,timeout:12000});
    await page.evaluate(() => fixes[0].ok({coords:{latitude:1.25,longitude:103.75,accuracy:9}}));
    await page.getByText('1.25000, 103.75000 · ±9 m',{exact:true}).waitFor();
    assert.equal(await $('#gym-address').inputValue(),'18 Lane');
    const profiles = () => page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      return (await (await openWorkoutStore()).readGyms()).profiles;
    });
    assert.deepEqual(await profiles(),[]);
    await $('#gym-save').click();
    await $('.gym-pick:focus').waitFor();
    const [row] = await profiles();
    assert.deepEqual(row.point,{latitude:1.25,longitude:103.75,accuracy:9});
    assert.equal(row.address,'18 Lane');
    console.log('gym device location stages a fix and persists only on Save PASS');
  } finally {await ctx.close();}
}
module.exports = {exerciseGymLocation};
