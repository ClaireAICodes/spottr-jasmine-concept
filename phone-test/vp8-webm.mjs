// Narrow WebM profile for local setup clips, not a general Matroska demuxer.
// Walk element boundaries, never search for apparent track IDs inside bytes.
export class ClipContainerError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new ClipContainerError(code); };
const malformed = () => fail('malformed');
const unsupported = () => fail('unsupported');
const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, INFO = 0x1549a966;
const TRACKS = 0x1654ae6b, ENTRY = 0xae, VIDEO = 0xe0, CLUSTER = 0x1f43b675, BLOCK = 0xa3;
const VOID = 0xec, CRC = 0xbf;
const isAscii = (bytes,value)=>bytes?.length === value.length && bytes.every((byte,i)=>byte === value.charCodeAt(i));

function reader(bytes, check) {
  let count = 0;
  function vint(offset, end, id) {
    if (offset >= end || !bytes[offset]) malformed();
    let marker = 128, width = 1;
    while (!(bytes[offset] & marker)) { marker >>= 1; width++; }
    if (offset + width > end || (id && width > 4)) malformed();
    let value = id ? bytes[offset] : bytes[offset] & (marker - 1);
    let unknown = !id && value === marker - 1;
    for (let i = 1; i < width; i++) {
      const next = bytes[offset+i];
      value = value * 256 + next;
      unknown &&= next === 255;
    }
    if (!unknown && !Number.isSafeInteger(value)) malformed();
    return {width,value,unknown};
  }
  function* elements(start, end, unknownSegment = false) {
    for (let p = start; p < end;) {
      if (++count > 4096) fail('source-limit');
      check();
      const id = vint(p,end,true);
      const size = vint(p+id.width,end,false);
      const from = p + id.width + size.width;
      if (size.unknown && !(unknownSegment && id.value === SEGMENT)) unsupported();
      const to = size.unknown ? end : from + size.value;
      if (to > end) malformed();
      p = to;
      if (id.value !== VOID && id.value !== CRC) yield {id:id.value,from,to};
    }
  }
  return {elements, payload:e=>bytes.subarray(e.from,e.to)};
}

function uint(bytes) {
  if (!bytes?.length || bytes.length > 6) malformed();
  return bytes.reduce((value,next)=>value*256+next,0);
}

function float(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (bytes.length === 4) return view.getFloat32(0);
  if (bytes.length === 8) return view.getFloat64(0);
  malformed();
}

// VP8 key frames carry their own geometry. Check every one before native decode;
// interframes cannot change coded dimensions. No scaling or invisible frames.
function verifyVp8(data, key, width, height) {
  if (data.length < (key ? 10 : 3)) malformed();
  const tag = data[0] | (data[1]<<8) | (data[2]<<16);
  if (!!(tag & 1) === key || (tag >>> 5) > data.length - (key ? 10 : 3)) malformed();
  if (!(tag & 16) || ((tag>>>1)&7) > 3) unsupported();
  if (!key) return;
  if (data[3] !== 0x9d || data[4] !== 1 || data[5] !== 0x2a) malformed();
  if ((data[6] | (data[7]<<8)) !== width || (data[8] | (data[9]<<8)) !== height) malformed();
}

export function inspectWebm(bytes, limits, check) {
  if (bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) unsupported();
  const {elements,payload} = reader(bytes,check);
  const children = e => elements(e.from,e.to);
  function fields(element, allowed) {
    const result = new Map();
    for (const e of children(element)) {
      if (!allowed.includes(e.id)) unsupported();
      if (result.has(e.id)) malformed();
      result.set(e.id,payload(e));
    }
    return result;
  }
  const [header,segment,extra] = elements(0,bytes.length,true);
  if (header?.id !== EBML || segment?.id !== SEGMENT || extra) malformed();
  const h = fields(header,[0x4286,0x42f7,0x42f2,0x42f3,0x4282,0x4287,0x4285]);
  if (!isAscii(h.get(0x4282),'webm') || uint(h.get(0x4285)) > 2) unsupported();
  let info, tracks;
  const clusters = [];
  for (const e of children(segment)) {
    switch (e.id) {
      case INFO: if (info) malformed(); info = e; break;
      case TRACKS: if (tracks) fail('audio-unsupported'); tracks = e; break;
      case CLUSTER: clusters.push(e); break;
      // Bounded opaque metadata/indexes are never forwarded to any decoder.
      case 0x114d9b74: case 0x1c53bb6b: case 0x1254c367: break;
      default: unsupported();
    }
  }
  if (!tracks || !info || !clusters.length) malformed();
  const entries = [...children(tracks)];
  // Fail closed before decoding any payload, including unknown/multiple tracks.
  if (entries.length !== 1 || entries[0].id !== ENTRY) fail('audio-unsupported');
  const entry = [...children(entries[0])];
  const types = entry.filter(e=>e.id === 0x83);
  if (types.length !== 1 || uint(payload(types[0])) !== 1 || entry.some(e=>e.id === 0xe1)) fail('audio-unsupported');
  const track = fields(entries[0],[0xd7,0x73c5,0x83,0x86,0xe0,0x9c,0x88,0xb9,0x23e383,0x536e,0x22b59c,0x55ee]);
  // Chromium may advertise a block-addition ID even on a stream of plain
  // SimpleBlocks; actual additions/BlockGroups are never accepted.
  if (track.has(0x55ee) && uint(track.get(0x55ee)) > 1) unsupported();
  if (uint(track.get(0xd7)) !== 1 || !isAscii(track.get(0x86),'V_VP8')) unsupported();
  const geometry = entry.find(e=>e.id === VIDEO);
  if (!geometry) malformed();
  // The allowlist excludes crop, rotation, alpha and other presentation transforms.
  const dims = fields(geometry,[0xb0,0xba,0x53b8,0x53c0,0x55b0]);
  if (dims.has(0x53b8) && uint(dims.get(0x53b8)) !== 0) unsupported();
  // AlphaMode may advertise the optional addition; SimpleBlocks cannot carry it.
  if (dims.has(0x53c0) && uint(dims.get(0x53c0)) > 1) unsupported();
  let colorSpace;
  const color = [...children(geometry)].find(e=>e.id === 0x55b0);
  if (color) {
    const c = fields(color,[0x55b1,0x55b9,0x55ba,0x55bb]);
    // Only the standard BT.709 limited SDR profile, or no color tag.
    if (c.size !== 4 || [0x55b1,0x55b9,0x55ba,0x55bb].some(id=>!c.has(id) || uint(c.get(id)) !== 1)) unsupported();
    colorSpace = {matrix:'bt709',fullRange:false,transfer:'bt709',primaries:'bt709'};
  }
  const width = uint(dims.get(0xb0)), height = uint(dims.get(0xba));
  if (!width || !height) malformed();
  if (Math.max(width,height) > limits.sourceEdge || width*height > limits.sourcePixels) fail('source-limit');
  const metadata = fields(info,[0x2ad7b1,0x4489,0x4d80,0x5741,0x7ba9,0x4461,0x73a4]);
  if (metadata.has(0x2ad7b1) && uint(metadata.get(0x2ad7b1)) !== 1_000_000) unsupported();
  const declared = metadata.has(0x4489) ? float(metadata.get(0x4489)) : undefined;
  if (declared !== undefined && (!Number.isFinite(declared) || declared <= 0)) malformed();
  if (declared > limits.durationMs) fail('source-limit');
  const frames = [];
  let last = -1, start;
  for (const cluster of clusters) {
    let base;
    for (const e of children(cluster)) {
      const data = payload(e);
      if (e.id === 0xe7 && base === undefined && data.length <= 6) { base = uint(data); continue; }
      if (e.id !== BLOCK || base === undefined) unsupported();
      if (data.length < 7) malformed();
      if (data[0] !== 0x81) fail('audio-unsupported');
      if (data[3] & 0x7f) unsupported(); // no lacing, invisibility, discard flags or reserved bits
      const at = base + ((data[1]<<24 | data[2]<<16)>>16);
      if (at < 0 || at > limits.durationMs || (last >= 0 && at-last < limits.minFrameGapMs)) fail('source-limit');
      const key = !!(data[3]&128);
      if (!frames.length && !key) malformed();
      verifyVp8(data.subarray(4),key,width,height);
      start ??= at;
      frames.push({at:at-start,key,data:data.subarray(4)});
      if (frames.length > limits.frames || width*height*frames.length > limits.sourcePixelFrames) fail('source-limit');
      last = at;
    }
  }
  if (frames.length < 2) unsupported();
  const end = frames.at(-1).at;
  const tail = Math.min(100, end - frames.at(-2).at);
  // Live MediaRecorder files often omit Duration. Keep the actual frame times
  // and infer only the last frame's hold from its predecessor, capped at 100 ms.
  if (declared !== undefined && (declared <= end || declared > end+250)) malformed();
  const duration = declared ?? end+tail;
  if (duration > limits.durationMs) fail('source-limit');
  return {width,height,colorSpace,duration,frames};
}

const uintBytes = value => {
  const result = [];
  do { result.unshift(value%256); value = Math.floor(value/256); } while (value);
  return Uint8Array.from(result);
};
const element = (id,...parts) => {
  const bytes = parts.reduce((n,p)=>n+p.length,0);
  let width = 1;
  while (bytes >= 2**(7*width)-1) width++;
  const size = uintBytes(bytes+2**(7*width));
  const tag = uintBytes(id);
  // Reserve the full size width even when the marker spans multiple bytes.
  const result = new Uint8Array(tag.length+width+bytes);
  result.set(tag); result.set(size,tag.length+width-size.length);
  let offset = tag.length+width;
  for (const part of parts) {result.set(part,offset); offset += part.length;}
  return result;
};
const number = (id,value)=>element(id,uintBytes(value));
const string = (id,value)=>element(id,new TextEncoder().encode(value));

export function muxWebm({width,height,duration,frames}) {
  const header = element(EBML,number(0x4286,1),number(0x42f7,1),number(0x42f2,4),number(0x42f3,8),
    string(0x4282,'webm'),number(0x4287,2),number(0x4285,2));
  const length = new Uint8Array(8);
  new DataView(length.buffer).setFloat64(0,duration);
  const info = element(INFO,number(0x2ad7b1,1_000_000),element(0x4489,length),string(0x4d80,'Spottr'),string(0x5741,'Spottr'));
  const tracks = element(TRACKS,element(ENTRY,number(0xd7,1),number(0x73c5,1),number(0x83,1),string(0x86,'V_VP8'),
    number(0x9c,0),element(VIDEO,number(0xb0,width),number(0xba,height))));
  const cluster = element(CLUSTER,number(0xe7,0),...frames.map(({at,key,data})=>
    element(BLOCK,Uint8Array.of(0x81,at>>8,at&255,key?128:0),data)));
  return new Blob([header,element(SEGMENT,info,tracks,cluster)],{type:'video/webm'});
}
