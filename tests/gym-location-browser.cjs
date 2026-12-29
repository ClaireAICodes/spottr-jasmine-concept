const assert = require('node:assert/strict');
const {join} = require('node:path');

const firstPoint = {latitude:1.25,longitude:103.75,accuracy:9};
const anotherPoint = {latitude:-33.875,longitude:151.2,accuracy:12};
const readProfiles = page => page.evaluate(async () => {
  const {openWorkoutStore} = await import('./save.mjs');
  return (await (await openWorkoutStore()).readGyms()).profiles;
});

async function simulatedLocation({browser,url,blockWrites,abortNext,evidence}) {
  const ctx = await browser.newContext({serviceWorkers:'block',viewport:{width:320,height:568},reducedMotion:'reduce'});
  try {
    await ctx.addInitScript(() => {
      window.fixes = [];
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        getCurrentPosition(ok,fail,options) {window.fixes.push({ok,fail,options});},
        watchPosition() {throw new Error('unexpected location watch');}
      }});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const $ = selector => page.locator(selector);
    const locate = $('#gym-locate'), save = $('#gym-save'), name = $('#gym-name'), address = $('#gym-address');
    const failure = $('.gym-location-error'), point = $('.gym-point'), status = $('.gym-station [role=status]');
    const fix = (index,coords = firstPoint) => page.evaluate(([i,p]) => fixes[i].ok({coords:p}),[index,coords]);
    const error = (index,code) => page.evaluate(([i,c]) => fixes[i].fail({code:c}),[index,code]);
    const count = () => page.evaluate(() => fixes.length);
    const focus = selector => $(`${selector}:focus`).waitFor();
    const text = (selector,value) => page.waitForFunction(([s,v]) => document.querySelector(s)?.textContent.includes(v),[selector,value]);
    const errors = [], unexpectedRequests = [];
    page.on('pageerror',error => errors.push(error.message));
    page.on('request',request => {
      if (request.resourceType() === 'other' && request.url() === new URL('spot.svg',url).href) return;
      if (!request.url().startsWith(url) || !['document','script','stylesheet','image'].includes(request.resourceType())) {
        unexpectedRequests.push({type:request.resourceType(),sameOrigin:new URL(request.url()).origin === new URL(url).origin});
      }
    });
    await page.goto(url);
    await $('#my-gyms').click();
    await $('#gym-add').click();
    await name.fill('North Hall');
    await address.fill('18 Lane');
    assert.equal(await count(),0);
    await address.press('Tab'); await focus('#gym-locate');
    await locate.press('Enter');
    assert.match(await locate.innerText(),/Cancel capture/);
    assert.deepEqual(await page.evaluate(() => fixes[0].options),{maximumAge:0,timeout:12000});
    await locate.press('Enter');
    assert.match(await status.innerText(),/Capture cancelled/);
    await fix(0);
    assert.equal(await point.isVisible(),false);
    await locate.press('Enter');
    await error(0,1); // The previous request cannot end the newer one.
    assert.equal(await locate.innerText(),'Cancel capture');
    await fix(1);
    await page.getByText('1.25000, 103.75000 · ±9 m',{exact:true}).waitFor();
    assert.equal(await address.inputValue(),'18 Lane');
    assert.deepEqual(await readProfiles(page),[]);
    await abortNext(page,'add','gyms');
    await save.click();
    await focus('.gym-save-error');
    assert.deepEqual(await readProfiles(page),[]);
    assert.match(await point.innerText(),/Coordinates to save/);
    await page.keyboard.press('Tab'); await focus('#gym-save'); await page.keyboard.press('Enter');
    await focus('.gym-pick');
    const [row] = await readProfiles(page);
    assert.deepEqual(row.point,firstPoint);
    assert.equal(row.address,'18 Lane');
    const edit = `#gym-edit-${row.id}`;
    const choose = `#gym-pick-${row.id}`;
    assert.doesNotMatch(await $(choose).innerText(),/103\.75000/);
    await $(edit).click();
    await point.getByText('Saved coordinates',{exact:true}).waitFor();
    assert.equal(await count(),2);

    await locate.click(); await error(2,1);
    await focus('.gym-location-error');
    assert.match(await failure.innerText(),/site settings.*Previous coordinates kept/);
    const box = await failure.boundingBox();
    assert.ok(box.y >= 0 && box.y+box.height <= 568,JSON.stringify(box));
    assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth > innerWidth,
      ...[...document.querySelectorAll('.gym-station button:not([hidden])')].filter(b => b.offsetHeight < 46 || b.offsetWidth < 46).map(b => b.id)]),[false]);
    await page.keyboard.press('Tab'); await focus('#gym-locate'); await page.keyboard.press('Enter');
    await address.focus(); await error(3,2);
    await text('.gym-location-error','Check device location services');
    await focus('#gym-address');
    await locate.click(); await fix(4,{...anotherPoint,latitude:91});
    assert.match(await failure.innerText(),/Previous coordinates kept/);
    await page.clock.install();
    await locate.click(); await page.clock.fastForward(12001);
    await text('.gym-location-error','No fix in time');
    await fix(5,anotherPoint);
    assert.match(await point.innerText(),/103\.75000/);

    await locate.click();
    await name.fill('Keep original fix');
    await blockWrites(page,'gyms');
    try {
      await name.press('Enter');
      await text('#gym-save','Saving…');
      assert.equal(await locate.getAttribute('aria-disabled'),'true');
      await fix(6,anotherPoint);
      assert.match(await point.innerText(),/103\.75000/);
    } finally {await page.evaluate(() => {window.releaseWrites = true;});}
    await focus(choose);
    assert.deepEqual((await readProfiles(page))[0].point,firstPoint);

    await $(edit).click(); await locate.click();
    await address.fill('19 Lane');
    await page.goBack(); await focus('#gym-keep');
    await fix(7,anotherPoint);
    await page.keyboard.press('Escape'); await focus('#gym-address');
    assert.match(await point.innerText(),/103\.75000/);
    assert.equal(await address.inputValue(),'19 Lane');
    await locate.click(); await fix(8,anotherPoint);
    assert.match(await point.innerText(),/151\.20000/);
    assert.deepEqual((await readProfiles(page))[0].point,firstPoint);
    await save.click(); await focus(choose);
    assert.deepEqual((await readProfiles(page))[0].point,anotherPoint);
    await $(edit).click(); await point.getByText('Saved coordinates',{exact:true}).waitFor();
    await $('#gym-remove').click(); await focus('#gym-locate');
    await $('#gym-cancel').click(); await focus('#gym-keep');
    await $('#gym-drop').click(); await focus(edit);
    assert.deepEqual((await readProfiles(page))[0].point,anotherPoint);
    await $(edit).click(); await $('#gym-remove').click();
    await save.click(); await focus(choose);
    assert.equal((await readProfiles(page))[0].point,null);

    // Device API missing; reconnecting does not prompt. Manual Save still works offline.
    await $('#gym-add').click();
    await page.evaluate(() => {window.geo = navigator.geolocation; Object.defineProperty(navigator,'geolocation',{configurable:true,value:undefined});});
    await ctx.setOffline(true);
    await $('#gym-location-offline').waitFor();
    await locate.click();
    await text('.gym-location-error','Location isn’t supported here. Enter the address manually.');
    assert.equal(await count(),9);
    const saveBox = await save.boundingBox();
    assert.ok(saveBox.y >= 0 && saveBox.y+saveBox.height <= 568,JSON.stringify(saveBox));
    if (evidence) await page.screenshot({path:join(evidence,'gym-location-offline-unsupported-short-phone.png')});
    // Retry rechecks availability and remains explicit while offline.
    await page.evaluate(() => Object.defineProperty(navigator,'geolocation',{configurable:true,value:window.geo}));
    await ctx.setOffline(false);
    await $('#gym-location-offline').waitFor({state:'hidden'});
    assert.equal(await count(),9);
    await ctx.setOffline(true);
    await $('#gym-location-offline').waitFor();
    await locate.click(); await error(9,3); await text('.gym-location-error','No fix in time');
    await name.fill('Offline manual'); await address.fill('20 Lane'); await address.press('Enter');
    await focus('.gym-pick');
    await ctx.setOffline(false);
    assert.equal(await count(),10);
    const manual = (await readProfiles(page)).find(p => p.name === 'Offline manual');
    assert.equal(manual.point,null); assert.equal(manual.address,'20 Lane');

    // A request from a departed editor cannot stage a fix in a freshly opened editor.
    await $('#gym-add').click(); await locate.click();
    await $('#home').click(); await focus('#gym-add');
    await $('#gym-add').click();
    await fix(10);
    assert.equal(await point.isVisible(),false);
    assert.equal(await locate.innerText(),'Use current location');
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpectedRequests,[]);
    console.log('simulated gym capture, races, errors, retries, offline manual Save, and 320×568 keyboard recovery PASS');
  } finally {await ctx.close();}
}

async function nativeChromeLocation({browser,url}) {
  const ctx = await browser.newContext({serviceWorkers:'block',geolocation:anotherPoint,viewport:{width:1280,height:800}});
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url);
    assert.equal(await page.evaluate(() => isSecureContext),true);
    const permission = () => page.evaluate(async () => (await navigator.permissions.query({name:'geolocation'})).state);
    assert.equal(await permission(),'prompt');
    await page.locator('#my-gyms').click();
    await page.locator('#gym-add').click();
    assert.equal(await permission(),'prompt');
    assert.equal(await page.locator('.gym-editor form').evaluate(form => getComputedStyle(form).gridTemplateColumns.split(' ').length),2);
    await ctx.grantPermissions(['geolocation'],{origin:new URL(url).origin});
    assert.equal(await permission(),'granted');
    await page.locator('#gym-locate').click();
    await page.getByText('-33.87500, 151.20000 · ±12 m',{exact:true}).waitFor();
    assert.deepEqual(await readProfiles(page),[]);
    await page.locator('#gym-name').fill('Chrome override');
    await page.locator('#gym-save').click();
    await page.locator('.gym-pick:focus').waitFor();
    assert.deepEqual((await readProfiles(page))[0].point,anotherPoint);
    console.log('native Chrome geolocation permission grant and DevTools coordinate override, on secure loopback PASS');
  } finally {await ctx.close();}
}

async function insecureChromeLocation({browser,url}) {
  const ctx = await browser.newContext({serviceWorkers:'block'});
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const insecure = new URL(new URL(url).pathname,'http://spottr.test');
    // Serve the same app bytes under a non-trustworthy HTTP origin, without DNS.
    await page.route('http://spottr.test/**',async route => {
      const path = new URL(route.request().url()).pathname;
      const response = await route.fetch({url:new URL(path,url).href});
      await route.fulfill({response});
    });
    await page.addInitScript(() => {
      window.insecureCaptureCalls = 0;
      Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition() {window.insecureCaptureCalls++;}}});
    });
    await page.goto(insecure.href);
    assert.equal(await page.evaluate(() => isSecureContext),false);
    await page.locator('#my-gyms').click();
    await page.locator('#gym-add').click();
    await page.locator('#gym-locate').click();
    await page.getByText('Location isn’t supported here. Enter the address manually.').waitFor();
    assert.equal(await page.evaluate(() => window.insecureCaptureCalls),0);
    await page.locator('#gym-name').fill('Insecure manual');
    await page.locator('#gym-address').fill('22 Lane');
    await page.locator('#gym-address').press('Enter');
    await page.locator('.gym-pick:focus').waitFor();
    assert.equal((await readProfiles(page))[0].point,null);
    console.log('non-secure Chrome origin rejects device capture and supports manual Save PASS');
  } finally {await ctx.close();}
}

async function exerciseGymLocation(options) {
  await simulatedLocation(options);
  await nativeChromeLocation(options);
  await insecureChromeLocation(options);
}
module.exports = {exerciseGymLocation};
