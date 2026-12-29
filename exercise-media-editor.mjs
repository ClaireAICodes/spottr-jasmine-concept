import {prepareSetupPhoto,PHOTO_LIMITS} from './photo-preparation.mjs';
import {prepareSetupVideo,VIDEO_LIMITS} from './video-preparation.mjs';

const limit=5;
// Shared across editor mounts and across both codecs, including native drain.
const queue=new Set();
let running=false;
async function drain() {
  if (running) return;
  const next=queue.values().next().value;
  if (!next) return;
  queue.delete(next);
  running=true;
  try {await next();}
  finally {running=false;void drain();}
}
const errors={
  'audio-unsupported':'This clip has audio or extra tracks. Only silent VP8 WebM clips are supported; audio isn’t removed.',
  unsupported:'This device can’t compress that file. Choose a JPEG, PNG or silent VP8 WebM clip.',
  malformed:'That file is empty, invalid or damaged. Choose another file.',
  'source-limit':'This file is too large or complex to prepare. Choose a smaller one.',
  'output-limit':'Still too large after compression. Choose a smaller file.',
  'codec-unavailable':'This device can’t compress that file. Try another format or a photo.',
};

export function setupMediaEditor(root, {initial=[],readAsset,changed,focus}) {
  root.innerHTML=`<h2 id="setup-media-title">Setup media <span></span></h2>
    <p id="setup-media-guide">Choose a file already on this device: JPEG or PNG photos, or short silent VP8 WebM clips (up to 8 seconds). MP4, MOV, HEIC and clips with audio aren’t supported.</p>
    <ul></ul><button type="button" class="link" aria-describedby="setup-media-guide setup-media-capacity">Add media</button>
    <input type="file" hidden accept="image/jpeg,image/png,video/webm,.jpg,.jpeg,.png,.webm" aria-label="Choose setup media">
    <p id="setup-media-capacity" role="status"></p><p role="alert" class="setup-media-error"></p>`;
  const find=selector=>root.querySelector(selector);
  const add=find('button'), input=find('input'), list=find('ul'), alert=find('[role=alert]');
  const rows=[];
  let locked=false, disposed=false;
  const live=row=>!disposed && root.isConnected && rows.includes(row);
  const pending=()=>rows.some(row=>row.phase==='Queued' || row.phase==='Processing');
  const text=(el,value)=>{if (el.textContent!==value) el.textContent=value;};
  function refresh() {
    text(find('h2 span'),`${rows.length}/${limit}`);
    add.disabled=locked || rows.length>=limit;
    text(find('#setup-media-capacity'),rows.length>=limit?'Five-item limit reached. Cancel or remove an item to add another.':'');
    rows.forEach((row,index)=>{
      const title=`${row.kind==='video'?'Video':'Photo'} ${index+1}`;
      const action=row.request?'Cancel':'Remove';
      text(row.title,title);
      text(row.status,row.bytes?`${row.phase} · File size: ${row.bytes.toLocaleString()} bytes`:row.phase);
      text(row.action,action);
      row.action.setAttribute('aria-label',`${action} ${title}`);
      row.action.disabled=locked;
    });
  }
  function preview(row,blob) {
    if (!live(row) || !blob) return;
    row.url=URL.createObjectURL(blob);
    row.thumb.src=row.url;
    row.thumb.hidden=false;
    row.thumb.onerror=()=>clearPreview(row);
  }
  function clearPreview(row) {
    row.thumb.onerror=null;
    row.thumb.removeAttribute('src');
    row.thumb.hidden=true;
    if (row.url) URL.revokeObjectURL(row.url);
    row.url=undefined;
  }
  function remove(row,restoreFocus=false) {
    const index=rows.indexOf(row);
    rows.splice(index,1);
    queue.delete(row.run);
    row.request?.abort();
    row.file=undefined;
    clearPreview(row);
    row.element.remove();
    refresh();
    changed();
    if (restoreFocus) focus((rows[index] ?? rows[index-1])?.action ?? add);
  }
  function append(data) {
    const element=document.createElement('li');
    element.innerHTML='<span class="setup-media-thumb"><img width="54" height="44" alt="" hidden></span><span><b></b><small role="status"></small></span><button type="button" class="link"></button>';
    const row={...data,element,title:element.querySelector('b'),status:element.querySelector('small'),
      action:element.querySelector('button'),thumb:element.querySelector('img')};
    row.action.onclick=()=>{if (!locked && live(row)) {alert.textContent='';remove(row,true);}};
    rows.push(row);
    list.append(element);
    return row;
  }
  for (const item of initial) {
    const row=append({kind:item.kind,bytes:item.bytes,phase:'Saved',attachment:Object.freeze({key:item.key})});
    readAsset(item.key).then(asset=>preview(row,item.kind==='video'?asset?.poster:asset?.blob)).catch(()=>{});
  }
  async function process(row) {
    if (!live(row)) return;
    const file=row.file;
    row.file=undefined;
    const request=row.request;
    let drained;
    row.phase='Processing';refresh();
    try {
      const head=new Uint8Array(await file.slice(0,4).arrayBuffer());
      if (!live(row)) return;
      if (head[0]===0x1a && head[1]===0x45 && head[2]===0xdf && head[3]===0xa3) row.kind='video';
      else if (head[0]===0xff && head[1]===0xd8 || head[0]===0x89 && head[1]===0x50) row.kind='photo';
      refresh();
      const prepare=row.kind==='video'?prepareSetupVideo:prepareSetupPhoto;
      const attachment=await prepare(file,{signal:request.signal,onDrain:job=>{drained=job;}});
      if (!live(row) || request.signal.aborted) return;
      row.attachment=attachment;
      row.bytes=attachment.blob.size;
      row.phase='Ready to save';
      row.request=undefined;
      preview(row,attachment.poster ?? attachment.blob);
      refresh();changed();
    } catch (error) {
      if (live(row)) {
        const hadFocus=row.action===document.activeElement;
        remove(row,hadFocus);
        alert.textContent=errors[error.code] ?? 'Couldn’t prepare this file. Try a smaller one.';
      }
    } finally {await drained;}
  }
  add.onclick=()=>{input.value='';input.click();};
  input.onchange=()=>{
    const [file]=input.files;
    input.value='';
    if (!file || disposed || locked || rows.length>=limit) return;
    alert.textContent='';
    if (!file.size || file.size>Math.max(PHOTO_LIMITS.sourceBytes,VIDEO_LIMITS.sourceBytes)) {
      alert.textContent=errors[file.size?'source-limit':'malformed'];
      return;
    }
    const kind=file.type.startsWith('video/') || /\.(webm|mp4|mov)$/i.test(file.name)?'video':'photo';
    const row=append({kind,file,phase:'Queued',request:new AbortController()});
    row.run=()=>process(row);
    queue.add(row.run);
    const addHadFocus=document.activeElement===add;
    refresh();changed();
    if (add.disabled && addHadFocus) focus(row.action);
    void drain();
  };
  refresh();
  return {
    pending,
    dirty:()=>pending() || rows.length!==initial.length || rows.some((row,i)=>row.attachment?.key!==initial[i]?.key),
    intent:()=>Object.freeze(rows.map(row=>row.attachment)),
    lock:value=>{locked=value;refresh();},
    dispose() {
      disposed=true;
      for (const row of rows.splice(0)) {
        queue.delete(row.run);
        row.request?.abort();row.file=undefined;clearPreview(row);
      }
      input.value='';
    },
  };
}
