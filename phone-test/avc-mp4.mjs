import {ClipContainerError} from './vp8-webm.mjs';

const reject = (code='malformed') => {throw new ClipContainerError(code);};
export const hasMp4Header = bytes => bytes.length >= 8 &&
  bytes[4]===102 && bytes[5]===116 && bytes[6]===121 && bytes[7]===112;

// Read only the bounded header prefix needed to admit the configuration and
// slices. Emulation prevention bytes are not part of the RBSP bitstream.
function bits(nal) {
  const rbsp=[];
  let zeros=0, at=0;
  for (let i=1;i<nal.length && rbsp.length<128;i++) {
    const byte=nal[i];
    if (zeros===2 && byte===3) {if (nal[i+1]>3 || i+1===nal.length) reject(); zeros=0;continue;}
    rbsp.push(byte); zeros=byte===0?zeros+1:0;
  }
  const bit=()=>{if (at>=8*rbsp.length) reject();const i=at++;return rbsp[i>>3]>>(7-(i&7))&1;};
  const u=n=>{let value=0;while(n--) value=value*2+bit();return value;};
  const ue=()=>{let n=0;while(!bit()) if (++n>20) reject();return 2**n-1+u(n);};
  return {u,ue,bit};
}

function avcConfiguration(bytes, width, height, limits) {
  if (bytes.length<12 || bytes.length>512 || bytes[0]!==1 || bytes[1]!==66 ||
      !(bytes[2]&0x40) || bytes[3]>41 || bytes[4]!==255 || bytes[5]!==225) reject('unsupported');
  const spsEnd=8+bytes[6]*256+bytes[7];
  const sps=bytes.subarray(8,spsEnd);
  const pps=bytes.subarray(spsEnd+3);
  if (sps.length<5 || spsEnd+3>=bytes.length || bytes[spsEnd]!==1 ||
      pps.length!==bytes[spsEnd+1]*256+bytes[spsEnd+2] || (sps[0]&159)!==7 ||
      (pps[0]&159)!==8 || sps[1]!==bytes[1] || sps[2]!==bytes[2] || sps[3]!==bytes[3]) reject();
  const s=bits(sps);s.u(24);
  const spsId=s.ue();
  if (spsId>31 || s.ue()>12) reject('unsupported');
  const poc=s.ue();
  if (poc===0) {if (s.ue()>12) reject('unsupported');}
  else if (poc!==2) reject('unsupported');
  if (s.ue()>4 || s.bit()) reject('unsupported'); // reference count and frame_num gaps
  const codedWidth=16*(1+s.ue()), codedHeight=16*(1+s.ue());
  if (!s.bit()) reject('unsupported'); // progressive only
  s.bit(); // direct_8x8_inference_flag
  let right=0,bottom=0;
  if (s.bit()) {
    const left=s.ue();right=s.ue();const top=s.ue();bottom=s.ue();
    if (left || top || right>7 || bottom>7) reject('unsupported');
  }
  if (codedWidth>limits.sourceEdge || codedHeight>limits.sourceEdge ||
      codedWidth*codedHeight>limits.sourcePixels) reject('source-limit');
  if (width!==codedWidth-2*right || height!==codedHeight-2*bottom) reject();
  const p=bits(pps);
  const ppsId=p.ue();
  if (ppsId>255 || p.ue()!==spsId || p.bit() || p.bit() || p.ue()!==0) reject('unsupported');
  const codec='avc1.'+Array.from(bytes.subarray(1,4),n=>n.toString(16).padStart(2,'0')).join('');
  return {ppsId,codedWidth,codedHeight,codec,description:bytes};
}

// Explicitly avoid handing a general MP4 demuxer untrusted bytes. Only the
// inspected AVCC description and one inspected picture per sample reach AVC.
export function inspectMp4(bytes,L,check) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i),u32=i=>view.getUint32(i);
  const tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  const length=b=>b.end-b.at;
  let budget=128;
  function boxes(at,end) {
    const result=[];
    for (;at<end;) {
      check();
      if (--budget<0) reject('source-limit');
      if (end-at<8) reject();
      const size=u32(at);
      if (size===0 || size===1) reject('unsupported');
      if (size<8 || size>end-at) reject();
      result.push({type:tag(at+4),at:at+8,end:at+size});at+=size;
    }
    if (at!==end) reject();return result;
  }
  const only=(list,names)=>{
    const out=Object.create(null);
    for (const box of list) {
      if (!names.includes(box.type)) reject('unsupported');
      if (out[box.type]) reject();
      out[box.type]=box;
    }
    return out;
  };
  const child=b=>{if (!b) reject();return boxes(b.at,b.end);};
  const demand=(b,min)=>{if (!b || length(b)<min) reject();return b.at;};
  const full=(b,min,flags=0)=>{const i=demand(b,min);if (u32(i)!==flags) reject('unsupported');return i;};
  const exact=(b,n)=>{if (!b || length(b)!==n) reject();};
  const root=only(boxes(0,bytes.length),['ftyp','free','moov','mdat']);
  const brand=demand(root.ftyp,12);
  if (brand!==8 || length(root.ftyp)%4 || !['isom','mp41','mp42','avc1'].includes(tag(brand))) reject('unsupported');
  demand(root.mdat,1);
  const movie=child(root.moov);
  const movieHeader=only(movie.filter(b=>b.type!=='trak'),['mvhd','udta']);
  const tracks=movie.filter(b=>b.type==='trak');
  const layouts=tracks.map(track=>{
    const layout=child(track);
    const media=only(child(only(layout.filter(b=>b.type==='mdia'),['mdia']).mdia),['mdhd','hdlr','minf']);
    return {layout,media,kind:tag(full(media.hdlr,24)+8)};
  });
  if (layouts.some(track=>track.kind==='soun')) reject('mp4-audio');
  if (layouts.length!==1 || layouts[0].kind!=='vide') reject('unsupported');
  const {layout,media}=layouts[0];
  const track=only(layout,['tkhd','mdia']);
  const mv=full(movieHeader.mvhd,100), tk=demand(track.tkhd,84), md=full(media.mdhd,24);
  if (![3,7].includes(u32(tk))) reject('unsupported');
  const identity=[65536,0,0,0,65536,0,0,0,1073741824];
  if (!identity.every((n,i)=>u32(tk+40+i*4)===n && u32(mv+36+i*4)===n) || u16(tk+36)) reject('unsupported');
  const minf=only(child(media.minf),['vmhd','dinf','stbl']);
  full(minf.vmhd,12,1);
  const {dref}=only(child(minf.dinf),['dref']);
  const ref=full(dref,8);
  if (u32(ref+4)!==1) reject('unsupported');
  const local=only(boxes(ref+8,dref.end),['url '])['url '];
  exact(local,4);full(local,4,1);
  const table=only(child(minf.stbl),['stsd','stts','stss','stsc','stsz','stco']);
  const desc=full(table.stsd,8);
  if (u32(desc+4)!==1) reject('unsupported');
  const {avc1}=only(boxes(desc+8,table.stsd.end),['avc1']);
  if (!avc1) reject('unsupported');
  const entry=demand(avc1,78);
  if (u16(entry+6)!==1 || u16(entry+40)!==1) reject('unsupported');
  const width=u16(entry+24),height=u16(entry+26);
  if (!width || !height || u32(tk+76)!==width*65536 || u32(tk+80)!==height*65536) reject();
  const {avcC,pasp}=only(boxes(entry+78,avc1.end),['avcC','pasp','btrt']);
  if (pasp) {exact(pasp,8);if (!u32(pasp.at) || u32(pasp.at)!==u32(pasp.at+4)) reject('unsupported');}
  demand(avcC,12);
  const {ppsId,...avc}=avcConfiguration(bytes.subarray(avcC.at,avcC.end),width,height,L);
  const sz=full(table.stsz,12),fixed=u32(sz+4),count=u32(sz+8);
  if (count<2 || count>L.frames || avc.codedWidth*avc.codedHeight*count>L.sourcePixelFrames) reject('source-limit');
  exact(table.stsz,12+(fixed?0:count*4));
  function entries(name,stride,optional=false) {
    const b=table[name];
    if (!b && optional) return [];
    const at=full(b,8),n=u32(at+4);
    if (!n || n>count) reject();
    exact(b,8+n*stride*4);
    return Array.from({length:n},(_,i)=>Array.from({length:stride},(_,j)=>u32(at+8+4*(i*stride+j))));
  }
  const ticks=u32(md+12),movieTicks=u32(mv+12);
  if (!ticks || !movieTicks) reject();
  const times=[];
  let end=0;
  for (const [n,delta] of entries('stts',2)) {
    if (!n || times.length+n>count) reject();
    if (delta*1000<ticks*L.minFrameGapMs) reject('source-limit');
    for (let i=0;i<n;i++){times.push(Math.round(end*1000/ticks));end+=delta;}
  }
  const duration=Math.round(end*1000/ticks);
  if (end*1000>ticks*L.durationMs) reject('duration-limit');
  if (times.length!==count || end!==u32(md+16) || u32(tk+20)!==u32(mv+16) ||
      Math.abs(u32(tk+20)-end*movieTicks/ticks)>=1) reject();
  const syncEntries=entries('stss',1,true).flat();
  if (syncEntries.length && (syncEntries[0]!==1 || syncEntries.some((n,i)=>n>count || (i && n<=syncEntries[i-1])))) reject();
  const sync=new Set(syncEntries);
  const chunks=entries('stco',1).flat(), mapping=entries('stsc',3);
  if (mapping[0][0]!==1 || mapping.some(([first,n,description],i)=>!n || description!==1 || first>chunks.length || (i && first<=mapping[i-1][0]))) reject();
  const frames=[];
  let cursor=root.mdat.at, group=0;
  for (let chunk=0;chunk<chunks.length;chunk++) {
    if (mapping[group+1]?.[0]===chunk+1) group++;
    if (chunks[chunk]!==cursor) reject();
    for (let s=0;s<mapping[group][1];s++) {
      check();
      const i=frames.length;
      if (i>=count) reject();
      const size=fixed||u32(sz+12+i*4), stop=cursor+size;
      if (size<6 || stop>root.mdat.end) reject();
      let picture,nals=0;
      for (;cursor<stop;) {
        if (++nals>8 || stop-cursor<6) reject('unsupported');
        const start=cursor,n=u32(cursor);cursor+=4;
        if (n<2 || n>stop-cursor || bytes[cursor]&128) reject();
        const type=bytes[cursor]&31;
        if (type===1 || type===5) {
          if (picture) reject('unsupported');
          const slice=bits(bytes.subarray(cursor,cursor+n));
          const first=slice.ue(), kind=slice.ue(), id=slice.ue();
          if (first!==0 || ![0,2,5,7].includes(kind) || id!==ppsId ||
              (type===5 && ![2,7].includes(kind))) reject('unsupported');
          picture={key:type===5,data:bytes.subarray(start,cursor+n)};
        } else if (![6,9].includes(type)) reject('unsupported'); // discard SEI and AUD, never parameter changes
        cursor+=n;
      }
      if (!picture || picture.key!==(sync.size?sync.has(i+1):true)) reject();
      frames.push({at:times[i],...picture});
    }
  }
  if (cursor!==root.mdat.end || frames.length!==count) reject();
  return {width,height,duration,frames,avc};
}
