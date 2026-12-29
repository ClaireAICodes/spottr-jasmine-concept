const assert = require('node:assert/strict');
const {join} = require('node:path');

async function exerciseReadyMedia({browser,url,evidence,denyOrigin}) {
  const context = await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    const button = name => page.getByRole('button',{name,exact:true});
    const heading = name => page.getByRole('heading',{name,level:1,exact:true}).waitFor();
    const focused = locator => locator.evaluate(el=>el===document.activeElement);
    const strip = page.getByRole('region',{name:/Setup frames/});
    const dialog = page.getByRole('dialog',{name:'Setup frame'});
    const shot = async name => {if (evidence) await page.screenshot({path:join(evidence,`spottr-s03c-ready-${name}.png`)});};
    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.bringToFront();
    await context.setOffline(true);
    denyOrigin(true);
    await assert.rejects(page.evaluate(()=>fetch('uncached-ready-proof.txt')));
    assert.equal((await page.reload()).fromServiceWorker(),true);
    const fixture = await page.evaluate(async () => {
      const {openWorkoutStore} = await import('./save.mjs');
      const {prepareSetupVideo} = await import('./video-preparation.mjs');
      const {muxWebm} = await import('./vp8-webm.mjs');
      const store = await openWorkoutStore();
      const id = (await store.read()).template.rows[0].exerciseId;
      const canvas = document.createElement('canvas');
      canvas.width=640;canvas.height=360;
      const ctx=canvas.getContext('2d',{alpha:false});
      const draw = i => {
        ctx.fillStyle='#254ce3';ctx.fillRect(0,0,640,360);
        ctx.fillStyle='#ffda38';ctx.fillRect(40+i*12,40,200,280);
      };
      draw(0);
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
      // Produce real silent VP8 at fixed timestamps; MediaRecorder's wall
      // clock jitter can put adjacent test frames outside the input budget.
      const frames=[];
      const encoder=new VideoEncoder({output:chunk=>{
        const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
        frames.push({at:chunk.timestamp/1000,key:chunk.type==='key',data});
      },error:error=>{throw error;}});
      try {
        encoder.configure({codec:'vp8',width:640,height:360,bitrate:350000,framerate:12.5});
        for (let i=0;i<16;i++) {
          draw(i);
          const frame=new VideoFrame(canvas,{timestamp:i*80000,duration:80000});
          try {encoder.encode(frame,{keyFrame:i===0});} finally {frame.close();}
        }
        await encoder.flush();
      } finally {if (encoder.state!=='closed') encoder.close();}
      const source=muxWebm({width:640,height:360,duration:1280,frames});
      const clip=await prepareSetupVideo(new File([source],'geometry.webm',{type:'video/webm'}));
      const photo=key=>({key,blob,kind:'photo',width:640,height:360});
      const setup='Line up the yellow seat pin.\n'+('Keep your wrists straight and move slowly.\n'.repeat(7))+'Final cue: pause before returning.';
      const saved=await store.createExercise(id,{name:'Frozen press',category:'Push',setup},[photo('first'),clip,photo('third'),photo('fourth'),photo('fifth')]);
      if (saved.status!=='saved') throw new Error(`Fixture save: ${saved.status}`);
      return {id,setup,clipKey:clip.key,photoBytes:blob.size,clipBytes:clip.blob.size,durationMs:clip.durationMs};
    });
    const start = button('Start set →');
    const read = () => page.evaluate(async ()=>{
      const {openWorkoutStore}=await import('./save.mjs');
      return (await openWorkoutStore()).read();
    });
    const reopened = async () => {
      assert.equal((await page.reload()).fromServiceWorker(),true);
      const resume=button('Resume workout →');
      await resume.or(page.getByRole('heading',{name:'Frozen press',level:1})).waitFor();
      if (await resume.isVisible()) await resume.click();
      await heading('Frozen press');
    };
    await button('Start workout →').click();
    await heading('Frozen press');
    const before = await read();
    assert.equal(await strip.getByRole('button').count(),5);
    assert.equal(await page.locator('.ready-setup img').count(),0);
    assert.equal(await page.getByText('Line up the yellow seat pin.',{exact:false}).filter({visible:true}).count(),1);
    const [bounds,adjust,queue] = await Promise.all([start.boundingBox(),button('Adjust').boundingBox(),page.locator('#queue').boundingBox()]);
    assert.ok([bounds,adjust,queue].every(rect=>rect && rect.y>=0 && rect.y+rect.height<=568),JSON.stringify({bounds,adjust,queue}));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth &&
      [...document.querySelectorAll('.ready-frames button')].every(el=>el.offsetWidth===48&&el.offsetHeight>=48)));
    await page.waitForFunction(()=>document.querySelectorAll('.ready-frames canvas').length===4 && document.querySelector('.ready-frames img')?.naturalWidth>0);
    await shot('five');
    await page.setViewportSize({width:240,height:568});
    assert.ok(await strip.evaluate(region=>{
      const boxes=[...region.querySelectorAll('button')].map(button=>button.getBoundingClientRect());
      return boxes.every(box=>box.width>=44 && box.height>=44 && box.right<=innerWidth) && boxes.at(-1).top>boxes[0].top;
    }));
    await page.setViewportSize({width:320,height:568});
    const notes=page.locator('.ready-notes summary');
    await notes.focus();await page.keyboard.press('Space');
    assert.equal(await page.locator('.ready-notes[open] p').textContent(),fixture.setup);
    await shot('notes');
    const photo=strip.getByRole('button',{name:'Photo 1 of 5'});
    const video=dialog.locator('video');
    const scroll=()=>page.evaluate(()=>[document.querySelector('main').scrollTop,scrollY]);
    await page.locator('main').evaluate(el=>{el.scrollTop=36;window.scrollTo(0,36);});
    await photo.evaluate(el=>el.focus({preventScroll:true}));
    const offset=await scroll();
    assert.ok(offset.some(value=>value>0));
    await page.keyboard.press('Enter');
    await dialog.waitFor();
    assert.ok(await focused(dialog.getByRole('button',{name:'Close'})));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await focused(dialog.getByRole('button',{name:'Next'})));
    await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    await shot('photo');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('dialog video')?.readyState>=2);
    assert.deepEqual(await video.evaluate(v=>[v.paused,v.muted,v.autoplay,v.controls,v.playsInline]),[true,true,false,true,true]);
    await shot('clip');
    const dimensions=await video.boundingBox();
    await video.tap({position:{x:24,y:dimensions.height-47}});
    await page.waitForFunction(()=>document.querySelector('dialog video').currentTime>0.1);
    await page.goBack();await dialog.waitFor({state:'detached'});
    assert.ok(await focused(photo));
    assert.deepEqual(await scroll(),offset);
    assert.equal(await page.locator('.ready-notes[open]').count(),1);
    await page.keyboard.press('Space');await dialog.waitFor();
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
    assert.ok(await focused(photo));
    assert.deepEqual(await read(),before);
    await notes.click();
    await button('Adjust').click();
    await page.locator('#back').waitFor();
    await page.keyboard.press('Escape');await button('Adjust').waitFor();
    assert.ok(await focused(button('Adjust')));

    // Simulate another tab changing the source through the production store.
    const live=await page.evaluate(async ({id})=>{
      const {openWorkoutStore}=await import('./save.mjs');
      const store=await openWorkoutStore();
      const source=await store.readExercise(id);
      const copy=await store.copyExercise('independent-copy',id,source.revision,{name:'Copied press',category:'Push'});
      const edit=await store.editExercise(id,source.revision,{name:'Live changed press',category:'Push',setup:'Live notes'},[]);
      return {copy:copy.status,edit:edit.status,source:await store.readExercise(id),duplicate:await store.readExercise('independent-copy')};
    },fixture);
    assert.deepEqual([live.copy,live.edit],['saved','saved']);
    assert.equal(live.source.media?.length ?? 0,0);
    assert.deepEqual(live.duplicate.media.map(item=>item.key),['first',fixture.clipKey,'third','fourth','fifth']);
    await reopened();
    assert.deepEqual(await read(),before);
    assert.equal(await strip.getByRole('button').count(),5);
    await photo.click();await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
    await button('Close').click();await dialog.waitFor({state:'detached'});
    await page.locator('#queue').click();await heading('Set queue');
    assert.equal(await strip.count(),0);
    await page.getByRole('button',{name:/^Seated row · Set 1,/}).click();await heading('Seated row');
    assert.equal(await strip.count(),0);
    await page.locator('#queue').click();
    await page.getByRole('button',{name:/^Frozen press · Set 2,/}).click();await heading('Frozen press');
    assert.equal(await strip.getByRole('button').count(),5);

    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open(`spottr-s01:${location.pathname}`);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result, tx=db.transaction('mediaAssets','readwrite');
        tx.objectStore('mediaAssets').delete('third');
        tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
      };
    }));
    await strip.getByRole('button',{name:'Photo 3 of 5'}).click();
    await dialog.getByRole('alert').filter({hasText:'Photo unavailable on this device.'}).waitFor();
    await shot('missing');
    await page.goBack();await dialog.waitFor({state:'detached'});
    assert.ok(await focused(strip.getByRole('button',{name:'Photo 3 of 5'})));

    // Hold delivery of the real read result, without taking a write lock
    // that Chrome can use to serialize unrelated database writes.
    await page.evaluate(()=>{
      const transaction=IDBDatabase.prototype.transaction;
      let release;
      const gate=new Promise(resolve=>{release=resolve;});
      window.releaseMedia=()=>{IDBDatabase.prototype.transaction=transaction;release();};
      window.mediaHeld=false;
      IDBDatabase.prototype.transaction=function(scope,mode,...options) {
        const tx=transaction.call(this,scope,mode,...options);
        if (mode==='readonly' && scope.length===1 && scope[0]==='mediaAssets') {
          Object.defineProperty(tx,'oncomplete',{set(handler){
            tx.addEventListener('complete',event=>{window.mediaHeld=true;gate.then(()=>handler(event));},{once:true});
          }});
        }
        return tx;
      };
    });
    try {
      await photo.click();await dialog.getByText('Opening local frame…').waitFor();
      await page.waitForFunction(()=>mediaHeld);
      await page.goBack();await dialog.waitFor({state:'detached'});
      await start.click();
      try {await button('End set').waitFor();}
      catch (error) {console.error('Start while held:',await page.locator('main').innerText(),await page.evaluate(()=>history.state));throw error;}
      assert.equal(await strip.count(),0);
      assert.equal((await read()).current.phase,'active');
    } finally {await page.evaluate(()=>releaseMedia());}
    await button('End set').click();await button('Log set →').click();await heading('Rest');
    assert.match(await page.locator('main').innerText(),/Frozen press · Set 2\s+80 kg × 8 reps saved/);
    await page.waitForFunction(()=>document.querySelector('[role=timer]').textContent>='00:01');
    await page.locator('#queue').click();await heading('Set queue');
    const elapsed=await page.getByRole('timer').textContent();
    assert.ok(elapsed>='00:01');
    await page.keyboard.press('Escape');await heading('Rest');
    assert.ok(await focused(page.locator('#queue')));
    assert.ok((await page.getByRole('timer').textContent())>=elapsed);
    assert.equal(await strip.count(),0);
    assert.deepEqual(errors,[]);
    denyOrigin(false);
    await priorSnapshot(browser,url,denyOrigin);
    console.log('S03c Ready offline five items, notes, keyboard/Back, frozen source edit/unlink/copy, queue, missing and held media, Start and rest:',{
      photoBytes:fixture.photoBytes,clipBytes:fixture.clipBytes,durationMs:fixture.durationMs,startBounds:bounds
    });
  } finally {denyOrigin(false);await context.close();}
}

async function priorSnapshot(browser,url,denyOrigin) {
  const context=await browser.newContext({viewport:{width:320,height:568}});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.locator('#open').click();
    await page.getByRole('heading',{level:1,name:'Chest press'}).waitFor();
    const result=await page.evaluate(async ()=>{
      const {openWorkoutStore}=await import('./save.mjs');
      const store=await openWorkoutStore();
      const {current}=await store.read();
      const first=current.lineup[0];
      const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
      const result=await store.createExercise(first.exerciseId,{name:'New live press'},[{key:'new-live-photo',kind:'photo',width:64,height:64,blob}]);
      return {status:result.status,priorHadMedia:Object.hasOwn(first,'media'),liveKey:result.exercise?.media?.[0]?.key};
    });
    assert.deepEqual(result,{status:'saved',priorHadMedia:false,liveKey:'new-live-photo'});
    denyOrigin(true);await context.setOffline(true);
    assert.equal((await page.reload()).fromServiceWorker(),true);
    const ready=page.getByRole('heading',{level:1,name:'Chest press'});
    const resume=page.getByRole('button',{name:'Resume workout →',exact:true});
    await resume.or(ready).waitFor();
    if (await resume.isVisible()) await resume.click();
    await ready.waitFor();
    assert.equal(await page.getByRole('region',{name:/Setup frames/}).count(),0);
    await page.locator('#start').click();await page.locator('#end').waitFor();
  } finally {denyOrigin(false);await context.close();}
}
module.exports = {exerciseReadyMedia};