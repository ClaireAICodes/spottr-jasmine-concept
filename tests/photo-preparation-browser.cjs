// Real, offline Chrome codec + prepared attachment storage seam.
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const modules = new Set(['photo-preparation.mjs','save.mjs','workout.mjs','template.mjs','exercise.mjs']);
const server = createServer((req,res) => {
  const name = req.url.slice(1);
  if (!name) return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Offline photo preparation</title>');
  if (!modules.has(name)) return res.writeHead(404).end();
  try {res.writeHead(200,{'Content-Type':'text/javascript'}).end(readFileSync(join(__dirname,'..',name)));}
  catch {res.destroy();}
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome'});
    const context = await browser.newContext({serviceWorkers:'block'});
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(async () => {
      window.photo = await import('./photo-preparation.mjs');
      window.storage = await import('./save.mjs');
    });
    await context.setOffline(true);
    const requests = [];
    await context.route('**/*',route => {requests.push(new URL(route.request().url()).pathname); return route.abort();});
    await page.evaluate(async () => {
      const {prepareSetupPhoto,PhotoPreparationError,PHOTO_LIMITS} = window.photo;
      const check = (value,message) => {if (!value) throw new Error(message);};
      const reject = async (job,code) => {
        try {await job;} catch (error) {
          check(error instanceof PhotoPreparationError && error.code === code,`Expected ${code}, received ${error.code}: ${error}`);
          return;
        }
        throw new Error(`Expected ${code} rejection`);
      };
      check(await fetch('/uncached').then(()=>false,()=>true),'Network not blocked');
      const canvas = document.createElement('canvas');
      const paint = canvas.getContext('2d');
      const fixture = (width,height,type) => {
        canvas.width = width; canvas.height = height;
        paint.fillStyle = '#ef0000'; paint.fillRect(0,0,width/2,height);
        paint.fillStyle = '#0000ef'; paint.fillRect(width/2,0,width/2,height);
        return new Promise(resolve=>canvas.toBlob(resolve,type,0.93));
      };
      const png = await fixture(2000,1000,'image/png');
      const staged = await prepareSetupPhoto(new File([png],'private-name.jpg',{type:'image/gif'}));
      check(Object.isFrozen(staged) && staged.kind === 'photo' && staged.blob.type === 'image/jpeg','Not an immutable JPEG attachment');
      check(staged.width === 1600 && staged.height === 800 && staged.blob.size <= PHOTO_LIMITS.outputBytes,'PNG not downsized');
      check(!('poster' in staged) && !(staged.blob instanceof File),'Stored a redundant poster or source file');
      const store = await window.storage.openWorkoutStore();
      const saved = await store.createExercise('offline-photo',{name:'Offline photo',category:'Push'},[staged]);
      const asset = await store.readMediaAsset(staged.key);
      check(saved.status === 'saved' && asset.blob.size === staged.blob.size,'Offline storage did not accept prepared bytes');
      const decoded = await createImageBitmap(asset.blob);
      try {check(decoded.width === 1600 && decoded.height === 800,'Stored JPEG did not decode');} finally {decoded.close();}
      const storedBytes = new Uint8Array(await staged.blob.arrayBuffer());
      check(new Uint8Array(await asset.blob.arrayBuffer()).every((v,i)=>v === storedBytes[i]),'Storage changed bytes');

      const jpeg = await fixture(80,40,'image/jpeg');
      const comment = new TextEncoder().encode('PRIVATE_FIXTURE_METADATA');
      const exif = new Uint8Array([
        255,225,0,34,69,120,105,102,0,0, // APP1 Exif, little-endian TIFF
        73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0,
      ]);
      const oriented = new Blob([jpeg.slice(0,2),exif,new Uint8Array([255,254,0,comment.length+2]),comment,jpeg.slice(2)]);
      const portrait = await prepareSetupPhoto(oriented);
      check(portrait.width === 40 && portrait.height === 80,'EXIF rotation did not become pixel geometry');
      const portraitBytes = new Uint8Array(await portrait.blob.arrayBuffer());
      for (let p = 2; portraitBytes[p+1] !== 0xda;) {
        const marker = portraitBytes[p+1];
        check(portraitBytes[p] === 255 && marker < 0xe0,'JPEG retained a metadata marker');
        p += 2 + portraitBytes[p+2]*256 + portraitBytes[p+3];
      }
      check(!new TextDecoder().decode(portraitBytes).includes('PRIVATE_FIXTURE_METADATA'),'Source comment survived');
      const pixels = await createImageBitmap(portrait.blob);
      try {
        canvas.width = 40; canvas.height = 80;
        paint.drawImage(pixels,0,0);
        const red = paint.getImageData(20,10,1,1).data;
        const blue = paint.getImageData(20,70,1,1).data;
        check(red[0] > 180 && red[2] < 50 && blue[0] < 50 && blue[2] > 180,'EXIF orientation incorrectly placed pixels');
      } finally {pixels.close();}

      const nativeDecode = window.createImageBitmap;
      let decodeCalls = 0;
      window.createImageBitmap = (...args) => {decodeCalls++; return nativeDecode(...args);};
      const overPng = async (width,height) => {
        const bytes = await png.arrayBuffer();
        const view = new DataView(bytes);
        view.setUint32(16,width); view.setUint32(20,height);
        return new Blob([bytes]);
      };
      try {
        await reject(prepareSetupPhoto(new Blob(['<svg/>'],{type:'image/png'})),'unsupported');
        await reject(prepareSetupPhoto(new Blob(['GIF89a'],{type:'image/jpeg'})),'unsupported');
        await reject(prepareSetupPhoto(jpeg.slice(0,-2)),'malformed');
        await reject(prepareSetupPhoto(new Blob([new Uint8Array(PHOTO_LIMITS.sourceBytes+1)])),'source-limit');
        await reject(prepareSetupPhoto(await overPng(8193,1)),'source-limit');
        await reject(prepareSetupPhoto(await overPng(4001,4000)),'source-limit');
        const bigJpeg = new Uint8Array(await jpeg.arrayBuffer());
        const sof = bigJpeg.findIndex((value,i)=>value === 255 && bigJpeg[i+1] === 192);
        check(sof > 0,'JPEG fixture has no baseline frame');
        new DataView(bigJpeg.buffer).setUint16(sof+7,8193);
        await reject(prepareSetupPhoto(new Blob([bigJpeg])),'source-limit');
        const pngWithChunk = tag => new Blob([png.slice(0,33),Uint8Array.of(0,0,0,0,...new TextEncoder().encode(tag),0,0,0,0),png.slice(33)]);
        await reject(prepareSetupPhoto(pngWithChunk('acTL')),'unsupported');
        await reject(prepareSetupPhoto(pngWithChunk('eXIf')),'unsupported');
        const pre = new AbortController(); pre.abort();
        await reject(prepareSetupPhoto(png,{signal:pre.signal}),'cancelled');
        check(decodeCalls === 0,'Input gate did not reject before native decode');
        const damaged = new Uint8Array(await png.arrayBuffer());
        const header = damaged.findIndex((value,i)=>value === 73 && damaged[i+1] === 68 && damaged[i+2] === 65 && damaged[i+3] === 84);
        check(header > 0,'PNG fixture has no IDAT');
        damaged[header+4] = 0; // invalid zlib header, while chunk framing remains intact
        await reject(prepareSetupPhoto(new Blob([damaged])),'malformed');
        check(decodeCalls === 1,'Damaged compressed payload was not checked by native decoder');
      } finally {window.createImageBitmap = nativeDecode;}

      let releaseDecode, reportBitmap, lateBitmap;
      const decodeGate = new Promise(resolve=>{releaseDecode = resolve;});
      const insideDecode = new Promise(resolve=>{reportBitmap = resolve;});
      window.createImageBitmap = async (...args) => {
        lateBitmap = await nativeDecode(...args);
        reportBitmap(lateBitmap);
        await decodeGate;
        return lateBitmap;
      };
      const decodeController = new AbortController();
      try {
        const cancelled = reject(prepareSetupPhoto(jpeg,{signal:decodeController.signal}),'cancelled');
        check((await Promise.race([insideDecode,cancelled]))?.width === 80,'Did not hold a real source bitmap');
        decodeController.abort();
        await cancelled;
        await reject(prepareSetupPhoto(jpeg),'busy');
      } finally {releaseDecode(); window.createImageBitmap = nativeDecode;}
      await new Promise(resolve=>setTimeout(resolve,0));
      check(lateBitmap.width === 0,'Late bitmap was not closed');

      const nativeEncode = HTMLCanvasElement.prototype.toBlob;
      let release, entered, encoderCanvas;
      const insideEncode = new Promise(resolve=>{entered = resolve;});
      const encodeGate = new Promise(resolve=>{release = resolve;});
      HTMLCanvasElement.prototype.toBlob = function (callback,...args) {
        encoderCanvas = this;
        nativeEncode.call(this,encoded=>{
          entered(encoded);
          encodeGate.then(()=>callback(encoded));
        },...args);
      };
      const controller = new AbortController();
      try {
        const cancelled = reject(prepareSetupPhoto(jpeg,{signal:controller.signal}),'cancelled');
        check((await Promise.race([insideEncode,cancelled]))?.type === 'image/jpeg','Did not hold actual encoded output');
        controller.abort();
        await cancelled;
        await reject(prepareSetupPhoto(jpeg),'busy');
      } finally {release(); HTMLCanvasElement.prototype.toBlob = nativeEncode;}
      await new Promise(resolve=>setTimeout(resolve,0));
      check(encoderCanvas.width === 0 && encoderCanvas.height === 0,'Canvas was not released after late output');
      check((await prepareSetupPhoto(jpeg)).key !== portrait.key,'Cancelled operation prevented retry or key was reused');

      try {
        HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob(['not JPEG'],{type:'image/jpeg'}));
        await reject(prepareSetupPhoto(jpeg),'codec-unavailable');
        HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob([new Uint8Array(PHOTO_LIMITS.outputBytes+1)],{type:'image/jpeg'}));
        await reject(prepareSetupPhoto(jpeg),'output-limit');
      } finally {HTMLCanvasElement.prototype.toBlob = nativeEncode;}
    });
    require('node:assert/strict').deepEqual(requests,['/uncached']);
    console.log(`Offline photo preparation + storage passed (Chrome ${browser.version()})`);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error); process.exitCode=1;});
