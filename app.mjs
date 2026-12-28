import {demo, validate} from './workout.mjs';
import {openWorkoutStore} from './save.mjs';

const $ = selector => document.querySelector(selector);
let store, c, log = [], busy = false;
let draftWrites = Promise.resolve();
const target = p => `${p.targetKg} kg × ${p.targetReps} reps`;
const plan = () => c?.plan ?? demo;
const badge = text => `<span class="demo" data-online-label="${text}">${text}${offline()}</span>`;
const button = (id,text,style='btn') => `<button class="${style}" id="${id}">${text}</button>`;
const trophy = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3h12q0 12-6 12T6 3M6 6H2q0 6 6 6m10-6h4q0 6-6 6m-4 4v5m-5 0h10"/></svg>';
const date = t => new Date(t).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
function duration(ms){
  const s = Math.max(0,Math.floor(ms/1000));
  return [...(s>=3600?[Math.floor(s/3600)]:[]),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
}
const actual = r => `${r.kg} kg × ${r.reps} ${r.reps===1?'rep':'reps'}`;
const title = r => r.weight && r.volume ? 'Double PR!' : r.weight ? 'Weight PR!' : r.volume ? 'Set volume PR!' : '';
const clock = label => `<div class="clock"><strong class="lab">${label}</strong><div role="timer" aria-live="off"></div></div>`;
function tick(){
  const face=$('[role=timer]'); if(!face)return;
  const time=duration(Date.now()-(c.phase==='rest'?c.saved:c.started));
  if(face.textContent!==time)face.textContent=time;
  face.classList.toggle('long',time.length>5);
}
setInterval(tick,500);
const setup='<div class="setup"><img alt="" src="press.svg"><span>Seat 4<small>Keep wrists straight.</small></span></div>';
const issue='<div id="notice" role="alert"></div>';
function alertUser(message){const box=$('#notice');box.className='problem';box.textContent=message;}
function frame(body,floor=true,id=''){
  const head=`<div class="flex">${button('home','↙ Home','link')}<strong class="lab">Upper body</strong>${badge('Demo')}</div>`;
  $('main').innerHTML=`<section id="${id}" class="${floor?'floor':''}"><div class="wrap">${id?'':head}${body}</div></section>`;
  const h=$('h1');h.tabIndex=-1;h.focus({preventScroll:true});scrollTo(0,0);document.title=h.innerText+' · Spottr';tick();
}
const offline=()=> !navigator.onLine?' · Offline':'';
const phases={ready:'Ready',active:'Set in progress',confirm:'Check actuals',rest:'Resting',finish:'Ready to finish'};
function home(){
  frame(`<div class="flex"><b class="brand">spottr<span>.</span></b>${badge('Fictional demo')}</div>
  <div class="grid"><div class="hero"><div class="art"><img src="spot.svg" alt=""><strong class="lab">${c?'In progress':'Demo template'}</strong><h1>Upper <br>body</h1><b class="place">Foundry</b><div class="count">Chest press<br>Set 1 of 1</div></div>${button('open',(c?'Resume':'Start')+' workout →')}</div>
  <div class="days"><h2>${c?phases[c.phase]:'Today’s target'}</h2><p>${c?'Started '+date(c.start):target(demo)} · On this device</p></div>
  <div class="recent"><div class="flex"><h2>Last workout</h2>${button('history','History →','link')}</div>${log.length?entry(log[0]):'<p>No finished workouts yet.</p>'}${issue}</div></div>`,false,'home');
}
function input(id,label,mode){return `<div><label for="${id}"><span class="lab">${label}</span><input id="${id}" inputmode="${mode}" autocomplete="off" aria-describedby="notice"></label><div class="steps">${[-1,1].map(n=>`<button class="alt" data-field="${id}" data-step="${n}" aria-label="${n<0?'Decrease':'Increase'} ${id} by ${id==='kg'?'2.5':'1'}">${n<0?'−':'+'}</button>`).join('')}</div></div>`;}
function floor(fresh=false,reconciled=false){
  switch(c.phase){
    case 'ready':return frame(`<strong class="lab">Ready · Set 1 of 1</strong><h1>Chest press</h1>${setup}<div class="load"><strong class="lab">Target</strong><div>${plan().targetKg}<em> kg</em> × ${plan().targetReps}<em> reps</em></div></div>${issue}${button('start','Start set →')}`);
    case 'active':return frame(`<strong class="lab">Lifting · Set 1 of 1</strong><h1>Chest press</h1>${clock('Set elapsed')}<p>Target: ${target(plan())}</p>${issue}${button('end','End set')}`);
    case 'confirm':
      frame(`<h1>Confirm set</h1><p>Chest press · Set 1 of 1 · ${duration(c.ended-c.started)}</p><div class="values">${input('kg','Actual kg','decimal')}${input('reps','Reps','numeric')}</div><p>Plan: ${target(plan())}</p>${issue}${button('commit','Log set →')}${button('cancel','Back to set','link')}`);
      for(const id of ['kg','reps'])$('#'+id).value=c.draft[id];return;
    case 'rest': {
      const r = c.result;
      return frame(`<h1>Rest</h1>${clock('Elapsed · No auto-stop')}<p>Chest press · ${actual(r)}${reconciled?'':' saved'}</p>${!reconciled&&title(r)?`<div class="card gold"><div class="award" ${fresh?'':'style="animation:none"'}>${trophy}${title(r)}</div>${r.weight?`<div class="row"><span>Weight PR · ${r.kg} kg<small>Previous best ${r.best.kg} kg</small></span></div>`:''}${r.volume?`<div class="row"><span>Set volume PR · ${r.total} kg<small>${r.kg} × ${r.reps} · Previous best ${r.best.total} kg</small></span></div>`:''}</div>`:''}${issue}${button('stop','Stop rest')}<p>All sets logged · Finish when ready</p>`);
    }
    case 'finish':return frame(`<h1>Finish workout?</h1>${record(c,reconciled)}${issue}${button('finish','Finish & save')}`);
  }
}
function record(session,quiet=false){const r = session.result; return `<p>${session.plan.name} · ${session.plan.gym}<br>${date(session.start)}</p><div class="card gold"><strong class="lab">${session.end?duration(session.end-session.start)+' · ':''}Total volume</strong><b class="totals">${r.total} kg</b><p>1 exercise · 1 set logged · 0 skipped</p>${!quiet&&title(r)?`<div class="row">${trophy}${r.weight&&r.volume?'Weight + set volume PRs':title(r)}</div>`:''}</div><h2>${session.plan.exercise}</h2><div class="card result"><div class="row"><span>Set 1</span><strong>${actual(r)}</strong></div></div>`;}
function entry(r,open=false){return `<details${open?' open':''}><summary><span>${r.plan.name} · ${r.plan.gym}<small>${date(r.start)}</small></span></summary><div class="record">${record(r,open)}</div></details>`;}
function historyView(saved){frame(`<h1>History</h1>${saved?entry(saved,true):log.map(r=>entry(r)).join('')||'<p>No finished workouts yet.</p>'}${issue}`,false);}
function lock(value) {
  busy = value;
  if (value) $('main').setAttribute('aria-busy','true');
  else $('main').removeAttribute('aria-busy');
  document.querySelectorAll('button').forEach(b => b.disabled = value);
  document.querySelectorAll('input:not(#conflict input)').forEach(i => i.readOnly = value);
}

function showConflict(draft,winner) {
  frame(`<div class="flex"><strong class="lab">${c.plan.name}</strong>${badge('Demo')}</div>
  <h1 aria-describedby="conflict-context notice">Your numbers were not saved</h1>
  <p id="conflict-context">${c.plan.exercise} · Set 1 of 1</p>
  <div class="values" role="group" aria-label="Unsaved draft">
    <label><span class="lab">Your kg</span><input id="kg" readonly></label>
    <label><span class="lab">Your reps</span><input id="reps" readonly></label>
  </div>
  <div id="notice" class="problem">Another tab logged this set:<b>${actual(winner)}</b><span id="effect">Continuing discards your draft. The logged set stays unchanged.</span><span id="read-error" hidden></span></div>
  <button type="button" class="btn" id="continue-saved" aria-describedby="effect">Continue from saved set</button>`,true,'conflict');
  for (const id of ['kg','reps']) $('#'+id).value = draft[id];
}

async function continueSaved() {
  lock(true);
  $('#status').textContent='';
  let session;
  try {
    session = await store.readSaved(c.id,c.setId);
  } catch {
    const message = 'Could not open the saved set. Your draft is still here.';
    $('#read-error').hidden=false;
    $('#read-error').textContent=message;
    $('#status').textContent=message;
    lock(false);
    $('#continue-saved').focus();
    return;
  }
  c = session;
  lock(false);
  if (c.phase === 'completed') historyView(c);
  else floor(false,true);
}

async function advance(action) {
  lock(true);
  try {
    await draftWrites;
    if (action === 'home' || action === 'history' || action === 'open') {
      if (action === 'home' && c?.phase === 'confirm' && $('#kg')) await store.change(c,'draft',c.draft);
      ({current:c,history:log} = await store.read());
      if (action === 'home') return home();
      if (action === 'history') return historyView();
      c ??= await store.start();
    } else {
      ({session:c} = await store.change(c,action,c.draft));
    }
    floor();
  } catch {
    alertUser('Could not save progress on this device. Try again.');
  } finally { lock(false); }
}

function edit(){
  const draft = {kg:$('#kg').value, reps:$('#reps').value};
  const session = c;
  c.draft = draft;
  for(const field of document.querySelectorAll('input'))field.removeAttribute('aria-invalid');
  $('#notice').textContent='';$('#commit').textContent='Log set →';
  draftWrites = draftWrites.then(() => store.change(session,'draft',draft)).catch(() => {
    if (!busy && c === session && c.draft === draft && $('#kg')) alertUser('Draft only on this screen. Keep it open and retry.');
  });
}

async function commit(action){
  const set = action === 'commit';
  const draft = c.draft;
  if (set) {
    const {invalid} = validate(draft);
    if (invalid) {
      const field=$('#'+invalid);field.setAttribute('aria-invalid','true');
      alertUser(invalid==='kg'?'Enter 0.01 to 999.99 kg, up to two decimal places.':'Enter 1 to 999 whole reps.');
      field.focus();return;
    }
  }
  lock(true);
  const keyButton=$('#'+action);$('#notice').textContent='';
  keyButton.textContent=set?'Saving set…':'Saving workout…';$('#status').textContent=keyButton.textContent;
  let saved;
  try {
    await draftWrites;
    saved = await store.change(c,action,draft);
  } catch {
    lock(false);
    $('#status').textContent='';keyButton.textContent=set?'Retry save':'Retry finish';keyButton.focus();
    alertUser(set?'Set not saved. Your numbers are still here.':'Workout not finished. Your logged set is safe.');return;
  }
  lock(false);
  $('#status').textContent='';
  if (saved.conflict) return showConflict(draft,saved.conflict);
  c = saved.session;
  if (c.phase === 'completed') {
    if (set) return historyView(c);
    frame(`<h1>Nice work!</h1>${record(c)}${issue}${button('history','View saved history →')}`,false);
    $('#status').textContent='Workout saved to History.';
  } else {
    floor(saved.fresh);
    const r = c.result;
    $('#status').textContent=saved.fresh ? `Set saved. ${actual(r)}. ${title(r)} Rest started.` : '';
  }
}
document.addEventListener('input',e=>{if(e.target.matches('input:not([readonly])')&&!busy)edit()});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  const id=b.dataset.field;
  if(id){const field=$('#'+id);const value=Number(field.value.replace(',','.'))||0;field.value=Math.round((value+Number(b.dataset.step)*(id==='kg'?2.5:1))*100)/100;edit();$('#status').textContent=field.value+' '+id;return;}
  switch(b.id){
    case 'retry-boot':return boot();
    case 'home':case 'history':case 'open':case 'start':case 'end':case 'cancel':case 'stop':return advance(b.id);
    case 'commit':case 'finish':return commit(b.id);
    case 'continue-saved':return continueSaved();
  }
});
for (const event of ['online','offline']) addEventListener(event, () => {
  for (const badge of document.querySelectorAll('[data-online-label]')) badge.textContent = badge.dataset.onlineLabel + offline();
});

async function boot() {
  lock(true);
  try {
    store ??= await openWorkoutStore();
    ({current:c,history:log}=await store.read());
    home();
  } catch {
    frame(`<h1>Spottr</h1>${issue}${button('retry-boot','Try again')}`,false,'home');
    alertUser('Could not save progress on this device. Try again.');
  } finally { lock(false); }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline shell unavailable',error));
}
boot();
