const assert = require('node:assert/strict');

async function exerciseMediaEditor({browser,url,abortNext,denyOrigin}) {
  const context=await browser.newContext({viewport:{width:320,height:568},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  try {
    const page=await context.newPage();
    const writer=await context.newPage();
    page.setDefaultTimeout(8000);
    writer.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const button=name=>page.getByRole('button',{name,exact:true});
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const media=page.getByRole('region',{name:/Setup media/});
    const phase=text=>media.getByText(text);
    const ready=async n=>page.waitForFunction(n=>Array.from(document.querySelectorAll('.setup-media li small')).filter(el=>el.textContent.startsWith('Ready to save')).length===n,n);
    const focused=selector=>page.waitForFunction(selector=>document.activeElement.matches(selector),selector);
    const upload=async file=>{
      const chooser=page.waitForEvent('filechooser');
      await button('Add media').click();
      await (await chooser).setFiles(file);
    };
    const fixtures=async()=>{
      const bytes=await page.evaluate(async()=>{
        const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{alpha:false});
        canvas.width=1900;canvas.height=1050;
        // Deterministic multi-colour geometry; no camera, microphone or external media.
        const paint=(step)=>{
          for (let i=0;i<210;i++) {
            ctx.fillStyle=`hsl(${(i*53)%360} 80% 45%)`;
            ctx.fillRect((i*47)%canvas.width,(i*167+step*43)%canvas.height,110,85);
          }
        };
        for (let step=0;step<10;step++) paint(step);
        const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',1));
        canvas.width=960;canvas.height=540;
        const stream=canvas.captureStream(15);
        let clip;
        try {
          const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:4000000});
          const chunks=[];
          recorder.ondataavailable=event=>chunks.push(event.data);
          const stop=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});
          recorder.start();
          for (let i=0;i<15;i++) {
            ctx.fillStyle='#131c27';ctx.fillRect(0,0,960,540);paint(i);
            await new Promise(resolve=>setTimeout(resolve,75));
          }
          recorder.stop();
          let deadline;
          try {
            await Promise.race([stop,new Promise((_,reject)=>{
              deadline=setTimeout(()=>reject(new Error('Synthetic clip recorder did not stop')),4000);
            })]);
          } finally {clearTimeout(deadline);}
          clip=new Blob(chunks);
        } finally {stream.getTracks().forEach(track=>track.stop());}
        return Promise.all([photo,clip].map(async blob=>Array.from(new Uint8Array(await blob.arrayBuffer()))));
      });
      return bytes.map((buffer,i)=>({name:i?'private-fixture.webm':'private-fixture.jpg',mimeType:i?'video/webm':'image/jpeg',buffer:Buffer.from(buffer)}));
    };
    const store=(method,...args)=>writer.evaluate(async ([method,args])=>{
      window.fixtureStore ??=await (await import('./save.mjs')).openWorkoutStore();
      return window.fixtureStore[method](...args);
    },[method,args]);
    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await writer.goto(url);
    await writer.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.bringToFront();
    assert.ok(await page.evaluate(async()=> (await caches.keys()).includes(`spottr-s01-shell:${location.pathname}:18`)));
    denyOrigin(true);
    await context.setOffline(true);
    await assert.rejects(page.evaluate(()=>fetch('uncached-media-proof.txt')));
    assert.equal((await page.reload()).fromServiceWorker(),true);
    const [photo,video]=await fixtures();
    await page.evaluate(()=>{
      const create=URL.createObjectURL, revoke=URL.revokeObjectURL;
      window.liveMediaUrls=new Set();
      URL.createObjectURL=blob=>{const key=create(blob);window.liveMediaUrls.add(key);return key;};
      URL.revokeObjectURL=key=>{window.liveMediaUrls.delete(key);revoke(key);};
    });
    await button('Exercises').click();
    await button('＋ New exercise').click();
    const name=page.getByLabel('Exercise name');
    const notes=page.getByLabel('Notes & setup');
    await name.fill('Fixture press');await notes.fill('Synthetic geometry only');
    await upload({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)});
    await phase(/empty, invalid or damaged/).waitFor();
    await upload({name:'camera.mov',mimeType:'video/quicktime',buffer:Buffer.from('not supported')});
    await phase(/can’t compress that file/).waitFor();
    await upload({name:'large.png',mimeType:'image/png',buffer:Buffer.alloc(12*1024*1024+1)});
    await phase(/too large or complex/).waitFor();
    await upload(photo);await ready(1);
    await page.waitForFunction(()=>document.querySelector('.setup-media img')?.naturalWidth===1600);
    await page.evaluate(()=>{
      const decode=window.createImageBitmap;
      let release;
      const gate=new Promise(resolve=>{release=resolve;});
      window.releaseMediaDecode=release;
      window.createImageBitmap=async(...args)=>{
        window.createImageBitmap=decode;
        window.mediaDecodeHeld=true;
        const bitmap=await decode(...args);
        await gate;
        return bitmap;
      };
    });
    try {
      await upload(photo);
      await page.waitForFunction(()=>window.mediaDecodeHeld);
      await phase('Processing').waitFor();
      await upload(photo);
      await phase('Queued').waitFor();
      assert.ok(await button('Save exercise').isDisabled());
      await button('Cancel Photo 3').click();
      await upload(video);
      await page.goBack();
      await button('Keep editing').click();
      assert.equal(await notes.inputValue(),'Synthetic geometry only');
      await button('Cancel Photo 2').click();
      await phase('Queued').waitFor();
      assert.equal(await phase('Processing').count(),0);
    } finally {await page.evaluate(()=>window.releaseMediaDecode());}
    await ready(2);
    for (let i=3;i<=5;i++) {await upload(photo);await ready(i);}
    assert.equal(await button('Add media').isDisabled(),true);
    await phase(/Five-item limit reached/).waitFor();
    await button('Remove Photo 5').click();
    assert.equal(await button('Add media').isEnabled(),true);
    await button('Remove Photo 4').click();
    await button('Remove Photo 3').click();
    await ready(2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(!(await page.evaluate(()=>location.href+JSON.stringify(history.state))).includes('private-fixture'));
    assert.ok(!(await page.evaluate(()=>Object.keys(history.state))).some(k=>/media|draft|file/i.test(k)));
    await page.evaluate(()=>{
      const add=IDBObjectStore.prototype.add;
      window.attemptKeys=[];
      IDBObjectStore.prototype.add=function(row,...args) {
        if (this.name==='mediaAssets') window.attemptKeys.push(row.key);
        return add.call(this,row,...args);
      };
    });
    await abortNext(page,'add','exercises');
    await button('Save exercise').click();
    await focused('.exercise-recovery [role=alert]');
    assert.match(await page.locator('.exercise-recovery [role=alert]').innerText(),/draft is still here/);
    assert.deepEqual(await store('readExercises'),[]);
    const keys=await page.evaluate(()=>window.attemptKeys);
    assert.equal(keys.length,2);
    for (const key of keys) assert.equal(await store('readMediaAsset',key),undefined);
    await ready(2);
    assert.equal(await name.inputValue(),'Fixture press');
    await upload({name:'camera.mov',mimeType:'video/quicktime',buffer:Buffer.from('not supported')});
    await phase(/can’t compress that file/).waitFor();
    const draftUrls=await page.evaluate(()=>[...window.liveMediaUrls]);
    assert.equal(draftUrls.length,2);
    await button('Retry save').click();
    await heading('Fixture press').waitFor();
    // Detail now owns a fresh clip poster URL; no draft URL may survive.
    const committedPoster=page.getByRole('region',{name:/Setup frames/}).locator('img');
    await committedPoster.waitFor();
    assert.deepEqual(await page.evaluate(()=>[...window.liveMediaUrls]),[await committedPoster.getAttribute('src')]);
    assert.ok(!(await page.evaluate(urls=>urls.some(url=>window.liveMediaUrls.has(url)),draftUrls)));
    const [original]=await store('readExercises');
    assert.deepEqual(original.media.map(item=>item.key),keys);
    assert.deepEqual(original.media.map(item=>item.kind),['photo','video']);
    assert.deepEqual(original.media.map(item=>item.width),[1600,640]);
    const compression=`photo ${photo.buffer.length}→${original.media[0].bytes} bytes; silent clip ${video.buffer.length}→${original.media[1].bytes} bytes`;
    assert.ok(original.media[0].bytes<photo.buffer.length && original.media[1].bytes<video.buffer.length,compression);
    for (const item of original.media) {
      const size=await writer.evaluate(async key=>(await window.fixtureStore.readMediaAsset(key)).blob.size,item.key);
      assert.equal(size,item.bytes);
    }
    console.log(`Real picker compression: ${compression}`);
    assert.equal((await page.reload()).fromServiceWorker(),true);
    await button('← Back to Exercises').click();
    const query=page.getByRole('searchbox');
    await query.fill('Fixture');
    const originalRow=page.getByRole('button',{name:/#01 Fixture press/});
    await originalRow.click();await button('Edit exercise').click();
    await phase(/^Saved · File size/).first().waitFor();
    await button('Remove Video 2').click();
    await page.goBack();await button('Discard changes').click();
    await button('← Back to Exercises').click();
    await focused('[data-exercise-id]');
    assert.equal(await query.inputValue(),'Fixture');
    assert.deepEqual((await store('readExercise',original.id)).media,original.media);
    await originalRow.click();await button('Duplicate').click();
    await button('Remove Video 2').click();
    assert.equal((await store('editExercise',original.id,original.revision,{...original,setup:'External revision'})).status,'saved');
    await button('Save copy').click();await focused('.exercise-recovery [role=alert]');
    assert.match(await page.locator('.exercise-recovery [role=alert]').innerText(),/changed elsewhere/);
    assert.equal((await store('readExercises')).length,1);
    await button('Reload saved version').click();await button('Keep editing').click();
    assert.equal(await button('Remove Video 2').count(),0);
    await button('Reload saved version').click();await button('Replace draft').click();
    await button('Remove Video 2').click();await button('Save copy').click();
    await heading('Fixture press (copy)').waitFor();
    const copy=(await store('readExercises')).find(row=>row.id!==original.id);
    assert.deepEqual(copy.media,[original.media[0]]);
    assert.deepEqual((await store('readExercise',original.id)).media,original.media);
    await button('← Back to Original').click();await button('← Back to Exercises').click();
    await focused('[data-exercise-id]');assert.equal(await query.inputValue(),'Fixture');
    await originalRow.click();await button('Edit exercise').click();
    await upload(photo);await ready(1);
    await abortNext(page,'put','exercises');
    await button('Save changes').click();await focused('.exercise-recovery [role=alert]');
    const winner=await store('readExercise',original.id);
    assert.deepEqual(winner.media,original.media);
    await button('Remove Photo 3').click();
    await notes.fill('Changed intent after abort');
    await button('Save changes').click();await heading('Fixture press').waitFor();
    const saved=await store('readExercise',original.id);
    assert.equal(saved.revision,winner.revision+1);
    assert.equal(saved.setup,'Changed intent after abort');
    assert.deepEqual(saved.media,original.media);
    assert.deepEqual(errors,[]);
    console.log('Setup media: real Chrome chooser, queued/processing cancellation, capacity, discard, rollback/identical retry, stale copy and filtered return passed offline');
  } finally {denyOrigin(false);await context.close();}
}
module.exports={exerciseMediaEditor};
