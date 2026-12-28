import {demo, orderedExercises, plannedSet, savedSetId, validate} from './workout.mjs';
import {openWorkoutStore} from './save.mjs';
import {escape, label, strips} from './queue.mjs';

const $ = selector => document.querySelector(selector);
let store, c, log = [], busy = false;
let draftWrites = Promise.resolve();
let sheet, feedback='', pendingNavigation=false, returnFocus, closingSheet=false;
const target = p => `${p.targetKg} kg × ${p.targetReps} reps`;
const plan = () => plannedSet(c);
const progress = p => `Set ${p.number} of ${p.count}`;
const queueButton = () => c.lineup?button('queue','Set queue ↗','queueBtn'):'';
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
function frame(body,floor=true,id='',subview){
  sheet = subview;
  const head=`<div class="flex">${sheet?button('back','← Back','link'):button('home','↙ Home','link')}<strong class="lab">Upper body</strong>${badge('Demo')}</div>`;
  $('main').innerHTML=`<section id="${id}" class="${sheet==='queue'?'sheet':floor?'floor':''}"><div class="wrap">${id?'':head}${body}</div></section>`;
  const h=$('h1');h.tabIndex=-1;h.focus({preventScroll:true});scrollTo(0,0);document.title=h.innerText+' · Spottr';tick();
}
const offline=()=> !navigator.onLine?' · Offline':'';
const phases={ready:'Ready',active:'Set in progress',confirm:'Check actuals',rest:'Resting',finish:'Ready to finish'};
function home(){
  const p = c && plan();
  frame(`<div class="flex"><b class="brand">spottr<span>.</span></b>${badge('Fictional demo')}</div>
  <div class="grid"><div class="hero"><div class="art"><img src="spot.svg" alt=""><strong class="lab">${c?'In progress':'Demo template'}</strong><h1>Upper <br>body</h1><b class="place">Foundry</b><div class="count">${c?p?`${escape(p.exercise)}<br>${progress(p)}`:'Ready to finish':'Chest press<br>Set 1 of 3'}</div></div>${button('open',(c?'Resume':'Start')+' workout →')}</div>
  <div class="days"><h2>${c?phases[c.phase]:'Today’s target'}</h2><p>${c?'Started '+date(c.start):target(demo)} · On this device</p></div>
  <div class="recent"><div class="flex"><h2>Last workout</h2>${button('history','History →','link')}</div>${log.length?entry(log[0]):'<p>No finished workouts yet.</p>'}${issue}</div></div>`,false,'home');
}
function input(id,label,mode){return `<div><label for="${id}"><span class="lab">${label}</span><input id="${id}" inputmode="${mode}" autocomplete="off" aria-describedby="notice"></label><div class="steps">${[-1,1].map(n=>`<button class="alt" data-field="${id}" data-step="${n}" aria-label="${n<0?'Decrease':'Increase'} ${id} by ${id==='kg'?'2.5':'1'}">${n<0?'−':'+'}</button>`).join('')}</div></div>`;}
function floor(fresh=false,reconciled=false){
  const p = plan(), name = escape(p?.exercise), set = p && progress(p);
  const note = feedback?`<p class="feedback">${escape(feedback)}</p>`:'';
  feedback = '';
  switch(c.phase){
    case 'ready':return frame(`<strong class="lab">Ready · ${set}</strong><h1>${name}</h1>${note}${p.exerciseId===demo.exerciseId?setup:`<div class="setup"><span>${escape(p.setup)}</span></div>`}<div class="load"><strong class="lab">Target</strong><div>${escape(p.targetKg)}<em> kg</em> × ${escape(p.targetReps)}<em> reps</em></div></div>${issue}${button('start','Start set →')}${c.lineup?`<div class="tools">${button('pass','Skip set','link')}${button('skip','Skip exercise','link')}${queueButton()}</div>`:''}`);
    case 'active':return frame(`<strong class="lab">Lifting · ${set}</strong><h1>${name}</h1>${clock('Set elapsed')}<p>Target: ${escape(target(p))}</p>${issue}${button('end','End set')}`);
    case 'confirm':
      frame(`<h1>Confirm set</h1><p>${name} · ${set} · ${duration(c.ended-c.started)}</p><div class="values">${input('kg','Actual kg','decimal')}${input('reps','Reps','numeric')}</div><p>Plan: ${escape(target(p))}</p>${issue}${button('commit','Log set →')}${button('cancel','Back to set','link')}`);
      for(const id of ['kg','reps'])$('#'+id).value=c.draft[id];return;
    case 'rest': {
      const r = c.result;
      const last = plannedSet(c,savedSetId(c));
      return frame(`<h1>Rest</h1>${clock('Elapsed · No auto-stop')}<p>${c.lineup?escape(label(last))+'<br>':escape(last.exercise)+' · '}${actual(r)}${reconciled?'':' saved'}</p>${!reconciled&&title(r)?`<div class="card gold"><div class="award" ${fresh?'':'style="animation:none"'}>${trophy}${title(r)}</div>${r.weight?`<div class="row"><span>Weight PR · ${r.kg} kg<small>Previous best ${r.best.kg} kg</small></span></div>`:''}${r.volume?`<div class="row"><span>Set volume PR · ${r.total} kg<small>${r.kg} × ${r.reps} · Previous best ${r.best.total} kg</small></span></div>`:''}</div>`:''}${c.lineup?`<h2>${p?'Next: '+escape(label(p)):'Ready to finish'}</h2>`:''}${issue}${button('stop','Stop rest')}${c.lineup?queueButton():'<p>All sets logged · Finish when ready</p>'}`);
    }
    case 'finish':return frame(`<h1>Finish workout?</h1>${note}${record(c,reconciled)}${issue}${queueButton()}${button('finish','Finish & save')}`);
  }
}
function record(session,quiet=false){
  const rows = session.lineup ? orderedExercises(session) : [{exercise:session.plan.exercise,slots:[{id:session.setId,number:1}]}];
  const results = Object.values(session.results ?? {});
  const skipped = Object.values(session.marks ?? {}).filter(mark=>mark==='skipped').length;
  const volumeUnits = results.reduce((sum,r)=>sum+Math.round(r.total*100),0);
  const awards = r => !quiet&&title(r)?`<div class="row">${trophy}${r.weight&&r.volume?'Weight + set volume PRs':title(r)}</div>`:'';
  return `<p>${escape(session.plan.name)} · ${escape(session.plan.gym)}<br>${date(session.start)}</p><div class="card gold"><strong class="lab">${session.end?duration(session.end-session.start)+' · ':''}Total volume</strong><b class="totals">${volumeUnits/100} kg</b><p>${rows.length} exercise${rows.length===1?'':'s'} · ${results.length} set${results.length===1?'':'s'} logged · ${skipped} skipped</p>${session.lineup?'':results.map(awards).join('')}</div>${rows.map(row=>`<h2>${escape(row.exercise)}</h2><div class="card result">${row.slots.map(slot=>{
    const r = session.results?.[slot.id];
    return `<div class="row"><span>Set ${slot.number}</span><strong${r?' class="logged-actual"':''}>${r?actual(r):'Skipped'}</strong></div>${r&&session.lineup?awards(r):''}`;
  }).join('')}</div>`).join('')}`;
}
function entry(r,open=false){return `<details${open?' open':''}><summary><span>${escape(r.plan.name)} · ${escape(r.plan.gym)}<small>${date(r.start)}</small></span></summary><div class="record">${record(r,open)}</div></details>`;}
function historyView(saved){frame(`<h1>History</h1>${saved?entry(saved,true):log.map(r=>entry(r)).join('')||'<p>No finished workouts yet.</p>'}${issue}`,false);}

const canQueue = () => c?.lineup && ['ready','rest','finish'].includes(c.phase);
function renderSheet(kind){
  const p = plan();
  if (kind==='skip') {
    const row = c.lineup.find(row=>row.id===p.occurrenceId);
    const remaining = row.slots.filter(slot=>!c.marks[slot.id]).map(slot=>slot.number).join(', ');
    return frame(`<h1>Skip ${escape(p.exercise)}?</h1><p>Sets ${remaining} will be marked skipped. Logged sets stay put.</p><p>You can return from Set queue before finishing.</p>${issue}${button('keep','Keep exercise')}${button('omit','Skip exercise','queueBtn')}`,true,'','skip');
  }
  const rest = c.phase==='rest';
  frame(`<div class="board"><div class="coach"><div class="banner"><h1>Set queue</h1><img src="spot.svg" alt=""></div><p><b>This workout only.</b> Template unchanged.</p><p>Tap a set to ${rest?'line it up for after rest':'switch or return'}.</p>${issue}</div><ol>${strips(c)}</ol><div class="dock">${rest?`<div><b>Rest <span role="timer" aria-live="off"></span></b><small>${p?'Next: '+escape(label(p)):'No sets left'}</small></div>${button('stop','Stop rest')}`:button('close',p?'Back to set →':'Review workout →')}</div></div>`,true,'','queue');
}

function openSheet(kind){
  history.pushState({spottr:kind,session:c.id},'');
  renderSheet(kind);
}
function closeSheet(focus=sheet){
  if (closingSheet) return;
  returnFocus=focus;
  if (history.state?.spottr===sheet) {closingSheet=true;history.back();}
}

history.scrollRestoration='manual';
history.replaceState({spottr:'home'},'');
async function navigate(){
  if (busy) {pendingNavigation=true;return;}
  const state = history.state;
  const focus = state?.spottr==='floor' && (returnFocus ?? sheet);
  returnFocus = undefined;
  closingSheet = false;
  if (state?.spottr==='home' || !state?.session) return advance('home');
  lock(true);
  try {
    await draftWrites;
    ({current:c,history:log}=await store.read());
    if (c?.id!==state.session) {
      history.replaceState({spottr:'home'},'');
      return home();
    }
    if (canQueue() && (state.spottr==='queue' || state.spottr==='skip' && c.phase==='ready')) return renderSheet(state.spottr);
    floor();
    if (focus && focus!=='heading') $('#'+focus)?.focus();
  } catch { alertUser('Could not open progress on this device. Try again.'); }
  finally {lock(false);}
}
addEventListener('popstate',navigate);
addEventListener('keydown',event=>{
  if (event.key==='Escape' && sheet && !busy && !closingSheet) {event.preventDefault();closeSheet();}
});

function stripPositions(){
  return new Map([...document.querySelectorAll('[data-strip]')].map(row=>[row.dataset.strip,row.getBoundingClientRect().top+scrollY]));
}
function focusMove(control){
  if (!control) return;
  control.focus({preventScroll:true});
  const row = control.closest('li');
  row.scrollIntoView({block:'nearest'});
  const dock = $('.dock');
  if (getComputedStyle(dock).position==='sticky') {
    const bottom = row.getBoundingClientRect().bottom, edge = dock.getBoundingClientRect().top;
    if (bottom>edge) scrollBy(0,bottom-edge+8);
  }
}

async function updateQueue(action,detail,control){
  const origin = sheet;
  const move = action==='move';
  const before = move && stripPositions();
  const p = plan();
  const findMove = () => [...document.querySelectorAll('[data-move]')].find(b=>b.dataset.occurrence===detail.id && Number(b.dataset.move)===detail.direction);
  lock(true);
  $('#status').textContent='';
  try {
    await draftWrites;
    const changed = await store.change(c,action,detail);
    if (changed.stale) {
      const previousId = c.id;
      ({current:c,history:log}=await store.read());
      if (c?.id!==previousId) {
        history.replaceState({spottr:'home'},'');
        home();
      } else if (origin==='queue' && canQueue()) {
        renderSheet('queue');
        if (move) focusMove(findMove());
        else [...document.querySelectorAll('[data-slot]:enabled')].find(b=>b.dataset.slot===detail?.id)?.focus();
      } else if (origin) {
        // Pop the invalidated decision/sheet and report on the live parent.
        closeSheet('heading');
        feedback = 'Workout changed in another view.';
        $('#status').textContent=feedback;
        return;
      } else floor();
      alertUser('Workout changed in another view.');
      return;
    }
    c = changed.session;
    if (move) {
      const position = c.order.indexOf(detail.id);
      const name = c.lineup.find(row=>row.id===detail.id).exercise;
      renderSheet('queue');
      focusMove(findMove());
      $('#status').textContent=`${name} moved to ${position+1} of ${c.order.length}. This workout only.`;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        for (const row of document.querySelectorAll('[data-strip]')) {
          const delta = before.get(row.dataset.strip) - row.getBoundingClientRect().top - scrollY;
          if (delta) row.animate([{transform:`translateY(${delta}px)`},{transform:'none'}],{duration:190,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      }
    } else {
      const news = action==='select'?`Selected ${label(plan())}`:action==='skip-set'?
        `${label(p)} skipped. Return from Set queue.`:action==='skip-exercise'?`${p.exercise} remaining sets skipped.`:'';
      if (action.startsWith('skip-')) feedback = news;
      $('#status').textContent=news;
      if (origin) closeSheet('heading');
      else floor();
    }
  } catch {
    lock(false);
    alertUser('Queue not saved. Try again.');
    control.focus();
  } finally {lock(false);}
}

function lock(value) {
  busy = value;
  if (value) $('main').setAttribute('aria-busy','true');
  else $('main').removeAttribute('aria-busy');
  if (value) document.querySelectorAll('button:enabled').forEach(b => {b.dataset.locked='';b.disabled=true;});
  else document.querySelectorAll('[data-locked]').forEach(b => {b.disabled=false;delete b.dataset.locked;});
  document.querySelectorAll('input:not(#conflict input)').forEach(i => i.readOnly = value);
  if (!value && pendingNavigation) {pendingNavigation=false;queueMicrotask(navigate);}
}

function showConflict(draft,winner) {
  frame(`<div class="flex"><strong class="lab">${escape(c.plan.name)}</strong>${badge('Demo')}</div>
  <h1 aria-describedby="conflict-context notice">Your numbers were not saved</h1>
  <p id="conflict-context">${escape(plan().exercise)} · ${progress(plan())}</p>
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
      if (action === 'home' && c?.phase === 'confirm' && $('#commit')) await store.change(c,'draft',c.draft);
      ({current:c,history:log} = await store.read());
      if (action === 'home') {history.replaceState({spottr:'home'},'');return home();}
      if (action === 'history') return historyView();
      c ??= await store.start();
      history.pushState({spottr:'floor',session:c.id},'');
    } else {
      const changed = await store.change(c,action,c.draft);
      if (changed.stale) throw new Error('Workout changed');
      c = changed.session;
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
  draftWrites = draftWrites.then(async () => {
    if ((await store.change(session,'draft',draft)).stale) throw new Error('Workout changed');
  }).catch(() => {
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
    if (saved.stale) throw new Error('Workout changed');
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
  const b=e.target.closest('button');if(!b||busy||closingSheet||b.disabled||b.getAttribute('aria-disabled')==='true')return;
  if (b.dataset.move) return updateQueue('move',{id:b.dataset.occurrence,direction:Number(b.dataset.move)},b);
  if (b.dataset.slot) return updateQueue('select',{id:b.dataset.slot},b);
  const id=b.dataset.field;
  if(id){const field=$('#'+id);const value=Number(field.value.replace(',','.'))||0;field.value=Math.round((value+Number(b.dataset.step)*(id==='kg'?2.5:1))*100)/100;edit();$('#status').textContent=field.value+' '+id;return;}
  switch(b.id){
    case 'retry-boot':return boot();
    case 'queue':case 'skip':return openSheet(b.id);
    case 'back':case 'keep':case 'close':return closeSheet();
    case 'pass':return updateQueue('skip-set',undefined,b);
    case 'omit':return updateQueue('skip-exercise',undefined,b);
    case 'stop':return c.lineup?updateQueue('stop',undefined,b):advance('stop');
    case 'home':case 'history':case 'open':case 'start':case 'end':case 'cancel':return advance(b.id);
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