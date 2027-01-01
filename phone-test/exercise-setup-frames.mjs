const timeLabel = ms => {
  const seconds = Math.max(1,Math.round(ms/1000));
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
};

export function mountSetupFrames(container, items, {viewer,readAsset}) {
  container.innerHTML = `<h2 id="exercise-setup-title" tabindex="-1">Setup frames <span class="lab">${items.length}/5</span></h2>`;
  const fallback = container.firstElementChild;
  const urls = new Set();
  let disposed = false;
  if (!items.length) container.insertAdjacentHTML('beforeend','<p>No media yet. Add in Edit exercise.</p>');
  else {
    const strip = document.createElement('div');
    strip.className = 'exercise-setup-strip';
    container.append(strip);
    const tiles = items.map((item,index) => {
      const number = index+1, video = item.kind==='video';
      const time = video && Number.isFinite(item.durationMs) && timeLabel(item.durationMs);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.setAttribute('aria-label',`${video?'Video':'Photo'} ${number} of ${items.length}${time?`, ${time}`:''}`);
      tile.innerHTML = `<span aria-hidden="true">${video?'▶':number}${time?` <small>${time}</small>`:''}</span>`;
      tile.onclick = () => viewer.open({items,index,readAsset,invoker:tile,fallback});
      strip.append(tile);
      return tile;
    });
    // Detail previews are not viewer sources. Paint at most one bounded
    // still at a time; clips only use their independently prepared poster.
    async function posters() {
      for (const [index,item] of items.entries()) {
        if (disposed || !container.isConnected) return;
        const hasPoster = item.posterBytes>0 && item.posterBytes<=128*1024;
        const canPaintStill = item.kind==='photo' && item.bytes<=1024*1024 &&
          item.width>0 && item.height>0 && Math.max(item.width,item.height)<=1600 &&
          ['image/jpeg','image/png'].includes(item.type);
        if (!hasPoster && !canPaintStill) continue;
        try {
          const asset = await readAsset(item.key);
          if (disposed || !container.isConnected) return;
          if (!hasPoster) {
            const blob = asset?.blob;
            if (blob?.size!==item.bytes || blob.type!==item.type) continue;
            const scale = Math.min(1,160/Math.max(item.width,item.height));
            const resizeWidth=Math.max(1,Math.round(item.width*scale));
            const resizeHeight=Math.max(1,Math.round(item.height*scale));
            const bitmap = await createImageBitmap(blob,{resizeWidth,resizeHeight});
            try {
              if (disposed || !container.isConnected) return;
              const still = document.createElement('canvas');
              still.width=resizeWidth;still.height=resizeHeight;
              still.setAttribute('aria-hidden','true');
              const ctx=still.getContext('2d');
              if (ctx) {ctx.drawImage(bitmap,0,0);tiles[index].prepend(still);}
            } finally {bitmap.close();}
            continue;
          }
          const poster = asset?.poster;
          if (!(poster instanceof Blob) || poster.size!==item.posterBytes || poster.type!==item.posterType || !poster.type.startsWith('image/')) continue;
          const image = document.createElement('img');
          const source = URL.createObjectURL(poster);
          urls.add(source);
          image.alt = '';
          image.onerror = () => {image.remove();if (urls.delete(source)) URL.revokeObjectURL(source);};
          image.src = source;
          tiles[index].prepend(image);
        } catch { /* Optional poster; the tile remains actionable. */ }
      }
    }
    posters();
  }
  return () => {
    disposed = true;
    for (const image of container.querySelectorAll('img')) {image.onerror=null;image.removeAttribute('src');}
    for (const source of urls) URL.revokeObjectURL(source);
    urls.clear();
  };
}
