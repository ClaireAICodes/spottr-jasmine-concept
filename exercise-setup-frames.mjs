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
    // Only separately prepared, bounded posters are eligible for thumbnails.
    // A frame without a poster keeps its named, stable fallback tile.
    async function posters() {
      for (const [index,item] of items.entries()) {
        if (disposed || !container.isConnected) return;
        if (!(item.posterBytes>0 && item.posterBytes<=128*1024)) continue;
        try {
          const poster = (await readAsset(item.key))?.poster;
          if (disposed || !container.isConnected) return;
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
