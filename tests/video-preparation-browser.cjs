// Real codecs, playback and prepared storage, with the browser offline.
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const modules = new Set(['video-preparation.mjs','vp8-webm.mjs','save.mjs','workout.mjs','template.mjs','exercise.mjs']);
const server = createServer((req,res) => {
  const name = req.url.slice(1);
  if (!name) return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Offline clip preparation</title>');
  if (!modules.has(name)) return res.writeHead(404).end();
  try {const bytes = readFileSync(join(__dirname,'..',name)); res.writeHead(200,{'Content-Type':'text/javascript'}).end(bytes);}
  catch {res.writeHead(404).end();}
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
      window.clips = await import('./video-preparation.mjs');
      window.storage = await import('./save.mjs');
    });
    const requests = [];
    await context.route('**/*',route => {requests.push(new URL(route.request().url()).pathname); return route.abort();});
    await context.setOffline(true);
    const receipt = await page.evaluate(async () => {
      const {prepareSetupVideo,VideoPreparationError,VIDEO_LIMITS} = window.clips;
      const check = (value,message) => {if (!value) throw new Error(message);};
      const reject = async (job,code) => {
        try {await job;} catch (error) {
          check(error instanceof VideoPreparationError && error.code === code,`Expected ${code}, received ${error.code}: ${error}`);
          return;
        }
        throw new Error(`Expected ${code} rejection`);
      };
      check(await fetch('/uncached').then(()=>false,()=>true),'Network not blocked');
      async function fixture(withAudio = false) {
        const canvas = document.createElement('canvas');
        canvas.width = 960; canvas.height = 540;
        const ctx = canvas.getContext('2d',{alpha:false});
        const stream = canvas.captureStream(15);
        let audio, oscillator;
        try {
          // Deliberately silent fixture; the audio variant has a real Opus
          // track carrying silence, which must still be rejected by policy.
          if (withAudio) {
            audio = new AudioContext();
            const destination = audio.createMediaStreamDestination();
            const zero = audio.createGain(); zero.gain.value = 0;
            oscillator = audio.createOscillator();
            oscillator.connect(zero).connect(destination); oscillator.start();
            await audio.resume();
            for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
          }
          const mimeType = withAudio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8';
          const recorder = new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4_000_000});
          const chunks = [];
          recorder.ondataavailable = e => chunks.push(e.data);
          const stopped = new Promise((resolve,reject) => {recorder.onstop = resolve; recorder.onerror = reject;});
          recorder.start();
          for (let i = 0; i < 15; i++) {
            ctx.fillStyle = '#e00000'; ctx.fillRect(0,0,480,540);
            ctx.fillStyle = '#0030e0'; ctx.fillRect(480,0,480,540);
            for (let j = 0; j < 72; j++) {
              ctx.fillStyle = j%2 ? '#ffee00' : '#003300';
              ctx.fillRect(40+j*12,100+(j*17+i*13)%280,11,60);
            }
            ctx.fillStyle = 'white'; ctx.fillRect(i*48,220,80,100);
            await new Promise(resolve=>setTimeout(resolve,70));
          }
          recorder.stop(); await stopped;
          return new File(chunks,'PRIVATE_SOURCE_FILENAME.webm',{type:mimeType});
        } finally {
          for (const track of stream.getTracks()) track.stop();
          oscillator?.stop(); await audio?.close();
        }
      }
      const source = await fixture();
      const marker = new TextEncoder().encode('PRIVATE_SOURCE_METADATA');
      const tagged = new File([source,Uint8Array.of(0xec,0x80+marker.length),marker],source.name,{type:'video/mp4'});
      const staged = await prepareSetupVideo(tagged);
      check(Object.isFrozen(staged) && staged.kind === 'video' && staged.blob.type === 'video/webm','Not a prepared immutable video');
      check(staged.width === 640 && staged.height === 360 && staged.durationMs >= 800 && staged.durationMs <= 1800,'Incorrect actual video geometry/duration');
      check(staged.blob.size <= VIDEO_LIMITS.outputBytes && staged.poster.size <= VIDEO_LIMITS.posterBytes,'Output limits exceeded');
      check(staged.blob.size < source.size,'Geometric fixture did not compress');
      check(!(staged.blob instanceof File) && !(staged.poster instanceof File),'Leaked source File');
      const store = await window.storage.openWorkoutStore();
      const saved = await store.createExercise('offline-video',{name:'Offline clip',category:'Push'},[staged]);
      check(saved.status === 'saved','Offline storage rejected prepared attachment');
      const asset = await store.readMediaAsset(staged.key);
      for (const field of ['blob','poster']) {
        const expected = new Uint8Array(await staged[field].arrayBuffer());
        const actual = new Uint8Array(await asset[field].arrayBuffer());
        check(expected.length === actual.length && actual.every((byte,i)=>byte === expected[i]),`Storage changed ${field} bytes`);
        check(!new TextDecoder().decode(actual).includes('PRIVATE_SOURCE_'),'Source filename or metadata leaked');
      }
      const poster = await createImageBitmap(asset.poster);
      try {check(poster.width === 240 && poster.height === 135,'Poster geometry mismatch');} finally {poster.close();}
      const player = document.createElement('video');
      const url = URL.createObjectURL(asset.blob);
      try {
        player.muted = true;
        player.src = url;
        await player.play();
        await new Promise((resolve,reject)=>{
          const timer = setTimeout(()=>reject(new Error('Playback did not end')),4000);
          player.addEventListener('ended',()=>{clearTimeout(timer); resolve();},{once:true});
        });
        check(player.videoWidth === 640 && player.videoHeight === 360 && Math.abs(player.duration*1000-staged.durationMs) <= 1,'Stored playback metadata mismatch');
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
        const ctx = canvas.getContext('2d'); ctx.drawImage(player,0,0);
        const left = ctx.getImageData(20,20,1,1).data, right = ctx.getImageData(600,20,1,1).data;
        check(left[0] > 150 && left[2] < 60 && right[0] < 60 && right[2] > 150,'Encoded content did not decode as fixture');
      } finally {player.pause(); player.removeAttribute('src'); player.load(); URL.revokeObjectURL(url);}
      await reject(prepareSetupVideo(new Blob(['fake'],{type:'video/webm'})),'unsupported');
      await reject(prepareSetupVideo(source.slice(0,-2)),'malformed');
      await reject(prepareSetupVideo(new Blob([new Uint8Array(VIDEO_LIMITS.sourceBytes+1)])),'source-limit');
      await reject(prepareSetupVideo(await fixture(true)),'audio-unsupported');
      const pre = new AbortController(); pre.abort();
      await reject(prepareSetupVideo(source,{signal:pre.signal}),'cancelled');

      const raw = new Uint8Array(await source.arrayBuffer());
      function modifiedWidth() {
        const width = raw.findIndex((v,i)=>v === 0xb0 && raw[i+1] === 0x82 && raw[i+2] === 3 && raw[i+3] === 192);
        check(width >= 0,'Fixture does not declare 960px WebM width');
        const copy = raw.slice(); copy[width+2] = 5; copy[width+3] = 1; // 1281px
        return new Blob([copy]);
      }
      function modifiedTime() {
        // VP8 key-frame sync bytes and coded 960x540 geometry, preceded by
        // the key-frame tag and by the SimpleBlock's track/time/flag bytes.
        const sync = raw.findIndex((v,i)=>i >= 7 && v === 0x9d && raw[i+1] === 1 && raw[i+2] === 0x2a &&
          raw[i+3] === 192 && raw[i+4] === 3 && raw[i+5] === 28 && raw[i+6] === 2 && raw[i-7] === 0x81 && raw[i-4] === 0x80);
        check(sync >= 7,'Fixture does not contain a 960x540 VP8 SimpleBlock key frame');
        const copy = raw.slice(); copy[sync-6] = 0x20; copy[sync-5] = 0; // 8192 ms
        return new Blob([copy]);
      }
      const nativeProbe = VideoDecoder.isConfigSupported;
      let probes = 0;
      VideoDecoder.isConfigSupported = async () => {probes++; return {supported:false};};
      try {
        await reject(prepareSetupVideo(modifiedWidth()),'source-limit');
        await reject(prepareSetupVideo(modifiedTime()),'source-limit');
        check(probes === 0,'Declared dimensions and timeline were not checked before native codec probe');
        await reject(prepareSetupVideo(source),'codec-unavailable');
        check(probes === 1,'Did not test runtime codec support');
      } finally {VideoDecoder.isConfigSupported = nativeProbe;}

      const nativeToBlob = HTMLCanvasElement.prototype.toBlob;
      try {
        HTMLCanvasElement.prototype.toBlob = cb=>cb(new Blob([new Uint8Array(VIDEO_LIMITS.posterBytes+1)],{type:'image/png'}));
        await reject(prepareSetupVideo(source),'output-limit');
        HTMLCanvasElement.prototype.toBlob = cb=>cb(new Blob(['not an image'],{type:'image/png'}));
        await reject(prepareSetupVideo(source),'codec-unavailable');
      } finally {HTMLCanvasElement.prototype.toBlob = nativeToBlob;}

      // Intercept only the browser callback to hold a real decode after it has
      // produced a frame. Cancel, verify both codecs close, deliver the late
      // frame, and verify it closes too rather than becoming a prepared result.
      const NativeDecoder = window.VideoDecoder, NativeEncoder = window.VideoEncoder;
      let decoder, encoder, reportFrame;
      const insideDecode = new Promise(resolve=>{reportFrame = resolve;});
      window.VideoDecoder = class extends NativeDecoder {
        constructor(options) {
          super({...options,output:frame=>reportFrame({frame,deliver:()=>options.output(frame)})});
          decoder = this;
        }
      };
      window.VideoEncoder = class extends NativeEncoder {
        constructor(options) {super(options); encoder = this;}
      };
      const decodeController = new AbortController();
      let held;
      try {
        const cancelled = reject(prepareSetupVideo(source,{signal:decodeController.signal}),'cancelled');
        held = await Promise.race([insideDecode,cancelled]);
        check(held?.frame.codedWidth === 960,'Did not hold a real decoded frame');
        decodeController.abort(); await cancelled;
        await new Promise(resolve=>setTimeout(resolve,0));
        check(decoder.state === 'closed' && encoder.state === 'closed','Codec leaked after active cancellation');
        held.deliver();
        check(held.frame.codedWidth === 0,'Late decoded frame was not closed');
      } finally {
        decodeController.abort(); held?.frame.close();
        window.VideoDecoder = NativeDecoder; window.VideoEncoder = NativeEncoder;
      }

      const nativeCreate = URL.createObjectURL, nativeRevoke = URL.revokeObjectURL;
      const urls = new Set();
      let playerUnderTest, abortOnSeek = true;
      const controller = new AbortController();
      const seek = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
      URL.createObjectURL = value=>{const objectURL = nativeCreate(value); urls.add(objectURL); return objectURL;};
      URL.revokeObjectURL = value=>{urls.delete(value); nativeRevoke(value);};
      Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{...seek,set(value){
        playerUnderTest = this;
        seek.set.call(this,value);
        if (abortOnSeek) controller.abort();
      }});
      try {
        await reject(prepareSetupVideo(source,{signal:controller.signal}),'cancelled');
        await new Promise(resolve=>setTimeout(resolve,0));
        check(playerUnderTest && !playerUnderTest.hasAttribute('src') && playerUnderTest.paused && !urls.size,'Playback URL or decoder leaked after cancellation');
        abortOnSeek = false;
        check((await prepareSetupVideo(source)).key !== staged.key,'Cancellation prevented retry or reused a key');
        check(!playerUnderTest.hasAttribute('src') && !urls.size,'Playback URL leaked after success');
      } finally {
        controller.abort(); Object.defineProperty(HTMLMediaElement.prototype,'currentTime',seek);
        for (const objectURL of urls) nativeRevoke(objectURL);
        URL.createObjectURL = nativeCreate; URL.revokeObjectURL = nativeRevoke;
      }

      window.VideoEncoder = class extends NativeEncoder {
        constructor(options) {
          super({...options,output:()=>options.output({byteLength:VIDEO_LIMITS.outputBytes+1})});
        }
      };
      try {await reject(prepareSetupVideo(source),'output-limit');}
      finally {window.VideoEncoder = NativeEncoder;}

      const nativeBitmap = window.createImageBitmap, nativeTimeout = window.setTimeout;
      let expire, gotBitmap, releaseBitmap, lateBitmap;
      const insideBitmap = new Promise(resolve=>{gotBitmap = resolve;});
      const keepBitmap = new Promise(resolve=>{releaseBitmap = resolve;});
      window.setTimeout = (callback,ms,...args) => {
        if (ms === VIDEO_LIMITS.timeMs) expire = callback;
        return nativeTimeout(callback,ms,...args);
      };
      window.createImageBitmap = async (...args)=>{
        lateBitmap = await nativeBitmap(...args); gotBitmap(lateBitmap);
        await keepBitmap; return lateBitmap;
      };
      try {
        const timedOut = reject(prepareSetupVideo(source),'timeout');
        check((await Promise.race([insideBitmap,timedOut]))?.width === 240,'Did not hold a real poster bitmap');
        expire(); await timedOut;
        await reject(prepareSetupVideo(source),'busy');
      } finally {
        releaseBitmap(); window.createImageBitmap = nativeBitmap; window.setTimeout = nativeTimeout;
      }
      await new Promise(resolve=>setTimeout(resolve,0));
      check(lateBitmap.width === 0,'Late poster bitmap leaked after deadline');
      return {inputBytes:source.size,videoBytes:staged.blob.size,posterBytes:staged.poster.size,durationMs:staged.durationMs,width:staged.width,height:staged.height};
    });
    assert.deepEqual(requests,['/uncached']);
    console.log(`Offline clip preparation + storage passed (Chrome ${browser.version()})`,receipt);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error); process.exitCode=1;});
