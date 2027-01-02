import {ClipContainerError,inspectWebm,muxWebm} from './vp8-webm.mjs';
import {hasMp4Header,inspectMp4} from './avc-mp4.mjs';

export const VIDEO_LIMITS = Object.freeze({
  sourceBytes: 8*1024*1024, sourceEdge: 1280, sourcePixels: 921_600,
  sourcePixelFrames: 120_000_000, durationMs: 8000, frames: 200, minFrameGapMs: 30,
  outputEdge: 640, outputBytes: 1024*1024, posterEdge: 240, posterBytes: 128*1024,
  timeMs: 20_000,
});
const L = VIDEO_LIMITS;
const messages = {
  unsupported: 'Choose a supported silent VP8 WebM or H.264 MP4 clip, or a photo.',
  'audio-unsupported': 'This clip has audio or its track layout cannot be verified as silent.',
  'mp4-audio': 'This video has audio. Choose a silent clip or a photo.',
  'duration-limit': 'Video too long. Choose a clip of 8 seconds or less.',
  malformed: 'This clip is incomplete or could not be decoded.',
  'source-limit': 'Choose a smaller, shorter or lower frame-rate clip.',
  'output-limit': 'Still too large after compression. Choose a smaller clip.',
  'codec-unavailable': 'This device cannot prepare and play this clip format.',
  cancelled: 'Clip preparation cancelled.', busy: 'A clip is already being prepared.',
  timeout: 'Clip preparation took too long. Try a smaller clip.',
};
export class VideoPreparationError extends Error {
  constructor(code) { super(messages[code]); this.name = 'VideoPreparationError'; this.code = code; }
}
const fail = code => {throw new VideoPreparationError(code);};
const closeCodec = codec => {if (codec && codec.state !== 'closed') codec.close();};

// Only accept bytes that can actually decode, not just an intact container.
export async function decodeBackupClip(clip, externalSignal) {
  const timeout = AbortSignal.timeout(VIDEO_LIMITS.timeMs);
  const signal = externalSignal ? AbortSignal.any([externalSignal,timeout]) : timeout;
  await decodeFrames(clip,{codec:'vp8',codedWidth:clip.width,codedHeight:clip.height},
    {signal,check:()=>signal.throwIfAborted()},'malformed',()=>{});
}

// Only race operations whose late completion does not hand us ownership of a
// native resource. The decoder callback closes any frames it no longer owns.
async function interruptible(promise, signal) {
  let abort;
  const stop = new Promise((_,reject)=>{
    abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort',abort,{once:true});
  });
  try {return await Promise.race([promise,stop]);}
  finally {signal.removeEventListener('abort',abort);}
}

function canvasWithin(sw,sh,edge) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,edge/Math.max(sw,sh));
  canvas.width = Math.max(1,Math.round(sw*scale));
  canvas.height = Math.max(1,Math.round(sh*scale));
  return canvas;
}

// Admitted VP8 and constrained-baseline AVC use ordered visible frames. Wait for
// each output before submitting the next packet: at most one native input and
// one live decoded frame, regardless of the total frame budget.
async function decodeFrames(clip, config, task, code, consume, drain) {
  let pending, failure, decoder;
  const {check,signal} = task;
  try {
    decoder = new VideoDecoder({
      error() {
        failure = new VideoPreparationError(code);
        pending?.reject(failure);
      },
      output(frame) {
        try {
          check();
          const {codedWidth,codedHeight,visibleRect}=frame;
          if (!pending || frame.timestamp !== pending.at*1000 ||
              ![clip.width,clip.avc?.codedWidth].includes(codedWidth) ||
              ![clip.height,clip.avc?.codedHeight].includes(codedHeight) ||
              visibleRect.x || visibleRect.y || visibleRect.width !== clip.width || visibleRect.height !== clip.height ||
              frame.displayWidth !== clip.width || frame.displayHeight !== clip.height) fail(code);
          consume(frame,pending.at);
          pending.resolve();
        } catch (error) {
          failure = error;
          pending?.reject(error);
        } finally {frame.close(); pending = undefined;}
      },
    });
    decoder.configure(config);
    for (const {at,key,data} of clip.frames) {
      if (drain) await drain();
      check();
      if (failure) throw failure;
      const next = new Promise((resolve,reject)=>{pending = {at,resolve,reject};});
      decoder.decode(new EncodedVideoChunk({type:key?'key':'delta',timestamp:at*1000,data}));
      await interruptible(next,signal);
    }
    await interruptible(decoder.flush(),signal);
    if (failure) throw failure;
  } catch (error) {
    check();
    if (error instanceof VideoPreparationError) throw error;
    fail(code);
  } finally {pending = undefined; closeCodec(decoder);}
}

function mediaReady(video,event,start,signal) {
  let ready, failed;
  const promise = new Promise((resolve,reject)=>{
    ready = resolve;
    failed = () => reject(new VideoPreparationError('codec-unavailable'));
    video.addEventListener(event,ready,{once:true});
    video.addEventListener('error',failed,{once:true});
    start();
  });
  return interruptible(promise,signal).finally(()=>{
    video.removeEventListener(event,ready);
    video.removeEventListener('error',failed);
  });
}

async function checkPlayback(blob, clip, video, {signal,check}) {
  const url = URL.createObjectURL(blob);
  try {
    video.preload = 'auto';
    video.muted = true;
    await mediaReady(video,'loadeddata',()=>{video.src = url;},signal);
    check();
    const {duration,videoWidth:width,videoHeight:height} = video;
    if (video.readyState < 2 || width !== clip.width || height !== clip.height || !Number.isFinite(duration) ||
        Math.abs(duration*1000-clip.duration) > 5 || duration*1000 > L.durationMs) fail('codec-unavailable');
    await mediaReady(video,'seeked',()=>{video.currentTime = clip.frames.at(-1).at/1000;},signal);
    check();
    if (video.readyState < 2 || video.error) fail('codec-unavailable');
    return {width,height,durationMs:Math.round(duration*1000)};
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function run(source, task) {
  const {signal,check} = task;
  const bytes = await source.arrayBuffer();
  check();
  const buffer = new Uint8Array(bytes);
  const input = hasMp4Header(buffer) ? inspectMp4(buffer,L,check) : inspectWebm(buffer,L,check);
  if (typeof document === 'undefined' || !globalThis.VideoDecoder?.isConfigSupported ||
      !globalThis.VideoEncoder?.isConfigSupported || typeof createImageBitmap !== 'function' ||
      !globalThis.crypto?.randomUUID) fail('codec-unavailable');
  const player = document.createElement('video');
  if (!player.canPlayType('video/webm; codecs="vp8"')) fail('codec-unavailable');
  const decodeConfig = ({width,height,colorSpace}) => ({codec:'vp8',codedWidth:width,codedHeight:height,
    hardwareAcceleration:'prefer-software',optimizeForLatency:true,...(colorSpace && {colorSpace})});
  const sourceConfig = input.avc ? {
    codec:input.avc.codec,description:input.avc.description,
    codedWidth:input.avc.codedWidth,codedHeight:input.avc.codedHeight,optimizeForLatency:true,
  } : decodeConfig(input);
  if (!(await interruptible(VideoDecoder.isConfigSupported(sourceConfig),signal)).supported) fail('codec-unavailable');

  task.onPhase?.('Preparing silent copy locally…');
  let canvas, posterCanvas, bitmap, encoder;
  try {
    canvas = canvasWithin(input.width,input.height,L.outputEdge);
    const {width,height} = canvas;
    const target = {width,height,duration:input.duration,frames:[]};
    const targetConfig = decodeConfig(target);
    const config = {codec:'vp8',width,height,bitrate:550_000,framerate:30,latencyMode:'realtime',hardwareAcceleration:'prefer-software'};
    if (!(await interruptible(VideoEncoder.isConfigSupported(config),signal)).supported ||
        !(await interruptible(VideoDecoder.isConfigSupported(targetConfig),signal)).supported) fail('codec-unavailable');
    check();
    const ctx = canvas.getContext('2d',{alpha:false});
    if (!ctx) fail('codec-unavailable');
    let outputBytes = 0, encodingError;
    encoder = new VideoEncoder({
      error() { encodingError ??= new VideoPreparationError('codec-unavailable'); },
      output(chunk) {
        if (encodingError) return;
        try {
          check();
          outputBytes += chunk.byteLength;
          if (outputBytes > L.outputBytes) fail('output-limit');
          if (target.frames.length >= input.frames.length || chunk.timestamp !== input.frames[target.frames.length].at*1000) fail('codec-unavailable');
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          target.frames.push({at:chunk.timestamp/1000,key:chunk.type==='key',data});
        } catch (error) {encodingError = error;}
      },
    });
    encoder.configure(config);
    let lastKey = -Infinity, submitted = 0;
    await decodeFrames(input,sourceConfig,task,'malformed',(frame,at)=>{
      if (encodingError) throw encodingError;
      ctx.drawImage(frame,0,0,width,height);
      const scaled = new VideoFrame(canvas,{timestamp:at*1000,alpha:'discard'});
      try {
        const keyFrame = at-lastKey >= 1000;
        encoder.encode(scaled,{keyFrame});
        submitted++;
        if (keyFrame) lastKey = at;
      } finally {scaled.close();}
    },async ()=>{
      if (encodingError) throw encodingError;
      // Bound in-codec and queued frame work; never drop frames to catch up.
      if (submitted-target.frames.length >= 4) {
        try {await interruptible(encoder.flush(),signal);}
        catch {check(); fail('codec-unavailable');}
        if (!encodingError && target.frames.length !== submitted) fail('codec-unavailable');
      }
      if (encodingError) throw encodingError;
    });
    if (encodingError) throw encodingError;
    await interruptible(encoder.flush(),signal);
    if (encodingError) throw encodingError;
    closeCodec(encoder);
    if (target.frames.length !== input.frames.length || !target.frames[0]?.key) fail('codec-unavailable');
    task.onPhase?.('Checking the copy…');
    const blob = muxWebm(target);
    if (blob.size > L.outputBytes) fail('output-limit');
    const encodedBytes = await blob.arrayBuffer();
    check();
    let verified;
    try {verified = inspectWebm(new Uint8Array(encodedBytes),L,check);}
    catch (error) { if (!(error instanceof ClipContainerError)) throw error; fail('codec-unavailable'); }
    if (verified.width !== width || verified.height !== height || verified.duration !== target.duration ||
        verified.frames.length !== input.frames.length) fail('codec-unavailable');
    posterCanvas = canvasWithin(width,height,L.posterEdge);
    const posterContext = posterCanvas.getContext('2d',{alpha:false});
    if (!posterContext) fail('codec-unavailable');
    await decodeFrames(verified,targetConfig,task,'codec-unavailable',(frame,at)=>{
      if (at === 0) posterContext.drawImage(frame,0,0,posterCanvas.width,posterCanvas.height);
    });
    const poster = await interruptible(new Promise(resolve=>posterCanvas.toBlob(resolve,'image/png')),signal);
    check();
    if (!poster?.size || poster.type !== 'image/png') fail('codec-unavailable');
    if (poster.size > L.posterBytes) fail('output-limit');
    // Wait out this ownership-returning operation on cancellation, then close
    // the late bitmap; the public promise has already rejected in that case.
    bitmap = await createImageBitmap(poster);
    check();
    if (bitmap.width !== posterCanvas.width || bitmap.height !== posterCanvas.height) fail('codec-unavailable');
    const geometry = await checkPlayback(blob,verified,player,task);
    check();
    return Object.freeze({key:crypto.randomUUID(),kind:'video',...geometry,blob,poster});
  } finally {
    closeCodec(encoder);
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
    if (posterCanvas) posterCanvas.width = posterCanvas.height = 0;
  }
}

let inFlight = false;
export async function prepareSetupVideo(source,{signal,onDrain,onPhase} = {}) {
  if (signal?.aborted) fail('cancelled');
  if (!(source instanceof Blob) || !source.size) fail('malformed');
  if (source.size > L.sourceBytes) fail('source-limit');
  if (inFlight) fail('busy');
  inFlight = true;
  const controller = new AbortController();
  const deadline = performance.now()+L.timeMs;
  const stop = code => controller.abort(new VideoPreparationError(code));
  const onAbort = () => stop('cancelled');
  signal?.addEventListener('abort',onAbort,{once:true});
  const timer = setTimeout(()=>stop('timeout'),L.timeMs);
  const check = () => {
    if (performance.now() >= deadline) stop('timeout');
    controller.signal.throwIfAborted();
  };
  const job = run(source,{signal:controller.signal,check,onPhase}).catch(error=>{
    check();
    if (error instanceof VideoPreparationError) throw error;
    if (error instanceof ClipContainerError) fail(error.code);
    fail('codec-unavailable');
  }).finally(()=>{
    inFlight = false;
    clearTimeout(timer);
    signal?.removeEventListener('abort',onAbort);
  });
  onDrain?.(job.then(()=>{},()=>{}));
  return interruptible(job,controller.signal);
}
