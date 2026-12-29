const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseSettings({browser,url,evidence,abortNext}) {
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const [page,other] = await Promise.all([ctx.newPage(),ctx.newPage()]);
    const $ = s => page.locator(s);
    const setting = page.getByRole('switch',{name:'PR celebrations',exact:true});
    const settings = async () => {
      await page.getByRole('button',{name:'Settings',exact:true}).click({timeout:5000});
      await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
    };
    const checked = async value => page.waitForFunction(value =>
      document.querySelector('[role=switch]')?.getAttribute('aria-checked') === String(value),value);
    const focus = id => page.waitForFunction(id => document.activeElement.id===id,id);
    const shot = name => evidence && page.screenshot({path:join(evidence,`s02c-settings-${name}.png`)});
    await page.goto(url);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await other.goto(url);
    await ctx.setOffline(true);
    await settings(); await checked(true);
    assert.equal(await page.evaluate(() => document.activeElement.textContent),'Settings');
    await setting.press('Space');
    await page.getByRole('status').getByText('Saved on this device').waitFor();
    await checked(false);
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await settings(); await checked(false);
    await page.goBack(); await focus('settings');
    console.log('S02c Settings: offline write, reload and Back focus PASS');
  } finally { await ctx.close(); }
}

module.exports = {exerciseSettings};
