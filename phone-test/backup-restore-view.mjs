import {previewRestore,commitRestore,recoverRestore} from './restore-storage.mjs';
import {BACKUP_LIMITS} from './backup-contract.mjs';
import {formatBytes} from './backup-export-view.mjs';
import {escape} from './queue.mjs';

import {restoreLocation,restoreScope} from './restore-admission.mjs';
export const localRestore=restoreLocation();
const presence='spottr-workout:app-presence';
let release, joining, held;
export function joinRestorePresence() {
  if(!restoreScope || !navigator.locks?.request) return Promise.resolve(false);
  return joining ??= new Promise(resolve=>{
    held=navigator.locks.request(presence,{mode:'shared'},()=>new Promise(done=>{
      release=done;
      resolve(true);
    })).catch(()=>resolve(false));
  });
}
async function alone(work) {
  if(!await joinRestorePresence() || !release) throw {code:'fence'};
  const lease=held;
  release();release=joining=undefined;
  try {
    await lease; // Ensure the lock manager has released our shared lock.
    return await navigator.locks.request(presence,{ifAvailable:true},lock=>{
      if(!lock) throw {code:'busy'};
      return work();
    });
  } finally {await joinRestorePresence();}
}

export const restoreMarkup='<div id="restore-content"><h1>Restore from file</h1></div>';
const action=(id,label,style='btn')=>`<button type="button" class="${style}" data-restore="${id}">${label}</button>`;
const stored=[['gyms','Gyms'],['exercises','Exercises'],['templates','Workouts'],['history','History'],['setLogs','Set logs'],['photos','Photos'],['videos','Videos'],['mediaBytes','Stored media'],['prCelebrations','PR celebrations'],['resume','Resumable workout']];
const value=(data,key)=>key==='mediaBytes'?formatBytes(data[key]):key==='prCelebrations'?data[key]?'On':'Off':key==='resume'?data[key]?'Yes':'None':data[key];
const comparisonRows=[...stored.slice(0,5),...stored.slice(7,9)];
const comparison=(here,file)=>`<table><thead><tr><th scope="col">Local data</th><th scope="col">Here</th><th scope="col">File</th></tr></thead><tbody>${comparisonRows.map(([key,label])=>`<tr><th scope="row">${label}</th>${[here,file].map(data=>`<td>${value(data,key)}${key==='mediaBytes'?`<small>${data.photos} photos · ${data.videos} videos</small>`:''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const scorecard=data=>`<dl>${stored.map(([key,label])=>`<div><dt>${label}</dt><dd>${value(data,key)}</dd></div>`).join('')}</dl>`;
const loss='All local gyms, exercises, photos, videos, workouts, history, set logs and settings will be replaced, even where counts match. This replaces data only in this browser on this device. It does not merge data and cannot be undone here.';
const errors={large:'This file is over the 32 MiB Restore limit.',invalid:'This is not a valid Spottr backup.',incompatible:'This backup requires a newer version of Spottr.',limit:'This backup or the local data exceeds the safe validation limits.',busy:'Close other Spottr tabs and choose the file again.',stale:'Local data changed. Choose the file again to review fresh data.',fence:'Safe replacement is unavailable here. No replacement was started.',active:'A workout is in progress. Resume it before replacing data.'};

export function mountRestore(root,{leave,exportFirst,reopen,ownsShell,checkActive,checkCapability}) {
  let stage, message='', ticket, filename, pending, selectedFile, previewing, result, receiptId, entry=0;
  const live=()=>root.isConnected && history.state?.spottr==='backup-restore';
  const cancelCheck=()=>{pending?.abort();pending=undefined;};
  const clear=()=>{cancelCheck();selectedFile=undefined;ticket=undefined;filename=undefined;};
  const banner=(heading,body,back='')=>{
    root.innerHTML=`${back}<h1 tabindex="-1">${heading}</h1>${body}`;
    document.querySelector('main').scrollTop=0;
    window.scrollTo({top:0,behavior:'instant'});
    root.querySelector('h1').focus({preventScroll:true});
  };
  const keep=action('keep','Keep local data','alt');
  const save=action('export','Export backup first','link');
  function render(next) {
    stage=next;
    const alert=message?`<p role="alert" class="problem">${message}</p>`:'';
    const incoming=()=>ticket.incoming.resume?'<p>The file contains a workout you can resume from Home after replacement.</p>':'';
    if(next==='admitting') return banner('Restore from file','<p role="status">Checking safe replacement…</p>'+keep);
    if(next==='limited') return banner('Restore unavailable',(alert || '<p>Spottr can’t confirm safe replacement here.</p>')+keep+save);
    if(next==='choose' || next==='active') return banner('Restore from file',`${alert}<p>Choose a local Spottr backup. Nothing is uploaded or changed while checking the file.</p>${next==='active'?action('home','Go to Home to resume'):'<label class="restore-file">Choose file<input type="file" aria-label="Choose backup file"></label>'}${save}`,action('back','← Settings','link'));
    if(next==='check') return banner('Checking backup',`<p role="status">Checking the local file and device data. Nothing has been replaced.</p>${action('back','Cancel check','outline')}`);
    if(next==='review') {
      const date=new Date(ticket.createdAt).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
      const empty=!stored.slice(0,7).some(([key])=>ticket.incoming[key]);
      return banner('Review backup',`<div class="restore-score"><strong class="restore-checked">File checked · No changes yet</strong><p class="restore-filename" dir="auto">${escape(filename)}</p><p>Created ${escape(date)}</p>${comparison(ticket.here,ticket.incoming)}${empty?'<p>No workout or library records in this file. Replacing removes the records here.</p>':''}${ticket.incoming.resume?'<p>Resume the file’s workout from Home after replacement.</p>':''}</div>${action('confirm','Review replacement')}${keep}${save}`,action('back','← Choose another file','link'));
    }
    if(next==='confirm') return banner('Replace local data?',`<div class="restore-warning" aria-hidden="true"></div><p class="restore-loss">${loss}</p><p class="restore-filename" dir="auto">File: ${escape(filename)}</p>${incoming()}${action('keep','Keep local data')}${action('replace','Replace local data','btn restore-danger')}${save}`,action('back','← Back to comparison','link'));
    if(next==='applying') return banner('Checking storage', '<p role="status">Waiting for storage to settle and verifying the saved data. Don’t start another restore.</p>');
    if(next==='unknown') return banner('Not verified','<p role="alert">We can’t tell which data is on this device. Don’t edit or restore again.</p>'+action('retry','Check storage again'));
    if(next==='aborted') return banner('Original data verified','<p role="alert">Replacement did not finish. Your original data was verified.</p>'+keep+action('again','Choose another file'));
    if(next==='done') return banner('Backup restored',`<p role="status">Verified from the data saved on this device.</p>${scorecard(result.summary)}${result.summary.resume?'<p>Open Home to resume the workout from the backup.</p>':''}${action('home','Open Home')}`);
  }
  function failure(error,committing=false) {
    if(error?.code==='unknown' || (committing && !['active','busy','stale','fence'].includes(error?.code))) {
      clear();receiptId=error?.receiptId;
      return render('unknown');
    }
    message=errors[error?.code] ?? 'Could not read this backup safely. Choose another local copy.';
    clear();render(error?.code==='active'?'active':error?.code==='fence'?'limited':'choose');
  }
  async function select(file) {
    clear();
    if(!file || !live()) return;
    if(file.size>BACKUP_LIMITS.fileBytes) return failure({code:'large'});
    filename=file.name;
    selectedFile=file;
    render('check');
    if(document.hidden) return;
    const attempt=new AbortController();pending=attempt;
    try {
      if(!ownsShell() || !await checkCapability()) throw {code:'fence'};
      // Let a cancelled preview return its presence lock before starting another.
      await previewing;
      if(!live() || pending!==attempt) return;
      const work=alone(()=>previewRestore(file,{signal:attempt.signal}));
      previewing=work.catch(()=>{});
      const checked=await work;
      if(!live() || pending!==attempt) return;
      ticket=checked;pending=undefined;selectedFile=undefined;render('review');
    } catch(error) {if(live() && pending===attempt) failure(error);}
  }
  root.addEventListener('change',event=>{
    if(stage==='choose' && event.target.type==='file') select(event.target.files[0]);
  });
  async function settle(work,rechecking=false) {
    render('applying');
    try {
      result=await alone(work);
      if(!live()) return;
      if(result?.outcome==='replaced') render('done');
      else if(result?.outcome==='retained') render('aborted');
      else render('unknown');
    } catch(error) {if(live()) rechecking?render('unknown'):failure(error,true);}
  }
  function back() {
    if(stage==='confirm') return render('review');
    if(stage==='check' || stage==='review') {clear();message='';return render('choose');}
    if(['choose','active','limited','admitting','aborted'].includes(stage)) {clear();leave();}
  }
  root.addEventListener('click',event=>{
    const id=event.target.closest('[data-restore]')?.dataset.restore;
    if(!live()) return;
    if(id==='again' && stage==='aborted') return admit();
    if(id==='back') return back();
    if(id==='keep') {clear();return leave();}
    if(id==='export') {clear();return exportFirst();}
    if(id==='home') {clear();return reopen();}
    if(id==='confirm' && stage==='review' && ticket) return render('confirm');
    if(id==='replace' && stage==='confirm' && ticket) {
      const confirmed=ticket;clear();
      return settle(async()=>{
        if(!ownsShell() || !await checkCapability()) throw {code:'fence'};
        return commitRestore(confirmed,{ownsShell,details:true});
      });
    }
    if(id==='retry' && stage==='unknown') return settle(()=>recoverRestore(ownsShell,{details:true,receiptId}),true);
  });
  async function admit() {
    const id=++entry;
    clear();message='';render('admitting');
    try {
      const capable=await checkCapability();
      const active=capable && await checkActive();
      if(live() && id===entry && stage==='admitting') {
        if(active) failure({code:'active'});
        else render(capable?'choose':'limited');
      }
    } catch(error) {
      if(live() && id===entry && stage==='admitting') {
        if(error?.code==='unknown') failure(error);
        else render('limited');
      }
    }
  }
  const blocksBack=()=>['applying','unknown','done'].includes(stage);
  function suspend() {
    // The native chooser can hide this page. Keep its input or file, not a comparison.
    if(stage==='check') cancelCheck();
    else if(stage!=='choose') {++entry;clear();}
  }
  function resume() {
    if(stage==='choose' || blocksBack()) return;
    if(stage==='check' && selectedFile) {
      if(!pending) select(selectedFile);
      return;
    }
    admit();
  }
  admit();
  return {back,dispose:()=>{++entry;clear();},blocksBack,suspend,resume};
}
