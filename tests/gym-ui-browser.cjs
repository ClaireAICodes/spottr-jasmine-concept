const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseGymUI({browser,url,abortNext,evidence}) {
  const ctx = await browser.newContext({serviceWorkers:'block',viewport:{width:320,height:568},reducedMotion:'reduce'});
  const errors = [];
  try {
    const page = await ctx.newPage();
    page.on('pageerror',error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    const $ = selector => page.locator(selector);
    const click = selector => $(selector).click();
    const wait = selector => $(selector).waitFor();
    const focused = selector => wait(`${selector}:focus`);
    const text = (selector,value) => page.waitForFunction(([s,v]) => document.querySelector(s)?.textContent.includes(v),[selector,value]);
    const name = $('#gym-name'), address = $('#gym-address');
    const visibleAlert = async (selector,message) => {
      await text(selector,message);
      await focused(selector);
      const box = await $(selector).boundingBox();
      assert.ok(box.y >= 0 && box.y+box.height <= 568,JSON.stringify(box));
    };
    const fit = () => page.evaluate(() => [document.documentElement.scrollWidth > innerWidth,
      ...[...document.querySelectorAll('.gym-screen button,.gym-screen input')].filter(e => e.offsetWidth && (e.offsetWidth < 46 || e.offsetHeight < 46)).map(e => e.id)]);
    const add = async (label,location) => {
      await click('#gym-add');
      await name.fill(label);
      await address.fill(location);
      await address.press('Enter');
      await focused('.gym-pick');
    };
    await page.goto(url);
    await text('#my-gyms','No active gym');
    assert.equal(await $('#open').evaluate(b => !!(b.compareDocumentPosition(document.querySelector('#my-gyms')) & Node.DOCUMENT_POSITION_FOLLOWING)),true);
    await click('#my-gyms');
    await text('.gym-list-body','No gyms saved yet');
    await abortNext(page,'getAll','gyms');
    await page.goBack();
    await focused('#my-gyms');
    // Force just the list read, not the independent Home tag read.
    await text('#my-gyms','Active gym unavailable');
    await abortNext(page,'getAll','gyms');
    await click('#my-gyms');
    await visibleAlert('.gym-screen .problem','Can’t load gyms');
    assert.doesNotMatch(await $('.gym-list-body').innerText(),/No gyms saved/);
    await page.keyboard.press('Tab'); await focused('#gym-retry'); await page.keyboard.press('Enter');
    await focused('#gym-add');
    await click('#gym-add');
    await name.fill('   ');
    await click('#gym-save');
    await focused('#gym-name');
    await text('#gym-name-error','Enter a gym name');
    await name.fill('  North <Hall>  ');
    await address.fill('  18 Lane  ');
    await abortNext(page,'add','gyms');
    await click('#gym-save');
    await visibleAlert('.gym-save-error','Your draft is still here');
    assert.equal(await page.evaluate(() => window.abortedAfterRequest),3);
    assert.equal(await name.inputValue(),'  North <Hall>  ');
    assert.deepEqual(await fit(),[false]);
    if (evidence) await page.screenshot({path:join(evidence,'gym-manual-short-phone-recovery.png')});
    await page.keyboard.press('Tab'); await focused('#gym-save'); await page.keyboard.press('Enter');
    await focused('.gym-pick');
    assert.equal(await $('.gym-pick').getAttribute('aria-pressed'),'false');
    await add('North <Hall>','18 Lane');
    const picks = await $('.gym-pick').all();
    assert.equal(picks.length,2);
    assert.notEqual(await picks[0].innerText(),await picks[1].innerText());
    assert.match(await picks[0].innerText(),/North <Hall> · ID .*18 Lane/s);
    const first = await picks[0].getAttribute('id');
    const second = await picks[1].getAttribute('id');
    await click(`#${first}`);
    await wait(`#${first}[aria-pressed=true]`);
    assert.equal(await $(`#${first}`).evaluate(b => getComputedStyle(b.closest('li')).animationName),'none');
    await page.goBack(); await focused('#my-gyms'); await text('#my-gyms','North <Hall>');
    await page.reload(); await text('#my-gyms','North <Hall>');
    assert.match(await $('#my-gyms').innerText(),/Workout: Foundry/);
    assert.doesNotMatch(await $('#my-gyms').innerText(),/18 Lane/);
    await click('#my-gyms');
    const firstId = first.slice('gym-pick-'.length);
    const edit = '#gym-edit-'+firstId;
    // Set up a previously stored point without adding a UI location path.
    await page.evaluate(async id => {
      const {openWorkoutStore} = await import('./save.mjs');
      const store = await openWorkoutStore();
      const current = await store.readGym(id);
      await store.editGym(id,current.revision,{...current,point:{latitude:1.25,longitude:103.75,accuracy:9}});
    },firstId);
    await click(edit);
    await name.fill('Typed draft');
    await page.goBack(); await wait('#gym-discard[open]'); await focused('#gym-keep');
    await page.keyboard.press('Escape'); await focused('#gym-name');
    assert.equal(await name.inputValue(),'Typed draft');
    await click('#gym-cancel'); await click('#gym-drop'); await focused(edit);
    await click(edit); await name.fill('Local draft');
    const other = await ctx.newPage();
    other.on('pageerror',error => errors.push(error.message));
    other.setDefaultTimeout(5000);
    await other.goto(url);
    await other.locator('#my-gyms').click(); await other.locator(edit).click();
    await other.locator('#gym-name').fill('Other tab'); await other.locator('#gym-save').click();
    await other.locator(`#${first}:focus`).waitFor();
    await click('#gym-save');
    await visibleAlert('.gym-save-error','changed in another view');
    assert.equal(await name.inputValue(),'Local draft');
    await page.keyboard.press('Tab'); await focused('#gym-reload'); await page.keyboard.press('Enter');
    await focused('#gym-name'); assert.equal(await name.inputValue(),'Other tab');
    await name.fill('Final name'); await name.press('Enter'); await focused(`#${first}`);
    await wait(`#${first}[aria-pressed=true]`);
    assert.deepEqual(await page.evaluate(async id => {
      const {openWorkoutStore} = await import('./save.mjs');
      return (await (await openWorkoutStore()).readGym(id)).point;
    },firstId),{latitude:1.25,longitude:103.75,accuracy:9});
    await other.locator(`#${second}`).click(); await other.locator(`#${second}[aria-pressed=true]`).waitFor();
    await click('#gym-clear');
    await visibleAlert('.gym-screen .problem','changed in another view');
    await page.keyboard.press('Tab'); await focused('#gym-retry'); await page.keyboard.press('Enter');
    await wait(`#${second}[aria-pressed=true]`);
    await abortNext(page,'put','gymSelection');
    await click('#gym-clear'); await visibleAlert('.gym-screen .problem','wasn’t saved');
    await wait(`#${second}[aria-pressed=true]`);
    await page.keyboard.press('Tab'); await focused('#gym-clear'); await page.keyboard.press('Enter');
    await focused(`#${second}`); await wait(`#${second}[aria-pressed=false]`);
    await page.goBack(); await focused('#my-gyms'); await text('#my-gyms','No active gym');
    await click('#open'); await wait('#start'); assert.equal(await $('#my-gyms').count(),0);
    await click('#home'); await text('#open','Resume workout');
    await page.setViewportSize({width:1280,height:800});
    await click('#my-gyms'); await wait(`#${first}`);
    await page.reload();
    try {await wait(`#${first}`);} catch (error) {
      console.log(await page.evaluate(() => [history.state,document.querySelector('h1')?.textContent,document.querySelector('main')?.innerText]),errors);
      throw error;
    }
    await click(`#${first}`); await wait(`#${first}[aria-pressed=true]`);
    assert.deepEqual(await fit(),[false]);
    await page.goBack(); await focused('#my-gyms'); await text('#open','Resume workout');
    await text('#my-gyms','Final name');
    assert.deepEqual(errors,[]);
    console.log('manual gyms, real IDB read/write abort recovery and cross-tab stale conflicts at 320×568 PASS');
  } finally {await ctx.close();}
}
module.exports = {exerciseGymUI};
