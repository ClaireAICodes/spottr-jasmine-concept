// Local photo codec. No storage, network, object URLs, or editor state.
export const PHOTO_LIMITS = Object.freeze({
  sourceBytes: 12 * 1024 * 1024,
  sourceEdge: 8192,
  sourcePixels: 16_000_000,
  outputEdge: 1600,
  outputBytes: 1024 * 1024,
  timeMs: 15_000,
});

const messages = {
  unsupported: 'Choose a supported JPEG or still PNG photo.',
  malformed: 'This photo could not be read.',
  'source-limit': 'Choose a smaller source photo.',
  'output-limit': 'Still too large after compression. Choose a smaller photo.',
  'codec-unavailable': 'This device could not compress this photo.',
  cancelled: 'Photo preparation cancelled.',
  busy: 'Another photo is still being processed.',
  timeout: 'Photo preparation took too long. Try a smaller photo.',
};

export class PhotoPreparationError extends Error {
  constructor(code) {
    super(messages[code]);
    this.name = 'PhotoPreparationError';
    this.code = code;
  }
}

function fail(code) { throw new PhotoPreparationError(code); }
function requireFormat(ok) { if (!ok) fail('malformed'); }
function sourceDimensions(width,height) {
  requireFormat(width > 0 && height > 0);
  if (Math.max(width,height) > PHOTO_LIMITS.sourceEdge || width * height > PHOTO_LIMITS.sourcePixels) fail('source-limit');
}

const PNG = [137,80,78,71,13,10,26,10];

// Backup uses the same bounded container checks before invoking native decode.
export function inspectBackupImage(bytes, type) {
  if (type==='image/jpeg') return inspectJpeg(bytes);
  requireFormat(type==='image/png' && bytes.length>=33 && PNG.every((byte,i)=>bytes[i]===byte));
  return inspectPng(bytes);
}
const pngCritical = new Set(['IHDR','PLTE','IDAT','IEND']);
const pngKeep = new Set([...pngCritical,'tRNS','sRGB','gAMA','cHRM']);
function inspectPng(bytes) {
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16), height = view.getUint32(20);
  const parts = [bytes.subarray(0,8)];
  let idat = false, count = 0;
  for (let p = 8; p + 12 <= bytes.length;) {
    if (++count > 4096) fail('source-limit');
    const size = view.getUint32(p), end = p + size + 12;
    requireFormat(end <= bytes.length);
    const tag = String.fromCharCode(...bytes.subarray(p+4,p+8));
    requireFormat(/^[A-Za-z]{4}$/.test(tag));
    if (p === 8) {
      requireFormat(tag === 'IHDR' && size === 13);
      sourceDimensions(width,height);
    } else requireFormat(tag !== 'IHDR');
    // Do not silently pick an animation frame or ignore PNG orientation.
    if (['acTL','fcTL','fdAT','eXIf'].includes(tag)) fail('unsupported');
    if (!(bytes[p+4] & 32) && !pngCritical.has(tag)) fail('unsupported');
    if (pngKeep.has(tag)) parts.push(bytes.subarray(p,end));
    if (tag === 'IDAT') idat = true;
    if (tag === 'IEND') {
      requireFormat(idat && size === 0 && end === bytes.length);
      // Omit arbitrary ancillary data before invoking the native decoder.
      return {width,height,mime:'image/png',parts};
    }
    p = end;
  }
  fail('malformed');
}

// Walk markers, including between progressive scans. Stuffed bytes and restart
// markers belong to entropy data, not the marker stream. Reject DNL and other
// unsupported coding processes so a later marker cannot override the size gate.
function inspectJpeg(bytes, output = false) {
  requireFormat(bytes[0] === 255 && bytes[1] === 216);
  const parts = output ? [bytes.subarray(0,2)] : undefined;
  const lengthAt = p => bytes[p] * 256 + bytes[p+1];
  let width, height, scans = 0, count = 0;
  for (let p = 2; p < bytes.length;) {
    if (++count > 4096) fail('source-limit');
    const start = p;
    requireFormat(bytes[p++] === 255);
    while (bytes[p] === 255) p++;
    const marker = bytes[p++];
    if (marker === 0xd9) {
      requireFormat(scans > 0 && p === bytes.length);
      parts?.push(bytes.subarray(start,p));
      return {width,height,mime:'image/jpeg',parts};
    }
    const length = lengthAt(p), end = p + length;
    requireFormat(length >= 2 && end <= bytes.length);
    const metadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (marker === 0xc0 || marker === 0xc2) {
      requireFormat(!width && length >= 8);
      if (bytes[p+2] !== 8) fail('unsupported');
      height = lengthAt(p+3); width = lengthAt(p+5);
      sourceDimensions(width,height);
    } else if (!metadata && ![0xc4,0xdb,0xdd,0xda].includes(marker)) fail('unsupported');
    p = end;
    if (marker === 0xda) {
      requireFormat(width);
      if (++scans > 32) fail('source-limit');
      while (p < bytes.length) {
        if (bytes[p++] !== 255) continue;
        const boundary = p - 1;
        while (bytes[p] === 255) p++;
        const next = bytes[p];
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) {p++; continue;}
        p = boundary;
        break;
      }
    }
    if (!metadata) parts?.push(bytes.subarray(start,p));
  }
  fail('malformed');
}

function inspectSource(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216) return inspectJpeg(bytes);
  if (PNG.every((byte,i)=>bytes[i] === byte)) {
    requireFormat(bytes.length >= 33);
    return inspectPng(bytes);
  }
  fail('unsupported');
}

async function decode(blob, code) {
  try { return await createImageBitmap(blob,{imageOrientation:'from-image'}); }
  catch { fail(code); }
}

async function readSource(source) {
  try { return new Uint8Array(await source.arrayBuffer()); }
  catch { fail('malformed'); }
}

async function decodeSource(source, check) {
  const bytes = await readSource(source);
  check();
  const {mime,parts,width,height} = inspectSource(bytes);
  check();
  const blob = parts ? new Blob(parts,{type:mime}) : source.slice(0,source.size,mime);
  return {bitmap:await decode(blob,'malformed'), mime,width,height};
}

async function run(source, check) {
  let canvas, bitmap;
  try {
    const decoded = await decodeSource(source,check);
    bitmap = decoded.bitmap;
    check();
    const {width:sw,height:sh} = bitmap;
    const {mime,width:rawWidth,height:rawHeight} = decoded;
    const same = sw === rawWidth && sh === rawHeight;
    const swapped = mime === 'image/jpeg' && sw === rawHeight && sh === rawWidth;
    if (!same && !swapped) fail('malformed');
    canvas = document.createElement('canvas');
    const scale = Math.min(1,PHOTO_LIMITS.outputEdge / Math.max(sw,sh));
    const width = canvas.width = Math.max(1,Math.round(sw * scale));
    const height = canvas.height = Math.max(1,Math.round(sh * scale));
    const ctx = canvas.getContext('2d',{alpha:false});
    if (!ctx) fail('codec-unavailable');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,width,height);
    ctx.drawImage(bitmap,0,0,width,height);
    bitmap.close(); bitmap = undefined;
    for (const quality of [0.82,0.65,0.45]) {
      check();
      const encoded = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      check();
      if (!encoded || encoded.type !== 'image/jpeg' || !encoded.size) fail('codec-unavailable');
      if (encoded.size > PHOTO_LIMITS.outputBytes) continue;
      const data = new Uint8Array(await encoded.arrayBuffer());
      check();
      let verified;
      try { verified = inspectJpeg(data,true); }
      catch { fail('codec-unavailable'); }
      if (verified.width !== width || verified.height !== height) fail('codec-unavailable');
      const blob = new Blob(verified.parts,{type:verified.mime});
      bitmap = await decode(blob,'codec-unavailable');
      check();
      if (bitmap.width !== width || bitmap.height !== height) fail('codec-unavailable');
      return Object.freeze({key:crypto.randomUUID(),kind:'photo',width,height,blob});
    }
    fail('output-limit');
  } finally {
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
  }
}

let inFlight = false;

// Abort/timeout rejects the public promise without publishing a late result.
// Native work may be uninterruptible; the slot stays held until cleanup.
export async function prepareSetupPhoto(source,{signal,onDrain} = {}) {
  if (signal?.aborted) fail('cancelled');
  if (!(source instanceof Blob) || !source.size) fail('malformed');
  if (source.size > PHOTO_LIMITS.sourceBytes) fail('source-limit');
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined' || !globalThis.crypto?.randomUUID) fail('codec-unavailable');
  if (inFlight) fail('busy');
  inFlight = true;
  let stopped;
  const deadline = performance.now() + PHOTO_LIMITS.timeMs;
  let rejectStop;
  const stop = new Promise((_,reject)=>{rejectStop = reject;});
  const cancel = code => {
    if (!stopped) {
      stopped = code;
      rejectStop(new PhotoPreparationError(code));
    }
  };
  const onAbort = () => cancel('cancelled');
  signal?.addEventListener('abort',onAbort,{once:true});
  const timer = setTimeout(()=>cancel('timeout'),PHOTO_LIMITS.timeMs);
  const job = run(source,()=>{
    if (performance.now() >= deadline) cancel('timeout');
    if (stopped) fail(stopped);
  }).catch(error=>{
    if (error instanceof PhotoPreparationError) throw error;
    fail('codec-unavailable');
  }).finally(()=>{
    inFlight = false;
    clearTimeout(timer);
    signal?.removeEventListener('abort',onAbort);
  });
  onDrain?.(job.then(()=>{},()=>{}));
  return Promise.race([job,stop]);
}
