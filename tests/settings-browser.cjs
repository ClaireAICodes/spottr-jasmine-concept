const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseSettings({browser,url,evidence,abortNext,blockWrites}) {
  const ctx = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    const [page,other] = await Promise.all([ctx.newPage(),ctx.newPage()]);
    const errors = [];
    for (const tab of [page,other]) tab.on('pageerror',error=>errors.push(error.message));
    const $ = s => page.locator(s);
    const click = id => $('#'+id).click();
    const heading = (name,tab=page) => tab.getByRole('heading',{name,exact:true,level:1});
    const toggle = (tab=page) => tab.getByRole('switch',{name:'PR celebrations',exact:true});
    const settings = async (tab=page) => {
      await tab.getByRole('button',{name:'Settings',exact:true}).click({timeout:5000});
      await heading('Settings',tab).waitFor();
    };
    const checked = (value,tab=page) => tab.waitForFunction(value =>
      document.querySelector('[role=switch]')?.getAttribute('aria-checked') === String(value),value);
    const saved = (tab=page) => tab.getByRole('status').getByText('Saved on this device',{exact:true}).waitFor();
    const focus = id => page.waitForFunction(id => document.activeElement.id===id,id);
    const shot = name => evidence && page.screenshot({path:join(evidence,`s02c-settings-${name}.png`)});
    const recovery = async (copy,next) => {
      await page.getByRole('alert').getByText(copy).waitFor();
      await focus('notice');
      const rect = await $('#notice').boundingBox();
      assert.ok(rect.y>=0 && rect.y+rect.height<=568);
      assert.notEqual(await $('#notice').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
      await page.keyboard.press('Tab'); await focus(next);
    };
    await page.goto(url);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await other.goto(url);
    await ctx.setOffline(true);
    await settings(); await checked(true);
    assert.equal(await page.evaluate(() => document.activeElement.textContent),'Settings');
    assert.ok((await toggle().boundingBox()).height>=46);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await toggle().press('Space'); await saved(); await checked(false);
    await focus('pr-celebrations');
    await shot('saved-offline');
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await settings(); await checked(false);
    await page.goBack(); await focus('settings');

    // Both tabs read Off. Only the first press can write; the stale tab must
    // expose the newly committed On value without acknowledging another save.
    await settings(); await settings(other); await checked(false,other);
    await toggle(other).click(); await saved(other); await checked(true,other);
    await toggle().press('Enter');
    await recovery('Preference changed in another view. Now on. Try the switch again.','pr-celebrations');
    await checked(true);
    assert.equal(await $('#preference-status').innerText(),'On this device');
    await shot('stale');

    // A pending write keeps the old value and focus. A real abort after the
    // put request proves success is not reported before transaction completion.
    await abortNext(page,'put','meta');
    await blockWrites(other,'meta');
    try {
      await page.keyboard.press('Space');
      await page.getByRole('status').getByText('Saving…',{exact:true}).waitFor();
      await checked(true); await focus('pr-celebrations');
      assert.equal(await toggle().getAttribute('aria-disabled'),'true');
      await page.keyboard.press('Enter');
    } finally { await other.evaluate(()=>{window.releaseWrites=true;}); }
    await recovery('Not saved. Still on. Try the switch again.','pr-celebrations');
    assert.equal(await page.evaluate(()=>window.abortedAfterRequest),1);
    await checked(true);
    await shot('failed-write');
    await page.keyboard.press('Space'); await saved(); await checked(false);
    await click('home'); await focus('settings');

    // A read failure presents no guessed switch state; retry restores focus.
    await abortNext(page,'get','meta','prCelebrations');
    await settings();
    await recovery('Could not read PR celebrations on this device. Try again.','retry-preference');
    assert.equal(await toggle().count(),0);
    await page.keyboard.press('Enter'); await checked(false); await focus('pr-celebrations');
    await click('home'); await focus('settings');
    console.log('S02c Settings: offline reload, two-tab stale CAS, pending guard, post-put abort and keyboard recovery PASS');

    // Select the commit-time mode in the other tab only after entering Confirm.
    // Page last displayed Off; the first set must still celebrate with On.
    const confirm = async (kg,reps) => {
      await click('start'); await click('end');
      await $('#kg').fill(kg); await $('#reps').fill(reps);
    };
    const facts = async (selector,expected) => {
      const rows = $(selector).locator('.row');
      await rows.first().waitFor();
      assert.deepEqual((await rows.allInnerTexts()).map(s=>s.replace(/\s+/g,' ').trim()),expected);
    };
    const first = ['Weight PR · 85 kg Previous best 80 kg','Set volume PR · 680 kg 85 × 8 · Previous best 640 kg'];
    await click('open'); await confirm('85','8');
    // Refresh the other tab's stale UI before deliberately changing it.
    assert.equal((await other.reload()).fromServiceWorker(),true);
    await settings(other); await checked(false,other);
    await toggle(other).click(); await saved(other);
    await click('commit'); await heading('Rest').waitFor();
    await facts('.card.gold',first);
    assert.equal(await $('.award').innerText(),'Double PR!');
    assert.equal(await $('.award svg').count(),1);
    assert.deepEqual(await $('.award').evaluate(el=>{
      const s=getComputedStyle(el);return [s.animationName,s.transform];
    }),['none','none']);
    assert.match(await $('#status').innerText(),/Double PR!/);
    await shot('normal-reduced');
    assert.equal(await $('#save-template').isVisible(),true);
    await page.waitForFunction(()=>document.querySelector('[role=timer]').textContent!=='00:00');
    const elapsed = await page.getByRole('timer').innerText();
    await page.goBack(); await settings(); await checked(true);
    await page.goBack(); await focus('settings');
    await click('open'); await heading('Rest').waitFor();
    assert.ok(await page.getByRole('timer').innerText()>=elapsed);
    await facts('.quiet-pr',first);
    assert.equal(await $('.award').count(),0);
    assert.equal(await $('#status').innerText(),'');
    assert.equal(await $('#save-template').isVisible(),true);

    // Last read On. Changing the other tab to Off cannot affect tracking or
    // the offer, but the new record must print only factual quiet labels.
    await click('stop'); await confirm('90','8');
    await toggle(other).click(); await saved(other); await checked(false,other);
    await click('commit'); await heading('Rest').waitFor();
    await facts('.quiet-pr',['Weight PR · 90 kg Previous best 85 kg','Set volume PR · 720 kg 90 × 8 · Previous best 680 kg']);
    assert.equal(await $('.award,.quiet-pr svg').count(),0);
    assert.equal(await $('.quiet-pr').evaluate(el=>el.getAnimations({subtree:true}).length),0);
    assert.equal(await $('#status').innerText(),'Set saved. 90 kg × 8 reps. Rest started.');
    assert.equal(await $('#save-template').isVisible(),true);
    await shot('quiet');
    await click('stop');
    for (let i=0;i<4;i++) {await click('skip');await click('omit');}
    await click('finish'); await heading('Workout saved').waitFor();
    await click('history'); await heading('History').waitFor();
    const history = $('.closeout-entry[open]');
    assert.deepEqual(await history.locator('.logged-actual').allInnerTexts(),['85 kg × 8 reps','90 kg × 8 reps']);
    const archived = await history.innerText();
    for (const n of [1,2]) assert.match(archived,new RegExp(`Set ${n} · Weight PR · Set volume PR`));
    assert.doesNotMatch(archived,/Double PR!/);
    assert.deepEqual(errors,[]);
    console.log('S02c live PRs: commit-time cross-tab modes, static reduced-motion trophy, quiet facts, Back/resume and immutable history PASS');
  } finally { await ctx.close(); }
}

module.exports = {exerciseSettings};
