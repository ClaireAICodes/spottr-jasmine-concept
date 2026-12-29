const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseViewer({browser,url,blockWrites,evidence,denyOrigin}) {
  const context = await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const button = name => page.getByRole('button',{name,exact:true});
    const dialog = page.getByRole('dialog',{name:'Setup frame'});
    const strip = page.getByRole('region',{name:/Setup frames/});
    const photo = strip.getByRole('button',{name:'Photo 1 of 4'});
    const video = dialog.locator('video');
    const focus = selector => page.waitForFunction(selector=>document.activeElement.matches(selector),selector);
    const shots = async (size,screen) => {if (evidence) await page.screenshot({path:join(evidence,`spottr-s03c-${size}-${screen}.png`)});};
    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.bringToFront();
    await context.setOffline(true);
    denyOrigin(true);
    await assert.rejects(page.evaluate(()=>fetch('uncached-local-viewer-proof.txt')));
    assert.equal((await page.reload()).fromServiceWorker(),true);
    const production = await page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      const {prepareSetupVideo} = await import('./video-preparation.mjs');
      const store = await openWorkoutStore();
      const canvas = document.createElement('canvas');
      canvas.width=640;canvas.height=360;
      const ctx=canvas.getContext('2d',{alpha:false});
      function draw(i) {
        ctx.fillStyle='#18191d';ctx.fillRect(0,0,640,360);
        ctx.fillStyle='#ffda38';ctx.fillRect(30+i*14,34,220,292);
        ctx.fillStyle='#254ce3';ctx.fillRect(320,34+i*6,290,202);
        ctx.fillStyle='white';ctx.font='bold 120px Arial';ctx.fillText('4',95+i*14,226);
      }
      draw(0);
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
      const stream = canvas.captureStream(15);
      let clip;
      try {
        const chunks=[];
        const recorder = new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
        recorder.ondataavailable=event=>chunks.push(event.data);
        const stopped = new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});
        recorder.start();
        for (let i=0;i<18;i++) {draw(i);await new Promise(resolve=>setTimeout(resolve,75));}
        recorder.stop();
        let timer;
        try {await Promise.race([stopped,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Recorder timeout')),4000);})]);}
        finally {clearTimeout(timer);}
        clip = await prepareSetupVideo(new File(chunks,'geometry.webm',{type:'video/webm'}));
      } finally {stream.getTracks().forEach(track=>track.stop());}
      const item = (key,bytes=blob) => ({key,blob:bytes,kind:'photo',width:640,height:360});
      const saved = await store.createExercise('viewer-exercise',{name:'Film press',category:'Push',setup:'Match the yellow seat pin.'},[
        item('photo'),clip,item('missing'),item('corrupt',new Blob([new Uint8Array(blob.size)],{type:blob.type}))
      ]);
      if (saved.status!=='saved') throw new Error('Fixture commit failed');
      await store.createExercise('unrelated-exercise',{name:'Film row',category:'Pull'});
      await new Promise((resolve,reject)=>{
        const request=indexedDB.open(`spottr-s01:${location.pathname}`);
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
          const db=request.result, tx=db.transaction('mediaAssets','readwrite');
          const assets=tx.objectStore('mediaAssets');
          const read=assets.get('missing');
          read.onsuccess=()=>{window.missingFixture=read.result;assets.delete('missing');};
          tx.onabort=()=>{db.close();reject(tx.error);};
          tx.oncomplete=()=>{db.close();resolve();};
        };
      });
      const get=IDBObjectStore.prototype.get, create=URL.createObjectURL, revoke=URL.revokeObjectURL;
      window.assetReads=[];
      window.objectUrls=new Map();
      IDBObjectStore.prototype.get=function(key) {
        if (this.name==='mediaAssets') window.assetReads.push(key);
        return get.call(this,key);
      };
      URL.createObjectURL=value=>{const source=create(value);window.objectUrls.set(source,value.type);return source;};
      URL.revokeObjectURL=source=>{window.objectUrls.delete(source);revoke(source);};
      return {clipKey:clip.key,clipBytes:clip.blob.size,durationMs:clip.durationMs,photoBytes:blob.size};
    });
    const reads = () => page.evaluate(()=>window.assetReads);
    await button('Exercises').click();
    await page.getByRole('searchbox').fill('Film');
    const press = page.getByRole('button',{name:/Film press/});
    await press.waitFor();
    assert.deepEqual(await reads(),[]);
    assert.equal(await strip.count(),0);
    await page.getByRole('button',{name:/Film row/}).click();
    await strip.getByText('No media yet. Add in Edit exercise.').waitFor();
    assert.deepEqual(await reads(),[]);
    await button('← Back to Exercises').click();
    await press.click();
    await strip.locator('img').waitFor();
    await page.waitForFunction(()=>document.querySelector('.exercise-setup-strip img')?.naturalWidth>0);
    await page.waitForFunction(()=>window.assetReads.includes('corrupt'));
    const previewReads = ['photo',production.clipKey,'missing','corrupt'];
    assert.deepEqual(await reads(),previewReads);
    assert.equal(await strip.locator('canvas').count(),1);
    assert.equal(await strip.getByRole('button').count(),4);
    const fits = async () => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth &&
      [...document.querySelectorAll('.exercise-setup-strip button,dialog button')].every(el=>el.offsetWidth>=44&&el.offsetHeight>=44)));
    await fits(); await shots('phone','detail');
    await page.locator('main').evaluate(m=>{m.scrollTop=36;});
    await photo.evaluate(el=>el.focus({preventScroll:true}));
    const scrollBefore = await page.locator('main').evaluate(m=>m.scrollTop);
    assert.ok(scrollBefore>0);
    await page.keyboard.press('Enter');
    await dialog.waitFor();
    await focus('.local-media-head button');
    await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    assert.equal(await dialog.getByRole('button',{name:'Previous'}).isDisabled(),true);
    assert.deepEqual(await reads(),[...previewReads,'photo']);
    await page.locator('#exercise-edit').evaluate(el=>el.focus());
    await focus('.local-media-head button');
    await page.keyboard.press('Shift+Tab'); await focus('.local-media-pagination button:last-child');
    await page.keyboard.press('Tab'); await focus('.local-media-head button');
    await fits(); await shots('phone','photo');
    await button('Next').click();
    await page.waitForFunction(()=>document.querySelector('dialog video')?.readyState>=2);
    const initial = await video.evaluate(v=>({paused:v.paused,muted:v.muted,controls:v.controls,inline:v.playsInline,duration:v.duration}));
    assert.deepEqual({...initial,duration:0},{paused:true,muted:true,controls:true,inline:true,duration:0});
    assert.ok(initial.duration>0.7 && initial.duration<3);
    await fits(); await shots('phone','video');
    // Operate the actual native controls, not a custom playback simulation.
    const playerBounds = await video.boundingBox();
    await video.tap({position:{x:24,y:playerBounds.height-47}});
    await page.waitForFunction(()=>document.querySelector('dialog video').currentTime>0.12);
    await video.evaluate(v=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      if (!v.paused) throw new Error('Hidden clip did not pause');
    });
    await video.tap({position:{x:playerBounds.width*0.72,y:playerBounds.height-21}});
    await page.waitForFunction(()=>{
      const player=document.querySelector('dialog video');
      return !player.seeking && player.currentTime>player.duration*0.6 && player.currentTime<player.duration*0.86;
    });
    await button('Next').click();
    await dialog.getByRole('alert').filter({hasText:'Photo unavailable on this device.'}).waitFor();
    assert.equal(await page.evaluate(()=>[...window.objectUrls.values()].some(type=>type.startsWith('video/'))),false);
    await button('Retry').click();
    await dialog.getByRole('alert').waitFor();
    assert.deepEqual((await reads()).slice(-2),['missing','missing']);
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open(`spottr-s01:${location.pathname}`);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result, tx=db.transaction('mediaAssets','readwrite');
        tx.objectStore('mediaAssets').put(window.missingFixture);
        tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
      };
    }));
    await button('Retry').click();
    await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    assert.equal((await reads()).at(-1),'missing');
    await button('Next').click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await button('Next').isDisabled(),true);
    await shots('phone','unavailable');
    await button('Previous').click();
    await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    assert.equal((await reads()).at(-1),'missing');
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
    await focus('.exercise-setup-strip button:first-child');
    assert.equal(await page.locator('main').evaluate(m=>m.scrollTop),scrollBefore);
    assert.equal(await page.evaluate(()=>window.objectUrls.size),1);
    await blockWrites(page,'mediaAssets');
    await photo.click(); await dialog.getByText('Opening local frame…').waitFor();
    await page.goBack(); await dialog.waitFor({state:'detached'});
    await focus('.exercise-setup-strip button:first-child');
    await page.evaluate(()=>{window.releaseWrites=true;});
    await page.evaluate(async ()=>{await (await (await import('./save.mjs')).openWorkoutStore()).readMediaAsset('photo');});
    assert.equal(await page.evaluate(()=>window.objectUrls.size),1);
    await page.evaluate(()=>history.forward());
    await page.waitForFunction(()=>!history.state?.localMediaDialog && !!document.querySelector('.exercise-setup-strip'));
    await photo.click(); await dialog.waitFor();
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await page.getByRole('heading',{name:'Film press'}).waitFor();
    assert.equal(await dialog.count(),0);
    const wide = await context.newPage();
    await wide.setViewportSize({width:1366,height:900});
    assert.equal((await wide.goto(url)).fromServiceWorker(),true);
    await wide.getByRole('button',{name:'Exercises',exact:true}).click();
    await wide.getByRole('button',{name:/Film press/}).click();
    await wide.waitForFunction(()=>document.querySelector('.exercise-setup-strip img')?.naturalWidth>0);
    if (evidence) await wide.screenshot({path:join(evidence,'spottr-s03c-wide-detail.png')});
    await wide.getByRole('button',{name:'Photo 1 of 4'}).click();
    await wide.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    assert.ok(await wide.evaluate(()=>document.querySelector('dialog').getBoundingClientRect().width<=720));
    if (evidence) await wide.screenshot({path:join(evidence,'spottr-s03c-wide-photo.png')});
    await wide.getByRole('button',{name:'Next',exact:true}).click();
    await wide.waitForFunction(()=>document.querySelector('dialog video')?.readyState>=2);
    if (evidence) await wide.screenshot({path:join(evidence,'spottr-s03c-wide-video.png')});
    await wide.getByRole('button',{name:'Close',exact:true}).click();
    await wide.getByRole('dialog').waitFor({state:'detached'});
    await wide.close();
    await button('← Back to Exercises').click();
    await press.waitFor();
    assert.equal(await page.getByRole('searchbox').inputValue(),'Film');
    await focus('[data-exercise-id="viewer-exercise"]');
    assert.deepEqual(errors,[]);
    console.log('S03c viewer SW-controlled offline phone/wide, native play/seek, hide, retry, late reads, Back and roster:',production);
  } finally {
    denyOrigin(false);
    await context.close();
  }
}
module.exports = {exerciseViewer};
