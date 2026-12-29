const assert = require('node:assert/strict');

const sourceName = 'Synthetic legacy press';
const spareName = 'Synthetic legacy row';
const copyName = 'Synthetic independent copy';
const button = (page,name) => page.getByRole('button',{name,exact:true});
const heading = (page,name) => page.getByRole('heading',{name,exact:true}).waitFor();
const strip = page => page.getByRole('region',{name:/Setup frames/});
const read = page => page.evaluate(async () => (await (await import('./save.mjs')).openWorkoutStore()).read());
const exercise = (page,id) => page.evaluate(async key => (await (await import('./save.mjs')).openWorkoutStore()).readExercise(key),id);

async function seedLegacyExercises(page) {
  const seeded = await page.evaluate(async ([sourceName,spareName]) => {
    const store = await (await import('./save.mjs')).openWorkoutStore();
    const draft = {name:sourceName,category:'Push',setup:'Synthetic seat marker'};
    const original = await store.createExercise('demo-chest-press',draft);
    const spare = await store.copyExercise('legacy-spare','demo-chest-press',original.exercise.revision,{...draft,name:spareName});
    return [original,spare].map(({status,exercise}) => [status,exercise.bib]);
  },[sourceName,spareName]);
  assert.deepEqual(seeded,[['saved',1],['saved',2]]);
}

// Fixed frame timestamps keep this generated clip independent of Chrome's
// timer scheduling. Neither fixture uses a camera, microphone or network.
async function syntheticUploads(page) {
  const fixtures = await page.evaluate(async () => {
    const {muxWebm} = await import('./vp8-webm.mjs');
    const canvas = document.createElement('canvas');
    canvas.width=640; canvas.height=360;
    const ctx=canvas.getContext('2d',{alpha:false});
    const draw = i => {
      ctx.fillStyle='#254ce3'; ctx.fillRect(0,0,640,360);
      ctx.fillStyle='#ffda38'; ctx.fillRect(40+i*12,40,200,280);
    };
    draw(0);
    const photo = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.9));
    const frames=[];
    let encodingError;
    const encoder=new VideoEncoder({output:chunk=>{
      const data=new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      frames.push({at:chunk.timestamp/1000,key:chunk.type==='key',data});
    },error:error=>{encodingError=error;}});
    try {
      encoder.configure({codec:'vp8',width:640,height:360,bitrate:350000,framerate:12.5});
      for (let i=0;i<16;i++) {
        draw(i);
        const frame=new VideoFrame(canvas,{timestamp:i*80000,duration:80000});
        try {encoder.encode(frame,{keyFrame:i===0});} finally {frame.close();}
      }
      await encoder.flush();
      if (encodingError) throw encodingError;
    } finally {if (encoder.state!=='closed') encoder.close();}
    const clip=muxWebm({width:640,height:360,duration:1280,frames});
    return [Array.from(new Uint8Array(await photo.arrayBuffer())),Array.from(new Uint8Array(await clip.arrayBuffer()))];
  });
  return fixtures.map((bytes,i) => ({name:i?'geometry.webm':'geometry.jpg',mimeType:i?'video/webm':'image/jpeg',buffer:Buffer.from(bytes)}));
}

async function exerciseMediaUpgrade({newPage,url,click,shot,snapshot,before,newDb,finishFromReady}) {
  const coldOpen = async () => {
    const page=await newPage();
    assert.equal((await page.goto(url)).fromServiceWorker(),true);
    await page.locator('#my-gyms').filter({hasText:'Synthetic legacy gym'}).waitFor();
    assert.equal(await page.evaluate(() => navigator.onLine),false);
    return page;
  };
  const showExercise = async (page,bib,name) => {
    await page.getByRole('button',{name:new RegExp(`^#0${bib} ${name}`)}).click();
    await heading(page,name);
  };
  const edit = async page => {
    await button(page,'Edit exercise').click();
    await heading(page,'Edit exercise');
  };
  let page = await coldOpen();
  await page.bringToFront();
  assert.deepEqual(await snapshot(page),{...before,version:newDb});
  const legacy = await read(page);
  assert.equal(legacy.current.phase,'rest');
  assert.equal(legacy.current.lineup[0].exerciseId,'demo-chest-press');
  assert.ok(legacy.current.lineup.every(row=>!Object.hasOwn(row,'media')));
  assert.ok(legacy.history.every(session=>session.lineup.every(row=>!Object.hasOwn(row,'media'))));
  await button(page,'Exercises').click();
  await showExercise(page,1,sourceName);
  await page.getByText('Synthetic seat marker',{exact:true}).waitFor();
  await button(page,'← Back to Exercises').click();
  await showExercise(page,2,spareName);
  await button(page,'← Back to Exercises').click();
  await showExercise(page,1,sourceName);
  await edit(page);
  const files = await syntheticUploads(page);
  for (const [i,file] of files.entries()) {
    const chooser=page.waitForEvent('filechooser');
    await button(page,'Add media').click();
    await (await chooser).setFiles(file);
    await page.waitForFunction(count => [...document.querySelectorAll('.setup-media li small')]
      .filter(el=>el.textContent.startsWith('Ready to save')).length===count,i+1);
  }
  await button(page,'Save changes').click();
  await heading(page,sourceName);
  await strip(page).getByRole('button',{name:'Photo 1 of 2'}).waitFor();
  const original = await exercise(page,'demo-chest-press');
  assert.deepEqual(original.media.map(ref=>ref.kind),['photo','video']);
  await shot(page,'s03c-upgrade-library.png');
  await button(page,'Duplicate').click();
  await heading(page,'Duplicate exercise');
  await page.getByLabel('Exercise name').fill(copyName);
  await button(page,'Save copy').click();
  await heading(page,copyName);
  await strip(page).getByRole('button',{name:'Video 2 of 2'}).waitFor();
  await edit(page);
  await button(page,'Remove Video 2').click();
  await button(page,'Save changes').click();
  await heading(page,copyName);
  await strip(page).getByRole('button',{name:'Photo 1 of 1'}).waitFor();
  assert.deepEqual(await exercise(page,'demo-chest-press'),original);

  // The resumed v3 occurrence must not see the newly saved live frames.
  await page.close();
  page = await coldOpen();
  await click(page,'open');
  await page.locator('#stop').waitFor();
  assert.deepEqual((await read(page)).current,legacy.current);
  await click(page,'stop');
  await heading(page,sourceName);
  await page.locator('#start').waitFor();
  assert.equal(await strip(page).count(),0);
  assert.ok((await read(page)).current.lineup.every(row=>!Object.hasOwn(row,'media')));
  await finishFromReady(page);
  await click(page,'history');
  await page.locator('.closeout-entry[open] .logged-actual').filter({hasText:'85 kg × 8 reps'}).waitFor();
  assert.equal(await page.locator('.closeout-entry').count(),2);
  await click(page,'home');
  await click(page,'open');
  await heading(page,sourceName);
  await strip(page).getByRole('button',{name:'Video 2 of 2'}).waitFor();
  const frozen=(await read(page)).current;
  assert.deepEqual(frozen.lineup[0].media,original.media);
  assert.ok(frozen.source.rows.every(row=>!Object.hasOwn(row,'media')));
  await page.close();

  // Remove the source links in a separate document, then cold-reopen again.
  const writer=await coldOpen();
  await button(writer,'Exercises').click();
  await showExercise(writer,1,sourceName);
  await edit(writer);
  await button(writer,'Remove Video 2').click();
  await button(writer,'Remove Photo 1').click();
  await button(writer,'Save changes').click();
  await heading(writer,sourceName);
  await strip(writer).getByText('No media yet. Add in Edit exercise.').waitFor();
  await button(writer,'← Back to Exercises').click();
  await showExercise(writer,3,copyName);
  await strip(writer).getByRole('button',{name:'Photo 1 of 1'}).waitFor();
  await writer.close();

  const reopened=await coldOpen();
  await reopened.bringToFront();
  await click(reopened,'open');
  await heading(reopened,sourceName);
  assert.deepEqual((await read(reopened)).current,frozen);
  const dialog=reopened.getByRole('dialog',{name:'Setup frame'});
  await strip(reopened).getByRole('button',{name:'Photo 1 of 2'}).click();
  await reopened.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth===640);
  await shot(reopened,'s03c-upgrade-frozen-photo.png');
  await button(reopened,'Next').click();
  await reopened.waitForFunction(()=>document.querySelector('dialog video')?.readyState>=2);
  const video=dialog.locator('video');
  assert.deepEqual(await video.evaluate(el=>[el.paused,el.muted,el.autoplay,el.controls]),[true,true,false,true]);
  await shot(reopened,'s03c-upgrade-frozen-clip.png');
  await video.evaluate(el=>el.play());
  await reopened.waitForFunction(()=>document.querySelector('dialog video')?.currentTime>0.1);
  await button(reopened,'Close').click();
  assert.deepEqual((await read(reopened)).current,frozen);
  return original.media.map(({kind,width,height,bytes,durationMs})=>({kind,width,height,bytes,durationMs}));
}

module.exports = {seedLegacyExercises,exerciseMediaUpgrade};
