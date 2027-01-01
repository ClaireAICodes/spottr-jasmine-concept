import {createBackup} from './backup.mjs';

const name = 'Spottr-backup.spottr';
const bytes = new Intl.NumberFormat();
export const formatBytes = count => `${bytes.format(count)} ${count===1?'byte':'bytes'}`;

export const exportMarkup = `<div><button id="export-back" class="link">← Back to Settings</button></div>
  <h1>Export backup</h1>
  <div class="backup-box">
    <p>Pack local gyms, exercises, photos and videos, workout templates, history, sets, settings and any resumable workout into one file.</p>
    <p>The file can contain private information. Keep it somewhere safe. Spottr does not upload it.</p>
    <p id="export-status" role="status" tabindex="-1"></p>
    <div class="backup-actions">
      <button class="btn" id="export-create">Create backup</button>
      <button class="alt" id="export-cancel" hidden>Cancel packing</button>
      <button class="btn" id="export-save" hidden>Save file</button>
    </div>
  </div>`;

async function writeFile(file) {
  // Invoke the picker in the activation from the explicit Save click.
  const handle = await window.showSaveFilePicker({suggestedName:name});
  const stream = await handle.createWritable();
  try {
    await stream.write(file);
    await stream.close();
  } catch (error) {
    try { await stream.abort(); } catch { /* It may already be closed or errored. */ }
    throw error;
  }
}

export function mountExport(root, back) {
  const get = id => root.querySelector(`#export-${id}`);
  const status=get('status'), create=get('create'), cancel=get('cancel'), save=get('save');
  let packing, file, url, saving=false, disposed=false;
  const releaseUrl = () => { if (url) URL.revokeObjectURL(url); url=undefined; };
  const update = (message, focus) => {
    status.textContent=message;
    create.hidden=!!packing || !!file;
    cancel.hidden=!packing;
    save.hidden=!file;
    save.setAttribute('aria-disabled',String(saving));
    focus?.focus({preventScroll:true});
  };
  const backButton=get('back');
  backButton.onclick=()=>{
    backButton.disabled=true;
    back();
  };
  cancel.onclick=()=>{
    packing?.abort();
    packing=undefined;
    create.textContent='Create backup';
    update('Packing canceled. No file was created.',create);
  };
  create.onclick=async()=>{
    if (packing || file) return;
    const operation=packing=new AbortController();
    update('Creating backup…',cancel);
    try {
      const packed=await createBackup({signal:operation.signal});
      if (packing!==operation) return;
      packing=undefined;
      file=packed.file;
      update(`Backup created (${formatBytes(file.size)}). Not saved yet.`,document.activeElement===cancel?save:undefined);
    } catch (error) {
      if (packing!==operation) return;
      packing=undefined;
      create.textContent='Retry backup';
      update(error?.code==='unknown' ? 'Backup unavailable until Spottr verifies storage. Reopen Spottr to check storage, then retry.' :
        'Could not create a complete backup. No file was created. Retry to take a fresh snapshot.',document.activeElement===cancel?create:undefined);
    }
  };
  save.onclick=async()=>{
    if (!file || saving) return;
    saving=true;
    update('Saving backup…');
    try {
      if (typeof window.showSaveFilePicker==='function') {
        await writeFile(file);
        if (!disposed) status.textContent='File saved.';
      } else if ('download' in document.createElement('a')) {
        if (!url) url=URL.createObjectURL(file);
        const link=document.createElement('a');
        link.href=url;
        link.download=name;
        link.hidden=true;
        root.append(link);
        try { link.click(); } finally { link.remove(); }
        status.textContent='Download requested. Check your browser’s Downloads for the file.';
      } else {
        status.textContent='This browser does not offer local file saving here. Try a browser that supports downloads.';
      }
    } catch (error) {
      if (!disposed) status.textContent=error?.name==='AbortError' ? 'Save canceled or interrupted. The backup is still ready to save.' :
        'Could not confirm a saved file. The backup is still ready; try Save file again.';
    } finally {
      saving=false;
      if (!disposed) save.setAttribute('aria-disabled','false');
    }
  };
  return () => {
    disposed=true;
    packing?.abort();
    packing=file=undefined;
    releaseUrl();
  };
}
