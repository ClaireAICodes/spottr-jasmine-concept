import {displayLb,lbTarget} from './weight-entry.mjs';
import {displayWeight as weight,paintWeightUnit,weightMarkup} from './weight-view.mjs';
import {demo, plannedSet, savedSetId, validate} from './workout.mjs';
import {DatabaseUpgradeBlocked, ShellAdmissionUnverified, StartupRecoveryUnverified, WorkoutExerciseUnavailable, WorkoutTemplateUnavailable, openWorkoutStore} from './save.mjs';
import {escape, label, strips} from './queue.mjs';
import {templateOffer} from './template.mjs';
import {copyConflict, orderReview, receipt, scopeNote, target, targetSlip} from './template-view.mjs';

import {summarize} from './summary.mjs';
import {entry, ledger, metadata, score} from './closeout.mjs';
import {gymViews, homeGymTag} from './gym-view.mjs';

import {exerciseViews} from './exercise-view.mjs';
import {localMediaViewer} from './local-media-viewer.mjs';
import {mountSetupFrames} from './exercise-setup-frames.mjs';
import {primaryRail, primaryTabs} from './primary-rail.mjs';
import {workoutRoutes, workoutViews} from './workouts-view.mjs';
import {mountInstall} from './install-guidance.mjs';
import {exportMarkup, formatBytes, mountExport} from './backup-export-view.mjs';
import {localRestore,joinRestorePresence,restoreMarkup,mountRestore} from './backup-restore-view.mjs';
import {restoreCapability} from './restore-admission.mjs';
import {workoutPreferencesMarkup,mountWorkoutPreferences} from './workout-preferences-view.mjs';

const $ = selector => document.querySelector(selector);
const shortFloor = matchMedia('(max-height:650px)');
let store, c, future, previewError, log = [], busy = false;
let copyWrite, presented, editSlot, adjustUnit, freshReceipt=false;
let uncertainFinish;
let draftWrites = Promise.resolve();
let sheet, feedback='', pendingNavigation=false, returnFocus, closingSheet=false;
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
const actual = (r,load) => `${load} × ${r.reps} ${r.reps===1?'rep':'reps'}`;
const title = r => r.weight && r.volume ? 'Double PR!' : r.weight ? 'Weight PR!' : r.volume ? 'Set volume PR!' : '';
function restRecords(r,celebrate) {
  if (!r.weight && !r.volume) return '';
  return `<div class="${celebrate?'card gold':'quiet-pr'}">${celebrate?`<div class="award">${trophy}${title(r)}</div>`:''}
    ${r.weight?`<div class="row"><span>Weight PR · ${weightMarkup(r.kg)}<small>Previous best ${weightMarkup(r.best.kg)}</small></span></div>`:''}
    ${r.volume?`<div class="row"><span>Set volume PR · ${weightMarkup(r.total)}<small>${actual(r,weightMarkup(r.kg))} · Previous best ${weightMarkup(r.best.total)}</small></span></div>`:''}</div>`;
}
const clock = label => `<div class="clock"><strong class="lab">${label}</strong><div role="timer" aria-live="off"></div></div>`;
function tick(){
  const face=$('[role=timer]'); if(!face)return;
  const elapsed=Date.now()-(c.phase==='rest'?c.saved:c.started);
  const time=duration(elapsed);
  if(face.textContent!==time)face.textContent=time;
  face.classList.toggle('long',time.length>5);
  const caption=face.parentElement.querySelector('.rest-minute-mark');
  if(caption) {
    const minutes=Math.max(0,Math.floor(elapsed/60_000));
    const text=minutes===0?'Under a minute':minutes===1?'1 full minute':`${minutes} full minutes`;
    if(caption.textContent!==text) caption.textContent=text;
  }
}
setInterval(tick,500);
function overloadCue(last, result) {
  if (!last || !result) return;
  const {invalid,weightUnits,reps} = validate({kg:String(last.targetKg),reps:String(last.targetReps)});
  if (invalid) return;
  const kg=weightUnits/100;
  const extra=result.reps-reps;
  if (result.kg===kg && extra>0) return `${extra} more ${extra===1?'rep':'reps'} than planned`;
  if (result.reps===reps && result.kg>kg) return 'Heavier than planned';
}
async function showRestPreferences(face, cue, announce) {
  // An optional read must never delay Rest or update a screen the user left.
  let unit='kg';
  try {
    const {preferences}=await store.readWorkoutPreferences();
    if(!face.isConnected) return;
    unit=preferences.weightUnit;
    paintWeightUnit(face.closest('.wrap'),unit);
    if(preferences.restMinuteMarks===true) {
      const caption=document.createElement('small');
      caption.className='rest-minute-mark';
      face.after(caption);
      tick();
    }
    if(cue && preferences.overloadCues===true) {
      const line=document.createElement('p');
      line.textContent=cue;
      // On short screens don't put optional copy ahead of manual Stop.
      const after=shortFloor.matches?$('.rest-actions') ?? $('#stop'):$('#rest-actual');
      after.after(line);
    }
  } catch { /* Leave the existing clock and controls available. */ }
  if(face.isConnected) announce?.(unit);
}
function readySetup(p, hasFrames) {
  const notes = p.setup || '';
  const long = notes.length > 96 || notes.split('\n').length > 2;
  if (long) {
    const preview = notes.trim().replace(/\s+/gu,' ');
    const excerpt = Array.from(preview).slice(0,64).join('').trimEnd();
    return `<details class="ready-notes"><summary><span><strong>Setup notes</strong><span dir="auto">${escape(excerpt)}${excerpt!==preview?'…':''}</span></span></summary><p class="exercise-notes" dir="auto">${escape(notes)}</p></details>`;
  }
  const art = !hasFrames && p.exerciseId===demo.exerciseId;
  return notes || art ? `<div class="setup ready-setup">${art?'<img alt="" src="press.svg">':''}<span dir="auto">${escape(notes)}</span></div>` : '';
}
const issue='<div id="notice" role="alert"></div>';
function alertUser(message){const box=$('#notice');box.className='problem';box.textContent=message;}
function revealRecovery(alert) {
  // Focus the message without adding it to the regular Tab order.
  alert.tabIndex=-1;
  alert.focus({preventScroll:true});
  alert.scrollIntoView({block:'center',behavior:'instant'});
}
const mediaViewer = localMediaViewer();
let disposeReadyFrames, disposeExport, restoreScreen;
function frame(body,floor=true,id='',subview,viewClass='',primary){
  restoreScreen?.dispose();
  restoreScreen=undefined;
  disposeExport?.();
  disposeExport=undefined;
  mediaViewer.dispose();
  disposeReadyFrames?.();
  disposeReadyFrames=undefined;
  library.disposeFrames();
  sheet = subview;
  presented = undefined;
  const parent=history.state?.fromPrimary;
  const backLabel=primary && primaryTabs.includes(parent) && parent!=='home'?`← Back to ${parent[0].toUpperCase()+parent.slice(1)}`:'↙ Home';
  const personal=floor && c?.source?.origin==='personal';
  const head=`<div class="flex">${sheet?button('back','← Back','link'):button('home',backLabel,'link')}${floor?`<strong class="lab">${escape(c?.plan?.name ?? 'Upper body')}</strong>`:''}${badge(primary==='workouts'||personal?'On this device':'Demo')}</div>`;
  $('main').innerHTML=`<section id="${id}" class="${sheet==='queue'?'sheet':sheet==='review'?'floor template-review':floor?'floor':''} ${viewClass}"><div class="wrap">${id?'':head}${body}</div></section>`;
  document.body.classList.toggle('with-primary-rail',!!primary);
  primaryRail(primary,openPrimary);
  $('main').scrollTop=0;
  const h=$('h1');h.tabIndex=-1;h.focus({preventScroll:true});scrollTo(0,0);document.title=h.innerText+' · Spottr';tick();
}
const offline=()=> !navigator.onLine?' · Offline':'';
const phases={ready:'Ready',active:'Set in progress',confirm:'Check actuals',rest:'Resting',finish:'Ready to finish'};
const gyms = gymViews({getStore:()=>store, frame, reveal:revealRecovery, navigate});
const library = exerciseViews({getStore:()=>store,frame,navigate,reveal:revealRecovery,mediaViewer,rememberPicker:(key,query)=>workouts.rememberPicker(key,query),pick:(route,row)=>workouts.pick(route,row)});
const workouts = workoutViews({getStore:()=>store,frame,navigate,reveal:revealRecovery,openDemo:()=>advance('open'),openPersonal});

async function openPersonal(row,resumeOnly) {
  if (busy) return;
  lock(true);
  try {
    const result=resumeOnly ? {status:'active',session:(await store.read()).current} :
      await store.startPersonal(row.id,row.revision);
    if (pendingNavigation) return;
    if (!result.session) return result.status==='active' ? 'ended' : result.status;
    c=result.session;
    const failed=result.status==='active' && await preferenceUnavailable();
    if (pendingNavigation) return;
    history.pushState({spottr:'floor',session:c.id},'');
    floor();
    if (failed) alertUser(missingPreference);
  } finally {lock(false);}
}
const repairNeeded = error => error instanceof WorkoutExerciseUnavailable || error instanceof WorkoutTemplateUnavailable;
const repairMessage = 'This workout needs repair before it can start. Its template or a linked exercise is unavailable.';
async function refreshHome() {
  ({current:c,history:log}=await store.read());
  future = previewError = undefined;
  if (!c) {
    try {future = await store.readTemplatePreview();}
    catch (error) {previewError = error;}
  }
}
function restorePrimary({id,y}) {
  $('main').scrollTop=y ?? 0;
  const target=document.getElementById(id);
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest',behavior:'instant'});
}
function openPrimary(tab, id=`rail-${tab}`) {
  if (busy || closingSheet) return;
  const state=history.state;
  if (state?.spottr===tab) return;
  if (tab==='home' && state?.fromPrimary==='home') return history.back();
  if (primaryTabs.includes(state?.spottr)) {
    history.replaceState({...state,returnTo:{id,y:$('main').scrollTop}},'');
  }
  history.pushState({spottr:tab,fromPrimary:primaryTabs.includes(state?.spottr)?state.spottr:undefined,
    ...(tab==='home' && state?.spottr==='exercises'?{returnTo:{id:'rail-exercises',y:0}}:{}),
    ...(tab==='history' && state?.spottr==='receipt'?{session:state.session}:{})},'');
  return navigate();
}
function home(){
  $('#status').textContent='';
  const p = c && plan();
  const first = future?.rows[0];
  const personal = c?.source?.origin==='personal';
  const spaciousTitle = personal && c.plan.name.length > 24;
  const workoutGym = personal ? c.plan.gym : undefined;
  frame(`<div class="flex home-nav"><b class="brand">spottr<span>.</span></b>${button('settings','Settings','link')}${badge(c?.source?.origin==='personal'?'On this device':'Fictional demo')}</div>
  <div class="grid"><div class="hero"><div class="art${personal?' art-personal':''}${spaciousTitle?' art-full-title':''}">${spaciousTitle?'':'<img src="spot.svg" alt="">'}${personal?'<div class="art-copy">':''}<strong class="lab">${c?'In progress':'Demo template'}</strong><h1>${personal?escape(c.plan.name):'Upper <br>body'}</h1><b class="place">${escape(c?.plan?.gym ?? 'Foundry')}</b><div class="count">${c?p?`${escape(p.exercise)}<br>${progress(p)}`:'Ready to finish':first?`${escape(first.exercise)}<br>Set 1 of ${first.slots.length}`:'Workout unavailable'}</div>${personal?'</div>':''}</div>${c || first?button('open',(c?'Resume':'Start')+' workout →'):repairNeeded(previewError)?'':button('retry-preview','Retry workout preview','link')}</div>
  <div class="days">${homeGymTag(workoutGym)}<h2>${c?phases[c.phase]:'Today’s target'}</h2><p>${c?'Started '+date(c.start):first?target(first.slots[0]):'No target available'} · On this device</p></div>
  <div class="recent"><div class="flex"><h2>Last workout</h2>${button('history','History →','link')}</div>${log.length?archived(log[0]):'<p>No finished workouts yet.</p>'}${issue}</div></div>`,false,'home',undefined,'','home');
  if (previewError) alertUser(repairNeeded(previewError)?repairMessage:'Could not load the next workout. Try again.');
  gyms.fillHomeTag(workoutGym);
  if (log.length) localizeWeights($('.recent'));
}
function homeReadFailure(){
  $('#status').textContent='';
  frame(`<div class="flex home-nav"><b class="brand">spottr<span>.</span></b>${badge('Fictional demo')}</div>
    <h1>Home</h1>${issue}<div>${button('retry-home','Retry','link')}</div>`,false,'home',undefined,'','home');
  alertUser('Couldn’t load Home on this device. Try again.');
  revealRecovery($('#notice'));
}
async function preferredUnit() {
  try {return (await store.readWorkoutPreferences()).preferences.weightUnit;}
  catch {return 'kg';} // An unavailable preference must not stop a workout.
}
const localizeWeights = scope => void preferredUnit().then(unit=>paintWeightUnit(scope,unit));
const floorTarget = (p,unit) => `${weight(p.targetKg,unit)} ${unit} × ${p.targetReps} reps`;
const fieldUnit = () => (sheet==='adjust'?adjustUnit:c.draft?.unit) ?? 'kg';
const canonicalWeight = (raw,unit) => unit==='lb'?lbTarget(raw,plan().targetKg):{kg:raw,rounded:false};
function updateWeightPreview() {
  const preview = $('#weight-normalization');
  if (!preview) return;
  const value = canonicalWeight($('#kg').value,fieldUnit());
  preview.textContent = value?.rounded ? `Saves as ${value.kg} kg` : '';
  preview.hidden = !value?.rounded;
}
const weightPreview = '<p id="weight-normalization" role="status" hidden></p>';
function input(id,label,mode,unit='kg'){return `<div><label for="${id}"><span class="lab">${label}</span><input id="${id}" inputmode="${mode}" autocomplete="off" aria-describedby="${id==='kg'?'notice weight-normalization':'notice'}"></label><div class="steps">${[-1,1].map(n=>`<button class="alt" data-field="${id}" data-step="${n}" aria-label="${n<0?'Decrease':'Increase'} ${id==='kg'?(unit==='lb'?'weight by about 5.51 lb (2.5 kg)':'kg by 2.5'):'reps by 1'}">${n<0?'−':'+'}</button>`).join('')}</div></div>`;}
function fillTargetSlip(localize=true) {
  const area = $('#target-copy');
  if (!area) return;
  presented = templateOffer(c,c.phase);
  const slot = presented && plannedSet(c,presented.slotId);
  const personalPlan = c.source?.origin==='personal'?c.plan:undefined;
  area.innerHTML = c.sourceBlocked ? copyConflict(c.phase,c.sourceBlocked,personalPlan) : targetSlip(presented,slot && label(slot),freshReceipt,personalPlan);
  freshReceipt=false;
  if(localize) localizeWeights(c.phase==='rest'?area.closest('.wrap'):area);
}
function placeReadySlip() {
  const slip = $('#target-copy'), start = $('#start'), tools = $('.tools');
  if (!slip || !start || !tools) return;
  const focus = slip.contains(document.activeElement) && document.activeElement;
  // Keep DOM and keyboard order aligned with the short-screen layout.
  if (shortFloor.matches) tools.after(slip);
  else start.before(slip);
  if (focus) focus.focus({preventScroll:true});
}
shortFloor.addEventListener('change',placeReadySlip);
function floor(celebrate=false,reconciled=false,freshLog=false,announce){
  const p = plan(), name = escape(p?.exercise), set = p && progress(p);
  const note = feedback?`<p class="feedback">${escape(feedback)}</p>`:'';
  feedback = '';
  switch(c.phase){
    case 'ready': {
      const items = c.lineup?.find(row=>row.id===p.occurrenceId)?.media ?? [];
      const frames = items.length ? '<div class="ready-frames" role="region" aria-labelledby="exercise-setup-title"></div>' : '';
      frame(`<strong class="lab">Ready · ${set}</strong><h1>${name}</h1>${note}${readySetup(p,!!frames)}${frames}<div class="load"><div class="flex target-heading"><strong class="lab">Target</strong>${c.lineup?button('adjust','Adjust','adjust'):''}</div><div id="ready-target"><span>${p.targetKg}</span><em> kg</em> × ${p.targetReps}<em> reps</em></div></div>${issue}<div id="target-copy"></div>${button('start','Start set →')}${c.lineup?`<div class="tools">${button('pass','Skip set','link')}${button('skip','Skip exercise','link')}${queueButton()}</div>`:''}`,true,'',undefined,'ready');
      if (frames) disposeReadyFrames=mountSetupFrames($('.ready-frames'),items,{viewer:mediaViewer,readAsset:key=>store.readMediaAsset(key)});
      const readout = $('#ready-target');
      void preferredUnit().then(unit=>{
        if (!readout.isConnected || unit!=='lb') return;
        readout.firstElementChild.textContent=displayLb(p.targetKg);
        readout.querySelector('em').textContent=' lb';
      });
      placeReadySlip();fillTargetSlip();return;
    }
    case 'active':return frame(`<strong class="lab">Lifting · ${set}</strong><h1>${name}</h1>${clock('Set elapsed')}<p>Target: ${escape(target(p))}</p>${issue}${button('end','End set')}`);
    case 'confirm': {
      const unit = c.draft.unit ?? 'kg';
      frame(`<h1>Confirm set</h1><p class="floor-identity">${name} · ${set} · ${duration(c.ended-c.started)}</p><div class="values">${input('kg',`Actual ${unit}`,'decimal',unit)}${input('reps','Reps','numeric')}</div>${weightPreview}<p>Plan: ${floorTarget(p,unit)}</p>${issue}${button('commit','Log set →')}${button('cancel','Back to set','link')}`);
      for(const id of ['kg','reps'])$('#'+id).value=c.draft[id];
      updateWeightPreview();return;
    }
    case 'rest': {
      const r = c.result;
      const last = plannedSet(c,savedSetId(c));
      frame(`<h1>Rest</h1>${clock('Elapsed · No auto-stop')}<p id="rest-actual" class="floor-identity">${c.lineup?escape(label(last))+'<br>':escape(last.exercise)+' · '}${actual(r,weightMarkup(r.kg))}${reconciled?'':' saved'}</p>${reconciled?'':restRecords(r,celebrate)}${c.lineup?`<h2 class="floor-identity">${p?'Next: '+escape(label(p)):'Ready to finish'}</h2>`:''}${issue}${c.lineup?`<div class="rest-actions">${button('stop','Stop rest')}${queueButton()}</div>`:`${button('stop','Stop rest')}<p>All sets logged · Finish when ready</p>`}<div id="target-copy"></div>`);
      // The saved slot retains its frozen plan and Ready-only adjustment; the cursor has moved on.
      if (!reconciled) fillTargetSlip(false);
      void showRestPreferences($('.clock [role=timer]'),freshLog?overloadCue(last,r):undefined,announce);
      return;
    }
    case 'finish':return finishView(note);
  }
}
const cannotRead = 'Could not load this workout. Try again.';
const retryRead = button('retry-history','Retry read','link');
function finishView(note) {
  const vm = summarize(c);
  const ready = vm.status==='ready';
  frame(`<h1>Finish workout?</h1>${note}${ready?metadata(vm)+score(vm,duration):''}${queueButton()}${issue}${ready?
    button('finish','Finish & save')+`<details class="closeout-review"><summary>Review sets</summary>${ledger(vm)}</details>`:
    vm.status==='pending'?'<p>Return to Set queue to resolve remaining sets.</p>':retryRead}`,true,'',undefined,'closeout');
  if (ready) localizeWeights($('.closeout'));
  if (vm.status==='invalid') alertUser(cannotRead);
}
function archived(session, options) {
  return entry(session,summarize(session),duration,options);
}
function historyView(selected,quiet=false,error=false) {
  const found = selected && log.some(row=>row.id===selected);
  frame(`<h1>History</h1>${issue}${error || selected&&!found?retryRead:log.map(row=>archived(row,{open:row.id===selected,quiet})).join('')||'<p>No finished workouts yet.</p>'}`,
    false,'',undefined,'closeout archive','history');
  if (error || selected&&!found) {alertUser(cannotRead);return revealRecovery($('#notice'));}
  if (log.length) localizeWeights($('.closeout'));
  if (found && !quiet) {
    const row = $('details[open] summary');
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'nearest',behavior:'instant'});
  }
}
function receiptView(session,fresh=false) {
  const vm = summarize(session);
  if (vm.status!=='ready' || vm.durationMs===null) {
    frame(`<h1>Workout unavailable</h1>${issue}${retryRead}`,false,'',undefined,'closeout');
    alertUser(cannotRead);return revealRecovery($('#notice'));
  }
  frame(`<h1>Workout saved</h1>${metadata(vm)}${score(vm,duration,{fresh,receipt:true})}${issue}${button('history','View saved history →')}
    <details class="closeout-review"><summary>Review sets</summary>${ledger(vm)}</details>`,false,'',undefined,'closeout');
  localizeWeights($('.closeout'));
}
function showReceipt(session,fresh=false) {
  // A Back requested during the write already owns the destination.
  if (history.state?.spottr!=='floor' || history.state.session!==session.id) return;
  history.replaceState({spottr:'receipt',session:session.id},'');
  receiptView(session,fresh);
  $('#status').textContent='Workout saved to History.';
}
function showReconciledHistory(session) {
  if (history.state?.spottr!=='floor' || history.state.session!==session.id) return;
  history.replaceState({spottr:'history',session:session.id,quiet:true},'');
  // This read follows the exact reconciled set read; never replay feedback.
  return navigate();
}

const canQueue = () => c?.lineup && ['ready','rest','finish'].includes(c.phase);
function restDock(p) {
  return `<div class="dock"><div><b>Rest <span role="timer" aria-live="off"></span></b><small>${p?'Next: '+escape(label(p)):'No sets left'}</small></div>${button('stop','Stop rest')}</div>`;
}
function renderSheet(kind,unit){
  const p = plan();
  if (kind==='adjust') {
    editSlot = p.id;
    adjustUnit = unit;
    const sourceRow = !c.sourceBlocked && c.source?.rows.find(row=>row.key===c.lineup.find(row=>row.id===p.occurrenceId).sourceKey);
    const original = sourceRow?.slots?.find(slot=>slot.key===p.sourceKey);
    frame(`<h1>Adjust target</h1><p class="floor-identity">${escape(label(p))} · This workout only</p><div class="values">${input('kg',`Target ${unit}`,'decimal',unit)}${input('reps','Target reps','numeric')}</div>${weightPreview}${original?`<p>${c.source.origin==='personal'?'Original plan':'Template'}: ${floorTarget(original,unit)}.${c.source.origin==='personal'?'':' You can update it separately.'}</p>`:''}${issue}${button('apply','Apply to this set')}`,true,'','adjust');
    $('#kg').value=weight(p.targetKg,unit);$('#reps').value=p.targetReps;
    return;
  }
  if (kind==='review') {
    const offer = templateOffer(c,'order');
    const panel = c.sourceBlocked ? `<h1>Save this order?</h1>${copyConflict('order',c.sourceBlocked,c.source?.origin==='personal'?c.plan:undefined)}${button('continue-review','Continue workout','link')}` :
      offer ? orderReview(c,offer) : `<h1>Save this order?</h1><p>There’s no order change to save.</p>${button('continue-review','Continue workout','link')}`;
    frame(`${panel}${issue}${c.phase==='rest'?restDock(p):''}`,true,'','review');
    presented=offer;
    return;
  }
  if (kind==='skip') {
    const row = c.lineup.find(row=>row.id===p.occurrenceId);
    const remaining = row.slots.filter(slot=>!c.marks[slot.id]).map(slot=>slot.number).join(', ');
    return frame(`<h1>Skip ${escape(p.exercise)}?</h1><p>Sets ${remaining} will be marked skipped. Logged sets stay put.</p><p>You can return from Set queue before finishing.</p>${issue}${button('keep','Keep exercise')}${button('omit','Skip exercise','queueBtn')}`,true,'','skip');
  }
  const rest = c.phase==='rest';
  const order = templateOffer(c,'order');
  const coach = c.orderDecision==='saved' ? `<p>${receipt('Template order saved',freshReceipt)}</p>` :
    '<p><b>This workout only.</b> Template unchanged.</p>';
  freshReceipt=false;
  frame(`<div class="board"><div class="coach"><div class="banner"><h1>Set queue</h1><img src="spot.svg" alt=""></div>${coach}${order?button('review','Review order for next time →','outline'):''}<p>Tap a set to ${rest?'line it up for after rest':'switch or return'}.</p>${issue}</div><ol>${strips(c)}</ol>${rest?restDock(p):`<div class="dock">${button('close',p?'Back to set →':'Review workout →')}</div>`}</div>`,true,'','queue');
  localizeWeights($('.board'));
}

async function openSheet(kind){
  let unit;
  if (kind==='adjust') {
    lock(true);
    unit = await preferredUnit();
    const navigating = pendingNavigation;
    lock(false);
    if (navigating) return;
  }
  history.pushState({spottr:kind,session:c.id},'');
  renderSheet(kind,unit);
}
function closeSheet(focus=sheet,steps=1){
  if (closingSheet) return;
  returnFocus=focus;
  if (history.state?.spottr===sheet) {closingSheet=true;history.go(-steps);}
}

history.scrollRestoration='manual';
const gymRoutes = ['gyms','gym-editor'];
const retainedRoute = state => gymRoutes.includes(state?.spottr) || ['exercises','exercise','exercise-new','exercise-edit','exercise-copy'].includes(state?.spottr) ||
  workoutRoutes.includes(state?.spottr) ||
  ['history','settings'].includes(state?.spottr) && ['exercises','workouts'].includes(state.fromPrimary);
if (!retainedRoute(history.state)) history.replaceState({spottr:'home'},'');
const missingPreference = 'Could not read PR celebrations on this device.';
function settingsView() {
  frame(`<h1>Settings</h1><div class="settings-layout"><div class="backup-box local-backup">
    <h2>Your local data</h2><p id="media-size" role="status">Measuring stored media…</p>
    <p>Stored photos, videos and their previews, including media kept with workouts.</p>
    ${button('export-open','Export backup')}
    ${localRestore?'<div id="restore-admission" role="status">Checking Restore availability…</div>':''}
    </div><div class="settings-utilities"><div class="backup-box" id="install-guidance"><h2>Install Spottr</h2>
    <p role="status" tabindex="-1"></p><button class="btn" hidden>Install</button>
    <p>Installation is not a backup or a guarantee of offline readiness. Another browser or app container can have separate data.</p>
    </div><div class="preference"><h2>Personal records</h2>
    <p id="pr-hint">Turn off the trophy and stamp during rest. Weight and set volume PRs are always tracked and shown in History.</p>
    ${issue}<div id="preference-control"></div><p id="preference-status" role="status"></p></div>
    ${workoutPreferencesMarkup}</div></div>`,false,'',undefined,'settings','settings');
  $('#status').textContent='';
  mountInstall($('#install-guidance'));
  mountWorkoutPreferences($('.workout-preferences'),store);
  checkRestoreSettings();
  const media=$('#media-size');
  store.readMediaBytes().then(size=>{
    if (media.isConnected) media.textContent=`${formatBytes(size)} of stored media`;
  },()=>{
    if (media.isConnected) media.textContent='Media size unavailable';
  });
  return changePreference();
}
function exportView() {
  frame(exportMarkup,false,'backup-export',undefined,'backup-export');
  disposeExport=mountExport($('#backup-export'),()=>history.back());
}
let restorePresence=false;
const checkRestoreCapability=()=>restoreCapability(store,restorePresence);
let settingsAdmission=0;
async function checkRestoreSettings() {
  const slot=$('#restore-admission');
  if(!slot) return;
  const attempt=++settingsAdmission;
  slot.textContent='Checking Restore availability…';
  let allowed;
  try {allowed=await checkRestoreCapability();}
  catch(error) {
    if(error?.code==='unknown') return location.reload();
    allowed=false;
  }
  if(!slot.isConnected || attempt!==settingsAdmission) return;
  if(allowed) {
    slot.innerHTML=button('restore-open','Restore from file','alt');
    if(history.state?.returnTo?.id==='restore-open') restorePrimary(history.state.returnTo);
  } else slot.textContent='Restore unavailable. Spottr can’t confirm safe replacement here.';
}
function restoreView() {
  frame(restoreMarkup,false,'backup-restore',undefined,'backup-export backup-restore');
  restoreScreen=mountRestore($('#restore-content'),{
    leave:()=>history.back(),
    exportFirst:()=>{
      history.replaceState({spottr:'backup-export'},'');
      exportView();
    },
    reopen:()=>{
      history.replaceState({spottr:'home'},'');
      location.reload();
    },
    ownsShell:store.ownsShell,
    checkCapability:checkRestoreCapability,
    checkActive:async()=>!!(await store.read()).current
  });
}
async function changePreference(control) {
  const panel = $('.preference');
  const area = $('#preference-control');
  const message = $('#preference-status');
  const notice = $('#notice');
  const onScreen = () => panel.isConnected && history.state?.spottr==='settings';
  const writing = control?.id==='pr-celebrations';
  const expected = writing && control.getAttribute('aria-checked')==='true';
  const state = enabled => enabled?'On':'Off';
  const renderSwitch = enabled => {
    if (!writing) area.innerHTML='<button type="button" id="pr-celebrations" role="switch" aria-label="PR celebrations" aria-describedby="pr-hint">PR celebrations <span aria-hidden="true"></span></button>';
    const toggle = $('#pr-celebrations');
    toggle.setAttribute('aria-checked',enabled);
    toggle.removeAttribute('aria-disabled');
    toggle.lastElementChild.textContent=state(enabled);
    if (control && !writing) toggle.focus();
  };
  control?.setAttribute('aria-disabled','true');
  notice.textContent='';
  message.textContent=writing?'Saving…':'Reading preference…';
  try {
    let enabled, recovery;
    if (writing) {
      let saved;
      try {saved=await store.setPrCelebrations(expected,!expected);} catch {recovery='Not saved.';}
      if (!onScreen()) return;
      if (saved?.stale) recovery='Preference changed in another view.';
      enabled=recovery?await store.readPrCelebrations():saved.prCelebrations;
    } else enabled=await store.readPrCelebrations();
    if (!onScreen()) return;
    renderSwitch(enabled);
    message.textContent=writing&&!recovery?'Saved on this device':'On this device';
    if (recovery) {
      alertUser(`${recovery} ${enabled===expected?'Still':'Now'} ${state(enabled).toLowerCase()}. Try the switch again.`);
      revealRecovery(notice);
    }
  } catch {
    if (!onScreen()) return;
    message.textContent='';
    area.innerHTML=button('retry-preference','Retry read','link');
    alertUser(missingPreference+' Try again.');
    revealRecovery(notice);
  }
}
async function preferenceUnavailable() {
  // Boot/resume validate the device setting, but never cache it for set feedback.
  try {await store.readPrCelebrations();return false;} catch {return true;}
}
async function navigate(){
  if (!store) return;
  if (busy) {pendingNavigation=true;return;}
  if (history.state?.picker && !workouts.ownsPicker(history.state.picker)) {
    history.replaceState({spottr:'exercises'},'');
  }
  const state = history.state;
  const focus = returnFocus ?? (state?.spottr==='floor' || state?.spottr==='queue' && sheet==='review' ? sheet : undefined);
  returnFocus = undefined;
  closingSheet = false;
  if (state?.spottr==='settings') {
    const read=settingsView();
    if (state.returnTo) restorePrimary(state.returnTo);
    return read;
  }
  if (state?.spottr==='backup-export') return exportView();
  if (state?.spottr==='backup-restore' && localRestore) return restoreView();
  if (state?.spottr==='exercises') return library.list(state);
  if (state?.spottr==='workouts') return workouts.list(state);
  if (state?.spottr==='workout-detail') return workouts.detail(state);
  if (state?.spottr==='workout-copy') return workouts.copy(state);
  if (['workout-new','workout-edit'].includes(state?.spottr)) return workouts.edit(state);
  if (state?.spottr==='exercise') return library.detail(state);
  if (['exercise-new','exercise-edit','exercise-copy'].includes(state?.spottr)) return library.editor.render(state);
  if (state?.spottr==='gyms') return gyms.list();
  if (state?.spottr==='gym-editor') return gyms.edit(state);
  if (state?.spottr==='history' || state?.spottr==='receipt') {
    lock(true);
    try {
      if (state.spottr==='history') {
        ({current:c,history:log}=await store.read());
        if (pendingNavigation) return;
        historyView(state.session,state.quiet);
        if (state.returnTo) restorePrimary(state.returnTo);
      } else receiptView((await store.readWorkout(state.session)).session);
    } catch {
      if (state.spottr==='history') historyView(state.session,state.quiet,true);
      else receiptView();
    } finally { lock(false); }
    return;
  }
  if (state?.spottr==='home' || !state?.session) return advance('home',state?.fromGyms ?? state?.returnTo);
  lock(true);
  try {
    await draftWrites;
    ({current:c,history:log}=await store.read());
    if (c?.id!==state.session) {
      history.replaceState({spottr:'home'},'');
      await refreshHome();
      return home();
    }
    if (uncertainFinish && c?.id===uncertainFinish.id && c.phase==='finish') return reconcileFinish(uncertainFinish);
    if (canQueue() && (['queue','review'].includes(state.spottr) || ['skip','adjust'].includes(state.spottr) && c.phase==='ready')) renderSheet(state.spottr,state.spottr==='adjust'?await preferredUnit():undefined);
    else {
      const readFailed = $('#home')?.tagName==='SECTION' && await preferenceUnavailable();
      floor();
      if (readFailed) alertUser(missingPreference);
    }
    if (focus && focus!=='heading') $('#'+focus)?.focus();
  } catch { alertUser('Could not open progress on this device. Try again.'); }
  finally {lock(false);}
}
addEventListener('popstate',()=>{
  if(restoreScreen?.blocksBack()) {
    history.pushState({spottr:'backup-restore'},'');
    return;
  }
  if (!mediaViewer.interceptBack() && !library.editor.interceptBack() && !gyms.interceptBack() && !workouts.interceptBack()) navigate();
});
addEventListener('pagehide',()=>restoreScreen?.dispose());
addEventListener('pageshow',event=>{if(event.persisted && (localRestore || restoreScreen)) location.reload();});
addEventListener('visibilitychange',()=>{
  if(!localRestore) return;
  if(document.hidden) restoreScreen?.suspend();
  else if(restoreScreen) restoreScreen.resume();
  else if(history.state?.spottr==='settings') checkRestoreSettings();
});
addEventListener('keydown',event=>{
  if (event.key==='Escape' && history.state?.spottr==='backup-export') {event.preventDefault();if (!event.repeat) $('#export-back')?.click();}
  else if(event.key==='Escape' && restoreScreen) {event.preventDefault();if(!event.repeat) restoreScreen.back();}
  else if (event.key==='Escape' && sheet && !busy && !closingSheet) {event.preventDefault();closeSheet();}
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
    await copyWrite;
    const changed = await store.change(c,action,detail);
    if (changed.stale) {
      const previousId = c.id;
      ({current:c,history:log}=await store.read());
      if (c?.id!==previousId) {
        history.replaceState({spottr:'home'},'');
        await refreshHome();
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
      if (origin) closeSheet('heading',origin==='review'?2:1);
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
  frame(`<div class="flex"><strong class="lab">${escape(c.plan.name)}</strong>${badge(c.source?.origin==='personal'?'On this device':'Demo')}</div>
  <h1 aria-describedby="conflict-context notice">Your numbers were not saved</h1>
  <p id="conflict-context">${escape(plan().exercise)} · ${progress(plan())}</p>
  <div class="values" role="group" aria-label="Unsaved draft">
    <label><span class="lab">Your ${draft.unit ?? 'kg'}</span><input id="kg" readonly></label>
    <label><span class="lab">Your reps</span><input id="reps" readonly></label>
  </div>
  <div id="notice" class="problem">Another tab logged this set:<b>${weight(winner.kg,draft.unit)} ${draft.unit ?? 'kg'} × ${winner.reps} ${winner.reps===1?'rep':'reps'}</b><span id="effect">Continuing discards your draft. The logged set stays unchanged.</span><span id="read-error" hidden></span></div>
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
  if (c.phase === 'completed') return showReconciledHistory(c);
  else floor(false,true);
}

async function advance(action,restore) {
  if (action==='settings' || action==='history') return openPrimary(action,action);
  if (action==='home' && (history.state?.fromHome || history.state?.fromPrimary) && !restore && history.state?.spottr!=='home') return history.back();
  lock(true);
  try {
    let readFailed=false;
    await draftWrites;
    await copyWrite;
    if (action === 'home' || action === 'open') {
      if (action === 'home' && c?.phase === 'confirm' && $('#commit')) await store.change(c,'draft',c.draft);
      if (action === 'home') {
        try {await refreshHome();}
        catch {
          if (pendingNavigation) return;
          if (history.state?.spottr!=='home') history.replaceState({spottr:'home'},'');
          return homeReadFailure();
        }
        if (pendingNavigation) return;
        history.replaceState({spottr:'home'},'');home();
        if (restore) restorePrimary(restore);
        return;
      }
      ({current:c,history:log} = await store.read());
      if (c) readFailed=await preferenceUnavailable();
      else c = await store.start();
      if (pendingNavigation) return;
      history.pushState({spottr:'floor',session:c.id},'');
    } else {
      const detail = action==='end' && !c.draft ? {unit:await preferredUnit()} : c.draft;
      const changed = await store.change(c,action,detail);
      if (changed.stale) throw new Error('Workout changed');
      c = changed.session;
    }
    floor();
    if (readFailed) alertUser(missingPreference);
  } catch (error) {
    if (action==='open' && history.state?.spottr==='workouts') {
      alertUser(repairNeeded(error)?repairMessage:'Could not open the demo workout. Try again.');
      revealRecovery($('#notice'));
    } else if (action==='open' && repairNeeded(error)) {future=undefined;previewError=error;home();revealRecovery($('#notice'));}
    else alertUser('Could not save progress on this device. Try again.');
  } finally { lock(false); }
}

function clearValidation() {
  for (const field of document.querySelectorAll('input')) field.removeAttribute('aria-invalid');
  $('#notice').textContent='';
}

function checkValues(draft,unit) {
  const converted = canonicalWeight(draft.kg,unit);
  const values = converted && {kg:converted.kg,reps:draft.reps};
  const invalid = values ? validate(values).invalid : 'kg';
  if (!invalid) return values;
  const field = $('#'+invalid);
  field.setAttribute('aria-invalid','true');
  alertUser(invalid==='kg'?(unit==='lb'?'Enter a decimal lb weight within 0.01–999.99 kg (about 0.02205–2204.60 lb).':'Enter 0.01 to 999.99 kg, up to two decimal places.'):'Enter 1 to 999 whole reps.');
  field.focus();
  return false;
}

async function applyTarget() {
  const values = checkValues({kg:$('#kg').value,reps:$('#reps').value},adjustUnit);
  if (!values) return;
  lock(true);
  try {
    const result = await store.change(c,'adjust',{slotId:editSlot,values});
    if (result.stale) {
      feedback='Workout changed in another view.';
      return closeSheet('heading');
    }
    const changed = c.revision!==result.session.revision;
    c = result.session;
    if (changed) $('#status').textContent='Today’s target applied. Template unchanged.';
    closeSheet('adjust');
  } catch {
    alertUser('Target not applied. Try again.');
    revealRecovery($('#notice'));
  } finally {lock(false);}
}

function chooseTemplate(accept,button) {
  if (copyWrite || !presented) return;
  const expected = c, offer = presented, state = history.state?.spottr;
  const controls = [$('#save-template'),$('#keep-template')];
  const error = $('#copy-error');
  const original = controls[0].textContent;
  controls.forEach(b=>b.setAttribute('aria-disabled','true'));
  const status = accept?'Saving template…':'Keeping template…';
  button.textContent=status;
  $('#status').textContent=status;
  copyWrite = (async () => {
    const onScreen = () => error.isConnected && history.state?.spottr===state;
    try {
      const changed = await store.decide(expected,offer,accept);
      if (!onScreen()) return;
      if (changed.stale) {
        // Never retry consent captured against a different workout revision.
        if (!busy) {
          await navigate();
          $('#status').textContent='Workout changed in another view. Template not updated.';
          if (history.state?.spottr===state) alertUser('Workout changed in another view. Review before making changes.');
        }
        return;
      }
      if (c===expected) c=changed.session;
      if (busy) return; // Stop/Start/etc. already owns the next render.
      if (changed.conflict) {
        if (offer.kind==='order') renderSheet('review');
        else fillTargetSlip();
        $('#copy-receipt')?.focus();
        $('#status').textContent=changed.conflict==='missing'?'No matching template slot.':'Template changed elsewhere.';
      } else {
        $('#status').textContent=accept ? `Template ${offer.kind==='order'?'order':'target'} saved.` : 'Template not updated.';
        freshReceipt=accept;
        if (offer.kind==='order') closeSheet(accept?'copy-receipt':'heading');
        else {
          fillTargetSlip();
          $('#copy-receipt')?.focus();
        }
      }
    } catch {
      if (!onScreen() || busy) return;
      $('#status').textContent='';
      error.className='problem';
      error.innerHTML=accept?scopeNote(offer.kind):'Choice not saved. Try again or continue the workout.';
      controls[0].textContent=accept?'Retry template save':original;
      if (!accept) button.textContent=offer.kind==='order'?'Keep today only':'Keep template';
      if (offer.kind==='order') {
        error.tabIndex=-1;
        error.focus({preventScroll:true});
        requestAnimationFrame(()=>{
          if (!onScreen() || document.activeElement!==error) return;
          const dock=$('.template-review .dock');
          const limit=Math.min(innerHeight,dock?.getBoundingClientRect().top ?? innerHeight)-8;
          const top=error.getBoundingClientRect().top;
          const bottom=controls[0].parentElement.getBoundingClientRect().bottom;
          // Dock top includes the safe-area inset. Leave room for the focus outline.
          const delta=Math.max(bottom-limit,0) || Math.min(top-8,0);
          if (delta) window.scrollBy({top:delta,behavior:'instant'});
        });
      } else if (accept && offer.kind==='rest') revealRecovery(error);
      else button.focus();
    } finally {
      if (button.textContent===status) button.textContent=button===controls[0]?original:offer.kind==='order'?'Keep today only':'Keep template';
      controls.forEach(b=>b.removeAttribute('aria-disabled'));
      if ($('#status').textContent===status) $('#status').textContent='';
      copyWrite=undefined;
    }
  })();
}

function edit(){
  if (sheet==='adjust') {clearValidation();updateWeightPreview();return;}
  const draft = {...c.draft,kg:$('#kg').value,reps:$('#reps').value};
  const session = c;
  c.draft = draft;
  clearValidation();updateWeightPreview();$('#commit').textContent='Log set →';
  draftWrites = draftWrites.then(async () => {
    if ((await store.change(session,'draft',draft)).stale) throw new Error('Workout changed');
  }).catch(() => {
    if (!busy && c === session && c.draft === draft && $('#kg')) alertUser('Draft only on this screen. Keep it open and retry.');
  });
}

function finishRecovery(message,retry) {
  alertUser(message);
  const control = $('#finish') ?? $('#finish-read');
  control.id = retry ? 'finish' : 'finish-read';
  control.textContent = retry ? 'Retry finish' : 'Retry read';
  revealRecovery($('#notice'));
}

async function reconcileFinish(expected) {
  let exact;
  try { exact = await store.readWorkout(expected.id); }
  catch {
    uncertainFinish = expected;
    if (!$('#finish') && !$('#finish-read')) {c=expected;finishView('');}
    return finishRecovery(cannotRead,false);
  }
  uncertainFinish = undefined;
  if (exact.session?.phase==='completed') {
    if (c?.id===expected.id) c=undefined;
    return showReceipt(exact.session);
  }
  if (exact.active && exact.session.revision===expected.revision && exact.session.phase==='finish') {
    c = exact.session;
    if (!$('#finish') && !$('#finish-read')) finishView('');
    return finishRecovery('Workout not finished. Your set choices are safe.',true);
  }
  try {
    ({current:c,history:log}=await store.read());
    if (c?.id===expected.id) floor();
    else {history.replaceState({spottr:'home'},'');await refreshHome();home();}
    alertUser('Workout changed in another view. Review the latest progress.');
    revealRecovery($('#notice'));
  } catch {
    uncertainFinish = expected;
    return finishRecovery(cannotRead,false);
  }
}

async function commit(action){
  const set = action === 'commit';
  const draft = c.draft;
  const values = set ? checkValues(draft,fieldUnit()) : undefined;
  if (set ? !values : summarize(c).status!=='ready') return;
  lock(true);
  const keyButton=$('#'+action);$('#notice').textContent='';
  keyButton.textContent=set?'Saving set…':'Saving workout…';$('#status').textContent=keyButton.textContent;
  let saved;
  try {
    await draftWrites;
    await copyWrite;
    saved = await store.change(c,action,values);
    if (saved.stale) throw new Error('Workout changed');
  } catch {
    $('#status').textContent='';
    if (!set) {
      try {await reconcileFinish(c);} finally {lock(false);}
      return;
    }
    lock(false);keyButton.textContent='Retry save';keyButton.focus();
    alertUser('Set not saved. Your numbers are still here.');return;
  }
  lock(false);
  $('#status').textContent='';
  if (saved.conflict) return showConflict(draft,saved.conflict);
  c = saved.session;
  if (c.phase === 'completed') {
    const session=c;c=undefined;
    if (set) return showReconciledHistory(session);
    showReceipt(session,saved.fresh);
  } else {
    if (history.state?.spottr!=='floor' || history.state.session!==c.id) return;
    const celebrate = saved.fresh && saved.prCelebrations===true;
    const r = c.result;
    floor(celebrate,false,set && saved.fresh===true,saved.fresh?unit=>{
      $('#status').textContent=`Set saved. ${actual(r,`${weight(r.kg,unit)} ${unit}`)}.${celebrate&&title(r)?' '+title(r):''} Rest started.`;
    }:undefined);
  }
}
document.addEventListener('input',e=>{if(e.target.matches('input:not([readonly]):not([type=file])')&&!e.target.closest('.gym-screen, .exercise-screen, .workouts-screen')&&!busy)edit()});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy||closingSheet||b.disabled||b.getAttribute('aria-disabled')==='true')return;
  if (b.dataset.move) return updateQueue('move',{id:b.dataset.occurrence,direction:Number(b.dataset.move)},b);
  if (b.dataset.slot) return updateQueue('select',{id:b.dataset.slot},b);
  const id=b.dataset.field;
  if(id){
    const field = $('#'+id), direction = Number(b.dataset.step);
    const unit = id==='kg'?fieldUnit():id;
    if (unit==='lb') {
      const base = canonicalWeight(field.value,unit);
      const stepped = base && Math.round(Number(base.kg)*100)+direction*250;
      if (!base || stepped<1 || stepped>99999) {
        alertUser('That 2.5 kg step would leave the allowed range. Enter a weight in lb.');
        return;
      }
      field.value = displayLb(stepped/100);
      // The lower endpoint rounds below the raw lb range at two decimals.
      if (stepped===1) field.value = '0.022047';
    } else {
      const value = Number(field.value.replace(',','.'))||0;
      field.value = Math.round((value+direction*(id==='kg'?2.5:1))*100)/100;
    }
    edit();$('#status').textContent=field.value+' '+unit;return;
  }
  if (b.hasAttribute('data-retry-history')) return history.state?.spottr==='home'?advance('home'):navigate();
  switch(b.id){
    case 'restore-open':
      if(!localRestore) return;
      history.replaceState({...history.state,returnTo:{id:b.id,y:$('main').scrollTop}},'');
      history.pushState({spottr:'backup-restore'},'');
      return restoreView();
    case 'export-open':
      history.replaceState({...history.state,returnTo:{id:b.id,y:$('main').scrollTop}},'');
      history.pushState({spottr:'backup-export'},'');
      return exportView();
    case 'my-gyms':return gyms.open();
    case 'pr-celebrations':case 'retry-preference':return changePreference(b);
    case 'retry-history':return navigate();
    case 'finish-read':
      lock(true);return reconcileFinish(uncertainFinish).finally(()=>lock(false));
    case 'retry-boot':return boot();
    case 'retry-home':case 'retry-preview':return navigate();
    case 'queue':case 'skip':case 'review':case 'adjust':return openSheet(b.id);
    case 'continue-review':return closeSheet('heading');
    case 'apply':return applyTarget();
    case 'save-template':case 'keep-template':return chooseTemplate(b.id==='save-template',b);
    case 'back':case 'keep':case 'close':return closeSheet();
    case 'pass':return updateQueue('skip-set',undefined,b);
    case 'omit':return updateQueue('skip-exercise',undefined,b);
    case 'stop':return c.lineup?updateQueue('stop',undefined,b):advance('stop');
    case 'home':case 'history':case 'settings':case 'open':case 'start':case 'end':case 'cancel':return advance(b.id);
    case 'commit':case 'finish':return commit(b.id);
    case 'continue-saved':return continueSaved();
  }
});
for (const event of ['online','offline']) addEventListener(event, () => {
  for (const badge of document.querySelectorAll('[data-online-label]')) badge.textContent = badge.dataset.onlineLabel + offline();
});

function announceRecovery(outcome) {
  if (outcome!=='retained' && outcome!=='replaced') return;
  const notice=document.createElement('p');
  notice.setAttribute('role','status');
  notice.textContent=outcome==='retained'?'Your original records and media are still here.':'Backup restored';
  $('main .wrap h1')?.after(notice);
}

let knownStartupHold=false;
async function boot() {
  lock(true);
  try {
    let outcome;
    if (!store) {
      restorePresence=await joinRestorePresence();
      store=await openWorkoutStore();
      outcome=store.recovery;
      knownStartupHold=false;
    }
    if (mediaViewer.interceptBack()) return;
    if (retainedRoute(history.state)) {
      lock(false);
      await navigate();
      announceRecovery(outcome);
      return;
    }
    await refreshHome();
    const readFailed = await preferenceUnavailable();
    home();
    if (readFailed && !previewError) alertUser(missingPreference+' Open Settings to retry.');
    announceRecovery(outcome);
  } catch (error) {
    knownStartupHold ||= error instanceof StartupRecoveryUnverified;
    const recovery=knownStartupHold;
    frame(`<h1>${recovery?'Not verified':'Spottr'}</h1>${issue}${button('retry-boot',recovery?'Check storage again':'Try again')}`,false,'home');
    alertUser(recovery
      ? 'We can’t tell which data is on this device. Don’t edit or restore again.'
      : error instanceof DatabaseUpgradeBlocked
      ? 'Could not load progress on this device. Close other Spottr tabs, then try again. If it is still blocked, close this tab and reopen Spottr.'
      : error instanceof ShellAdmissionUnverified
      ? 'Spottr can’t confirm the current offline shell. Try again.'
      : 'Could not load progress on this device. Try again.');
    revealRecovery($('#notice'));
  } finally { lock(false); }
}
async function installShell() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const incumbent = await workers.getRegistration(new URL('.',import.meta.url).href);
  // First visits have no controller. Once claimed, navigate through the cache;
  // the original network document still has no permission to open storage.
  const reload = () => { if (workers.controller) location.reload(); };
  const firstVisit = !incumbent && !workers.controller;
  if (firstVisit) workers.addEventListener('controllerchange',reload,{once:true});
  try { await workers.register('./sw.js'); }
  catch (error) {
    workers.removeEventListener('controllerchange',reload);
    throw error;
  }
}
boot();
installShell().catch(error => console.warn('Offline shell unavailable',error));