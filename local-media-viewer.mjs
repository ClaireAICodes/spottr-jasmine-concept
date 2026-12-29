// Route owners call interceptBack before rendering and dispose before replacing
// the owning screen. History stores only a modal marker, never media identity.
export function localMediaViewer() {
  let active;
  const marker = 'localMediaDialog';
  const parentMarker = 'localMediaParent';

  function dispose(restore = false) {
    const session = active;
    if (!session) return;
    active = undefined;
    session.events.abort();
    session.release();
    session.dialog.close();
    session.dialog.remove();
    if (restore) {
      const target = session.invoker.isConnected ? session.invoker : session.fallback;
      if (target?.isConnected) target.focus({preventScroll:true});
      session.restoreScroll();
      if (target===session.fallback && target?.isConnected) target.scrollIntoView({block:'nearest',behavior:'instant'});
    }
  }

  function interceptBack() {
    const state = history.state;
    if (active && state?.[parentMarker] === active.token && !state[marker]) {
      dispose(true);
      return true;
    }
    dispose();
    // A dormant entry (Forward, cold reload) must not replay an old selection
    // or leave an extra detail entry between this screen and its real parent.
    if (state?.[marker]) {
      history.back();
      return true;
    }
    return false;
  }

  function open({items, index, readAsset, invoker, fallback}) {
    if (active || !items[index] || !invoker.isConnected || history.state?.[marker]) return;
    const entries = items.map(({key,kind,type,bytes})=>({key,kind,type,bytes}));
    const token = crypto.randomUUID();
    const parent = {...history.state,[parentMarker]:token};
    const scrollOwners = [document.scrollingElement];
    for (let node=invoker.parentElement;node && node!==document.documentElement;node=node.parentElement) scrollOwners.push(node);
    const offsets = scrollOwners.map(node=>[node,node.scrollLeft,node.scrollTop]);
    const restoreScroll = () => {for (const [node,left,top] of offsets) if (node.isConnected) node.scrollTo({left,top,behavior:'instant'});};
    const dialog = document.createElement('dialog');
    dialog.className = 'local-media-viewer';
    dialog.setAttribute('aria-labelledby','local-media-title');
    dialog.innerHTML = `<div class="local-media-head"><button type="button" class="link" autofocus>Close</button><h2 id="local-media-title">Setup frame</h2></div>
      <p class="local-media-position" role="status"></p><div class="local-media-stage" aria-busy="true"></div>
      <div class="local-media-pagination"><button type="button">Previous</button><button type="button">Next</button></div><span class="sr" tabindex="0" data-tab-end></span>`;
    const [close,previous,next] = dialog.querySelectorAll('button');
    const stage = dialog.querySelector('.local-media-stage');
    const position = dialog.querySelector('.local-media-position');
    const events = new AbortController();
    const listen = {signal:events.signal};
    let media, source, revision=0, closing=false;
    function release() {
      revision++;
      if (media) {
        media.onerror = media.onload = media.onloadeddata = null;
        if (media instanceof HTMLVideoElement) media.pause();
        media.removeAttribute('src');
        if (media instanceof HTMLVideoElement) media.load();
        media.remove();
      }
      if (source) URL.revokeObjectURL(source);
      media = source = undefined;
    }
    const session = {dialog,invoker,fallback,restoreScroll,release,events,token};
    async function select(i) {
      if (closing) return;
      if (stage.contains(document.activeElement)) close.focus();
      release();
      const generation = revision;
      const current = () => active===session && generation===revision && !closing;
      index = i;
      const {key,kind,bytes,type} = entries[index];
      const video = kind==='video';
      const label = `${video?'Video':'Photo'} ${index+1} of ${entries.length}`;
      position.textContent = label;
      previous.disabled = index===0;
      next.disabled = index===entries.length-1;
      if (document.activeElement.matches('button:disabled')) (previous.disabled ? next : previous).focus();
      stage.setAttribute('aria-busy','true');
      stage.innerHTML = '<p>Opening local frame…</p>';
      function unavailable() {
        if (!current()) return;
        const moveFocus = stage.contains(document.activeElement);
        release();
        stage.setAttribute('aria-busy','false');
        stage.innerHTML = `<p role="alert">${video?'Video':'Photo'} unavailable on this device.</p><button type="button" class="link">Retry</button>`;
        const retry = stage.querySelector('button');
        retry.onclick = () => select(i);
        if (moveFocus) retry.focus();
      }
      try {
        const asset = await readAsset(key);
        if (!current()) return;
        const blob = asset?.blob;
        if (!(blob instanceof Blob) || !blob.size || blob.size!==bytes || blob.type!==type || !blob.type.startsWith(video?'video/':'image/')) return unavailable();
        media = document.createElement(video?'video':'img');
        if (video) {
          media.controls = true;
          media.playsInline = true;
          media.defaultMuted = media.muted = true;
          media.preload = 'auto';
          media.setAttribute('aria-label',label);
          media.onloadeddata = ready;
          media.onplay = event => {if (document.hidden) event.currentTarget.pause();};
        } else {
          media.alt = label;
          media.onload = ready;
        }
        function ready() {if (current()) stage.setAttribute('aria-busy','false');}
        media.onerror = unavailable;
        source = URL.createObjectURL(blob);
        stage.replaceChildren(media);
        media.src = source;
      } catch {unavailable();}
    }
    function dismiss() {
      if (closing) return;
      closing = true;
      release();
      history.back();
    }
    close.onclick = dismiss;
    previous.onclick = () => select(index-1);
    next.onclick = () => select(index+1);
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();},listen);
    dialog.querySelector('[data-tab-end]').addEventListener('focus',()=>close.focus(),listen);
    dialog.addEventListener('keydown',event=>{
      if (event.key==='Escape' && !document.fullscreenElement) {event.preventDefault();event.stopPropagation();dismiss();return;}
      if (event.key!=='Tab') return;
      const last = [...dialog.querySelectorAll('button:enabled,video[controls]')].at(-1);
      if (last===close || (event.shiftKey?document.activeElement===close:document.activeElement===last && last.tagName!=='VIDEO')) {
        event.preventDefault();
        (event.shiftKey?last:close).focus();
      }
    },listen);
    document.addEventListener('visibilitychange',()=>{if (document.hidden && media instanceof HTMLVideoElement) media.pause();},listen);
    window.addEventListener('pagehide',()=>{
      dispose();
      window.addEventListener('pageshow',event=>{if (event.persisted && history.state?.[marker]) history.back();},{once:true});
    },listen);
    history.replaceState(parent,'');
    history.pushState({...parent,[marker]:true},'');
    document.body.append(dialog);
    active = session;
    dialog.showModal();
    select(index);
  }
  return {open,dispose,interceptBack};
}
