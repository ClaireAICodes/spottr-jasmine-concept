import {escape} from './queue.mjs';
import {validate} from './workout.mjs';
import {displayLb,lbTarget} from './weight-entry.mjs';
import {usableTemplate} from './template.mjs';

export const workoutRoutes = ['workouts','workout-detail','workout-new','workout-edit','workout-copy'];
const copyable = (row,profiles,exerciseIds) => row?.state==='ready' && usableTemplate(row) &&
  (row.gymId===null || profiles.some(p=>p.id===row.gymId)) && row.rows.every(r=>exerciseIds.has(r.exerciseId));
const rowId = id => `workout-row-${id}`;
const gymBaseLabel = gym => `${gym.name}${gym.address ? ` · ${gym.address}` : ''}`;
const visibleGymLabel = label => label.replace(/[\t\n\f\r ]+/g,' ').trim();
const gymLabel = (profiles, gym) => {
  const base=gymBaseLabel(gym);
  const same=profiles.filter(p=>p.id!==gym.id && visibleGymLabel(gymBaseLabel(p))===visibleGymLabel(base));
  if (!same.length) return base;
  let length=6;
  while (same.some(p=>p.id.slice(0,length)===gym.id.slice(0,length))) length++;
  return `${base} · ID ${gym.id.slice(0,length)}`;
};
function gymChooserLabels(profiles) {
  const labels=profiles.map(p=>gymLabel(profiles,p));
  // Saved names are free text and can also imitate a generated ID suffix.
  const unique=new Set(labels.map(visibleGymLabel)).size===labels.length;
  return new Map(profiles.map((p,i)=>[p.id,unique?labels[i]:`${i+1}. ${labels[i]}`]));
}
const association = (profiles,id) => id===null ? 'No gym' : profiles.find(p=>p.id===id)?.name ?? 'Gym unavailable';
const setSpine = rows => rows.reduce((count,line)=>count+line.slots.length,0)>20 ? '' :
  `<span class="workouts-spine" aria-hidden="true">${rows.map(line=>
    `<span>${line.slots.map(()=>'<i></i>').join('')}</span>`).join('')}</span>`;

export function workoutViews({getStore,frame,navigate,reveal,openDemo,openPersonal}) {
  let editor, flash, detailReturn;
  const $ = id => document.getElementById(id);
  const scroller = () => document.querySelector('main');
  const focus = (element,y) => {
    if (y!==undefined) scroller().scrollTop=y;
    element?.focus({preventScroll:true});
    element?.scrollIntoView({block:'nearest',behavior:'instant'});
  };
  const announce = text => {$('status').textContent=text;};
  function show(body,primary) {
    announce('');
    frame(body,false,primary?'':'workouts-screen',undefined,'workouts-screen',primary);
    return document.querySelector('.workouts-screen');
  }
  function push(spottr,id,button,fields={}) {
    const parent={...history.state,returnTo:{id:button.id,y:scroller().scrollTop}};
    history.replaceState(parent,'');
    history.pushState({spottr,id,parent,...(spottr==='workout-detail'?{}:{editorKey:crypto.randomUUID()}),...fields},'');
    navigate();
  }
  function readIssue(area,message,retry,label='Try again') {
    area.innerHTML=`<div class="problem" role="alert">${message}</div><button class="link">${label}</button>`;
    area.lastElementChild.onclick=retry;
    reveal(area.firstElementChild);
  }
  function list(route) {
    const panel=show(`<div class="workouts-mast"><h1>Workouts</h1><img src="spot.svg" alt=""></div>
      <div class="workouts-columns"><section><h2>Personal workouts</h2><button class="btn" id="workout-new">New workout</button><div id="workouts-list"></div></section>
      <section class="workouts-demo"><div id="workouts-active"></div><strong class="lab">Fictional demo</strong><h2>Upper body</h2><p>Foundry</p><div id="notice" role="alert"></div><div id="workouts-demo-action"></div></section></div>`,'workouts');
    const add=$('workout-new'), area=$('workouts-list');
    add.onclick=()=>push('workout-new',undefined,add);
    async function load(retry=false) {
      area.innerHTML='<p role="status">Loading personal workouts…</p>';
      try {
        const data=getStore();
        const [rows,{profiles}]=await Promise.all([data.readPersonalTemplates(),data.readGyms()]);
        if (!panel.isConnected) return;
        rows.sort((a,b)=>a.name.localeCompare(b.name));
        area.innerHTML=`<p id="workouts-count">${rows.length} personal ${rows.length===1?'workout':'workouts'}</p>`+
          (rows.length?`<ul>${rows.map(row=>{
            const gym=profiles.find(p=>p.id===row.gymId);
            return `<li><button class="workouts-row" id="${escape(rowId(row.id))}"><span dir="auto"><b>${escape(row.name)}</b><small>${escape(gym?gymLabel(profiles,gym):association(profiles,row.gymId))}</small><small>${row.rows.length?`${row.rows.length} exercises · ${row.rows.reduce((n,r)=>n+r.slots.length,0)} sets`:'Draft · No exercises'}</small>${row.rows.length?setSpine(row.rows):''}</span><strong aria-hidden="true">›</strong></button></li>`;
          }).join('')}</ul>`:'<p>No personal workouts yet.</p>');
        for (const {id} of rows) $(rowId(id)).onclick=event=>push('workout-detail',id,event.currentTarget);
        if (route.returnTo || retry) focus($(route.returnTo?.id) ?? add,route.returnTo?.y);
      } catch {
        if (panel.isConnected) {
          readIssue(area,'Couldn’t read personal workouts.',()=>load(true));
          area.lastElementChild.id='workouts-retry';
        }
      }
    }
    const demo=$('workouts-demo-action');
    async function loadDemo(retry=false) {
      demo.innerHTML='<p role="status">Checking demo…</p>';
      try {
        const data=getStore(), {current}=await data.read();
        const preview=current || await data.readTemplatePreview();
        if (!panel.isConnected) return;
        const active=$('workouts-active');
        if (current) {
          active.innerHTML=`<p>In progress: ${escape(current.plan.name)} · ${escape(current.plan.gym)}</p><button id="workout-demo" class="btn">Resume workout</button><div></div>`;
          demo.innerHTML='<p>Finish the active workout before starting the demo.</p>';
          $('workout-demo').onclick=async()=>{
            try {if (await openPersonal(undefined,true)==='ended' && panel.isConnected) {active.replaceChildren();loadDemo(true);}}
            catch {if (panel.isConnected) readIssue(active.lastElementChild,'Could not resume the active workout.',()=>loadDemo(true));}
          };
        } else {
          demo.innerHTML=preview?'<button id="workout-demo" class="btn">Start demo</button>':'<p>Demo workout unavailable.</p>';
          if (preview) $('workout-demo').onclick=openDemo;
        }
        if (retry) focus($('workout-demo') ?? demo.firstElementChild);
      } catch {
        if (!panel.isConnected) return;
        demo.innerHTML='<p>Couldn’t load the demo workout.</p><button class="link">Retry demo</button>';
        demo.lastElementChild.onclick=()=>loadDemo(true);
      }
    }
    load();loadDemo();
  }
  function detail(route) {
    const panel=show('<button class="link" id="workout-detail-back">← Back to Workouts</button><div id="workout-detail-body"><h1>Workout</h1></div>');
    detailReturn={panel,created:route.created,id:route.id};
    const back=$('workout-detail-back');
    if (route.parent?.spottr==='workout-detail') back.textContent='← Back to original';
    back.onclick=()=>history.back();
    const area=$('workout-detail-body');
    const message=flash?.id===route.id?flash.text:undefined;
    flash=undefined;
    async function load(retry=false) {
      area.innerHTML='<h1 tabindex="-1">Workout</h1><p role="status">Loading workout…</p>';
      try {
        const data=getStore(), row=await data.readPersonalTemplate(route.id);
        if (!panel.isConnected) return;
        if (!row) {
          area.innerHTML='<h1 tabindex="-1">Workout unavailable</h1><div></div>';
          focus(area.querySelector('h1'));
          return readIssue(area.lastElementChild,'This personal workout is no longer available.',()=>load(true),'Retry');
        }
        const [{profiles},exercises,{current}]=await Promise.all([data.readGyms(),row.rows.length?data.readExercises():[],data.read()]);
        if (!panel.isConnected) return;
        const names=new Map(exercises.map(e=>[e.id,e.name]));
        const planned=row.rows.reduce((sum,line)=>sum+line.slots.length,0);
        const gym=profiles.find(p=>p.id===row.gymId);
        area.innerHTML=`<div class="workouts-columns"><div class="workouts-card"><strong class="lab">${row.state==='draft'?'Personal · Draft':'Personal workout'}</strong>
          <h1 tabindex="-1" dir="auto">${escape(row.name)}</h1><p>${escape(gym?gymLabel(profiles,gym):association(profiles,row.gymId))}</p>
          <div class="workouts-detail-actions"><button class="link" id="workout-edit">Edit workout</button></div></div><section><h2>Plan</h2>${planned?`<p>${row.rows.length} exercises · ${planned} sets</p>`:''}${row.rows.length?`<ol class="workouts-plan">${row.rows.map(line=>`<li><b dir="auto">${escape(names.get(line.exerciseId) ?? 'Exercise unavailable')}</b>${planned<=20?setSpine([line]):''}<ul>${line.slots.map(slot=>`<li>${slot.targetKg} kg × ${slot.targetReps} reps</li>`).join('')}</ul></li>`).join('')}</ol>`:'<p>No exercises planned.</p>'}</section></div>`;
        document.title=`${row.name} · Spottr`;
        const editButton=$('workout-edit');
        editButton.onclick=event=>push('workout-edit',row.id,event.currentTarget);
        if (current || copyable(row,profiles,names)) {
          const action=document.createElement('button'), issue=document.createElement('div');
          action.className='btn';action.id='workout-start';
          action.textContent=current?'Resume workout':'Start workout';
          editButton.parentElement.before(action,issue);
          if (current) {
            const context=document.createElement('p');
            context.textContent=`In progress: ${current.plan.name} · ${current.plan.gym}`;
            action.before(context);
          }
          action.onclick=async()=>{
            issue.replaceChildren();
            try {
              const status=await openPersonal(row,!!current);
              if (!status || !panel.isConnected) return;
              action.remove();
              const message={stale:'Workout changed. Review again.',ended:'The active workout has ended.',missing:'This personal workout is no longer available.',
                'gym-unavailable':'Gym unavailable. Review the workout before starting.', 'exercise-unavailable':'Exercise unavailable. Review the workout before starting.',
                'media-unavailable':'Workout media is unavailable.', 'invalid-source':'This workout is not ready to start.'}[status];
              readIssue(issue,message ?? 'Could not start this workout.',()=>load(true),'Reload workout');
            } catch {
              if (panel.isConnected) readIssue(issue,'Could not open this workout.',()=>action.click(),'Retry');
            }
          };
        }
        if (copyable(row,profiles,names)) {
          const duplicate=document.createElement('button');
          duplicate.className='link';duplicate.id='workout-duplicate';duplicate.textContent='Duplicate';
          duplicate.onclick=()=>push('workout-copy',row.id,duplicate,{sourceRevision:row.revision});
          editButton.after(duplicate);
        }
        focus($(route.returnTo?.id) ?? area.querySelector('h1'),route.returnTo?.y);
        if (message && !retry) announce(message);
      } catch {
        if (!panel.isConnected) return;
        area.innerHTML='<h1 tabindex="-1">Workout</h1><div></div>';
        readIssue(area.lastElementChild,'Couldn’t read this workout.',()=>load(true),'Retry');
      }
    }
    load();
  }

  function copy(route) {
    const panel=show(`<div class="workouts-editor"><h1 tabindex="-1">Duplicate workout</h1><div id="workout-copy-body"></div>
      <button type="button" class="link" id="workout-copy-cancel">Cancel</button></div>`);
    const state=editor={route,panel}, area=$('workout-copy-body'), cancel=$('workout-copy-cancel'), data=getStore();
    cancel.onclick=()=>{
      if (state.working || state.restore || state.leaving) return;
      state.leaving=true;history.back();
    };
    async function load() {
      area.innerHTML='<p role="status">Loading copy options…</p>';
      try {
        const [source,{profiles},exercises]=await Promise.all([data.readPersonalTemplate(route.id),data.readGyms(),data.readExercises()]);
        if (!panel.isConnected) return;
        const issue=!source?'Original workout unavailable.':source.revision!==route.sourceRevision?'Original workout changed. Reopen Duplicate from the saved workout.':
          !copyable(source,profiles,new Set(exercises.map(e=>e.id)))?'Original workout isn’t ready to copy. Repair it in Edit workout.':null;
        if (issue) {
          area.innerHTML='<p class="problem" role="alert"></p>';
          area.firstElementChild.textContent=issue;focus(cancel);return;
        }
        form(source,profiles);
      } catch {if (panel.isConnected) readIssue(area,'Couldn’t load copy options.',load);}
    }
    function form(source,profiles) {
      const sourceGym=profiles.find(p=>p.id===source.gymId);
      area.innerHTML=`<p>From <bdi>${escape(source.name)}</bdi> · ${escape(sourceGym?gymLabel(profiles,sourceGym):'No gym')}</p>
        <p>${source.rows.length} exercises · ${source.rows.reduce((n,r)=>n+r.slots.length,0)} sets</p>
        <p>Same exercises and targets. The copy has its own exercise order and sets.</p>
        <form novalidate><label>Copy title <input id="workout-copy-name" required aria-describedby="workout-copy-name-error"></label><p id="workout-copy-name-error" role="alert"></p>
        <label id="workout-copy-gym-label">Destination gym <select id="workout-copy-gym" required aria-describedby="workout-copy-choice workout-copy-error"></select></label>
        <p id="workout-copy-choice"></p><div id="workout-copy-error" role="alert" tabindex="-1"></div>
        <button class="btn" id="workout-copy-save">Save copy</button><button class="link" id="workout-copy-refresh" type="button" hidden>Refresh saved gyms</button></form>`;
      const name=$('workout-copy-name'), gym=$('workout-copy-gym'), save=$('workout-copy-save'), refresh=$('workout-copy-refresh');
      const choice=$('workout-copy-choice'), notice=$('workout-copy-error'), nameError=$('workout-copy-name-error');
      const id=crypto.randomUUID();
      let intent, blocked=false;
      name.value=`${source.name} copy`;
      const updateChoice=()=>{
        choice.textContent=gym.value?gym.selectedOptions[0].label:'';
      };
      function options() {
        gym.replaceChildren(new Option('Choose a saved gym','',true,true),...Array.from(gymChooserLabels(profiles),([id,label])=>new Option(label,id)));
        $('workout-copy-gym-label').hidden=!profiles.length;
        save.hidden=blocked || !profiles.length;
        choice.textContent=profiles.length?'':'No gyms saved. Add one from Home, then duplicate again.';
      }
      function alert(text) {notice.className=text?'problem':'';notice.textContent=text;}
      function lock(working) {
        state.working=name.readOnly=cancel.disabled=refresh.disabled=working;
        gym.disabled=working || blocked || !refresh.hidden;
        save.setAttribute('aria-disabled',String(working));save.textContent=working?'Saving…':'Save copy';
      }
      function settle(next) {
        if (state.restore) state.afterRestore=()=>{state.afterRestore=undefined;next?.();};
        else next?.();
      }
      async function refreshGyms() {
        try {
          ({profiles}=await data.readGyms());
          refresh.hidden=true;options();
          if (source.gymId!==null && !profiles.some(p=>p.id===source.gymId)) {
            blocked=save.hidden=true;alert('Original gym unavailable. Cancel and repair the original workout.');
            return ()=>focus(notice);
          }
          alert('Destination gym unavailable. Choose again.');
          return ()=>focus(profiles.length?gym:notice);
        } catch {
          refresh.hidden=false;alert('Couldn’t refresh saved gyms. Your copy title is still here.');
          return ()=>focus(notice);
        }
      }
      refresh.onclick=async()=>{
        if (state.working || state.restore) return;
        lock(true);const next=await refreshGyms();lock(false);settle(next);
      };
      options();focus(panel.querySelector('h1'));
      name.oninput=()=>{name.removeAttribute('aria-invalid');nameError.textContent='';};
      gym.onchange=()=>{gym.removeAttribute('aria-invalid');updateChoice();alert('');};
      area.querySelector('form').onsubmit=async event=>{
        event.preventDefault();
        if (state.working || state.restore || state.leaving || save.hidden) return;
        const title=name.value.trim(), gymId=gym.value;
        if (!title) {name.setAttribute('aria-invalid','true');nameError.textContent='Enter a copy title.';return focus(name);}
        if (!profiles.some(p=>p.id===gymId)) {gym.setAttribute('aria-invalid','true');alert('Choose a saved destination gym.');return focus(gym);}
        if (!intent || intent.name!==title || intent.gymId!==gymId) intent={id,operationId:crypto.randomUUID(),sourceId:source.id,sourceRevision:source.revision,name:title,gymId};
        alert('');lock(true);
        let next=()=>focus(notice);
        try {
          const result=await data.duplicatePersonalTemplate(intent);
          if (result.status==='saved' || result.status==='unchanged') next=()=>{
            state.leaving=true;
            const detail={spottr:'workout-detail',id:result.template.id};
            // Retire the form before traversal so Forward cannot replay it.
            history.replaceState({...detail,parent:route.parent},'');
            const openCopy=()=>{
              clearTimeout(timer);state.copyArrival=undefined;
              if (!panel.isConnected) return;
              flash={id:detail.id,text:'Copy saved.'};navigate();
            };
            const timer=setTimeout(openCopy,1000);
            if (route.parent.parent?.spottr!=='workouts') return openCopy();
            state.copyArrival=()=>{
              history.pushState({...detail,parent:history.state,created:true},'');openCopy();
            };
            // Re-anchor at the list, dropping the spent copy form and source
            // detail from the forward stack. The source stays in the list.
            history.go(-2);
          };
          else if (result.status==='gym-unavailable') {
            gym.value='';updateChoice();save.hidden=true;next=await refreshGyms();
          } else {
            blocked=save.hidden=true;
            alert(({missing:'Workout unavailable. No copy was confirmed.',stale:'Original workout changed. Reopen Duplicate from the saved workout.',
              'invalid-source':'Original workout isn’t ready to copy.','exercise-unavailable':'An exercise in the original workout is unavailable.'})[result.status] ?? 'Copy couldn’t be saved safely.');
          }
        } catch {alert('Copy not confirmed saved. Your choices are still here. Try again.');}
        lock(false);settle(next);
      };
    }
    load();
  }

  function recover(state) {
    if (history.state?.editorKey===state.route.editorKey) return;
    const parent=state.route.parent;
    const atParent=history.state?.spottr===parent.spottr && history.state?.id===parent.id;
    if (atParent) history.replaceState(parent,'');
    else {
      if (parent.spottr==='workout-detail' && history.state?.spottr!=='workouts') history.pushState(parent.parent,'');
      history.pushState(parent,'');
    }
    history.pushState(state.route,'');
  }
  function finishRestore(state,restored) {
    clearTimeout(state.restore.timer);
    const {ask}=state.restore;
    state.restore=undefined;
    if (!restored) recover(state);
    if (ask && !state.working) state.confirm?.();
    state.afterRestore?.();
  }
  function interceptBack() {
    const state=editor;
    if (state?.panel.isConnected && state.copyArrival && history.state?.spottr==='workouts') {
      state.copyArrival();return true;
    }
    if (detailReturn?.panel.isConnected && detailReturn.created && history.state?.spottr==='workouts') {
      history.replaceState({...history.state,returnTo:{...history.state.returnTo,id:rowId(detailReturn.id)}},'');
    }
    if (state?.picker) {
      const {picker}=state;
      if (history.state?.picker===picker.key) {
        if (!picker.returning) return false;
        history.back();
        return true;
      }
      const atEditor=history.state?.editorKey===state.route.editorKey;
      if (!atEditor) recover(state);
      state.picker=undefined;
      show('<h1>Workout editor</h1>').replaceWith(state.panel);
      if (picker.row) focus(state.insert(picker.row),picker.y);
      else {
        $('workout-add-exercise').focus({preventScroll:true});
        scroller().scrollTop=picker.y;
      }
      if (!atEditor && !picker.returning && state.dirty()) state.confirm();
      return true;
    }
    if (!state?.panel.isConnected || state.leaving) return false;
    if (history.state?.editorKey===state.route.editorKey) {
      if (state.restore) finishRestore(state,true);
      return true;
    }
    if (!state.working && !state.dirty?.() && !state.restore) return false;
    if (!state.restore) state.restore={ask:!state.working,steps:0,timer:setTimeout(()=>finishRestore(state,history.state?.editorKey===state.route.editorKey),1000)};
    if (state.restore.steps++>=8) finishRestore(state,false);
    else history.forward();
    return true;
  }
  function edit(route) {
    const editing=route.spottr==='workout-edit';
    editor?.gymObserver?.disconnect();
    const panel=show(`<div class="workouts-editor workouts-authoring"><button class="link" id="workout-editor-back">← Back to ${editing?'workout':'Workouts'}</button><h1>${editing?'Edit workout':'New workout'}</h1><div id="workout-form-body"></div></div>`);
    const area=$('workout-form-body');
    const state=editor={route,panel};
    const id=route.id ?? crypto.randomUUID();
    function leave(force=false) {
      if (state.working || state.restore || state.leaving) return;
      if (!force && state.dirty?.()) return state.confirm();
      state.leaving=true;
      history.back();
    }
    $('workout-editor-back').onclick=()=>leave();
    function saved(row,confirmed=true) {
      if (confirmed) flash={id:row.id,text:row.state==='draft'?'Draft saved.':'Workout details saved.'};
      if (editing) return leave(true);
      // Forward from the list should reopen the saved detail, not a new editor.
      state.leaving=true;
      history.replaceState({spottr:'workout-detail',id:row.id,created:true,parent:route.parent},'');
      navigate();
    }
    function form(base,profiles,exercises) {
      const library=new Map(exercises.map(row=>[row.id,row]));
      const unit=state.unit;
      const originals=new Map();
      const rows=(base?.rows ?? []).map(({key,exerciseId,slots})=>({key,exerciseId,slots:slots.map(({key,targetKg,targetReps})=>{
        originals.set(key,targetKg);
        return {key,kg:unit==='lb'?displayLb(targetKg):String(targetKg),reps:String(targetReps)};
      })}));
      const initialRows=JSON.stringify(rows);
      const pounds=slot=>lbTarget(slot.kg,originals.get(slot.key));
      const blankSlot=()=>({key:crypto.randomUUID(),kg:'',reps:''});
      state.gymObserver?.disconnect();
      area.innerHTML=`<form class="workouts-plan-form" novalidate><div class="workouts-metadata"><div><label for="workout-name">Workout name</label><input id="workout-name" required aria-describedby="workout-name-error"><p id="workout-name-error" role="alert"></p></div>
        <div class="workouts-gym-field"><label for="workout-gym">Gym</label><select id="workout-gym" required aria-describedby="workout-gym-choice workout-gym-hint workout-gym-error"></select>
        <span class="workouts-select-probe" aria-hidden="true"><span></span></span><p id="workout-gym-choice"></p><p id="workout-gym-hint"></p><p id="workout-gym-error" role="alert"></p></div></div>
        <section class="workouts-lineup" aria-labelledby="workout-plan-heading"><div class="workout-plan-heading"><h2 id="workout-plan-heading">Plan</h2><div class="workout-plan-count"><span id="workout-plan-spine"></span><span id="workout-plan-tally"></span></div></div><div id="workout-lineup"></div><button type="button" class="link" id="workout-add-exercise">＋ Add exercise</button>
        <div class="workouts-save-actions"><div id="workout-save-recovery"><div id="workout-save-error" role="alert"></div><button class="btn" id="workout-save">${base?.rows.length?'Save changes':'Save draft'}</button>
        <button class="link" id="workout-reload" type="button" hidden>Reload saved version</button></div>
        <button class="link" id="workout-cancel" type="button">Cancel</button></div></section></form>
        <dialog id="workout-confirm" aria-labelledby="workout-confirm-title"><h2 id="workout-confirm-title"></h2><p></p>
        <button class="btn" id="workout-keep" autofocus>Keep editing</button></dialog>`;
      const name=$('workout-name'), gym=$('workout-gym'), save=$('workout-save'), reload=$('workout-reload');
      const notice=$('workout-save-error'), dialog=$('workout-confirm'), gymError=$('workout-gym-error');
      const initialName=base?.name ?? '';
      const saveLabel=()=>rows.length?(base?.state==='ready'?'Save changes':'Save workout'):'Save draft';
      const lineup=$('workout-lineup'), add=$('workout-add-exercise');
      const heading=key=>`workout-heading-${key}`;
      const options=key=>`workout-options-${key}`;
      const inputId=(slot,field)=>`workout-${field}-${slot.key}`;
      function renderRows() {
        const sets=rows.reduce((sum,row)=>sum+row.slots.length,0);
        $('workout-plan-spine').innerHTML=sets && sets<=4?setSpine(rows):'';
        $('workout-plan-tally').textContent=sets?`${rows.length} ${rows.length===1?'exercise':'exercises'} · ${sets} ${sets===1?'set':'sets'}`:'';
        lineup.innerHTML=rows.length?rows.map((row,i)=>{
          const exercise=library.get(row.exerciseId), name=exercise?.name ?? 'Exercise unavailable';
          const label=`Exercise ${i+1}, ${name}`;
          return `<section class="workout-occurrence" aria-labelledby="${escape(heading(row.key))}"><div class="workout-occurrence-head">
            <h3 id="${escape(heading(row.key))}" tabindex="-1">${i+1}. ${exercise?`<span class="exercise-bib">#${String(exercise.bib).padStart(2,'0')}</span> `:''}<bdi>${escape(name)}</bdi></h3>
            <button type="button" class="link workout-options" id="${escape(options(row.key))}" aria-haspopup="dialog" aria-label="${escape(label)} options">…</button></div>
            ${row.slots.length?`<div class="workout-slot-head" aria-hidden="true"><span>Set</span><span>${unit}</span><span>reps</span></div>`:''}
            ${row.slots.map((slot,j)=>`<div class="workout-slot"><span aria-hidden="true">${j+1}</span>${['kg','reps'].map(field=>{
              const fieldId=inputId(slot,field);
              return `<input type="text" id="${escape(fieldId)}" inputmode="${field==='kg'?'decimal':'numeric'}" aria-label="${escape(`${label}, set ${j+1}, ${field==='kg'?unit:field}`)}" aria-describedby="${escape(fieldId)}-error${field==='kg' && unit==='lb'?` ${escape(fieldId)}-preview`:''}">`;
            }).join('')}<button type="button" class="link workout-options" id="${escape(options(slot.key))}" aria-haspopup="dialog" aria-label="${escape(`${label}, set ${j+1} options`)}">…</button>${['kg','reps'].map(field=>`<small id="${escape(inputId(slot,field))}-error" role="alert"></small>`).join('')}${unit==='lb'?`<small class="workout-weight-preview" id="${escape(inputId(slot,'kg'))}-preview" aria-live="polite"></small>`:''}</div>`).join('')}
            <button type="button" class="link" id="workout-add-${escape(row.key)}" aria-label="${escape(`Add set to ${label}`)}">＋ Add set</button></section>`;
        }).join(''):'<p>No exercises planned.</p>';
        for (const [i,row] of rows.entries()) {
          $(options(row.key)).onclick=()=>menu(rows,i,`Exercise ${i+1}`,false);
          $(`workout-add-${row.key}`).onclick=()=>{
            const slot=blankSlot();row.slots.push(slot);renderRows();focus($(inputId(slot,'kg')));
          };
          for (const [j,slot] of row.slots.entries()) {
            $(options(slot.key)).onclick=()=>menu(row.slots,j,`Set ${j+1} of exercise ${i+1}`,true);
            for (const field of ['kg','reps']) {
              const input=$(inputId(slot,field));input.value=slot[field];
              const preview=unit==='lb' && field==='kg'?$(input.id+'-preview'):null;
              function showWeight() {
                if (!preview) return;
                const result=pounds(slot);
                preview.textContent=result?.rounded?`Saves as ${result.kg} kg`:'';
              }
              showWeight();
              input.oninput=()=>{slot[field]=input.value;input.removeAttribute('aria-invalid');$(input.id+'-error').textContent='';showWeight();};
            }
          }
        }
        save.textContent=saveLabel();
      }
      function menu(items,index,label,isSlot) {
        const item=items[index];
        const move=offset=>{
          items.splice(index,1);items.splice(index+offset,0,item);
          renderRows();focus($(options(item.key)));announce(`${label} moved to position ${index+offset+1}.`);
        };
        const opener=$(options(item.key));
        confirm(opener.getAttribute('aria-label'),isSlot && items.length===1?'Remove the exercise to remove its last set.':'Move or remove this item.',[
          ['Move up',()=>move(-1),index===0],['Move down',()=>move(1),index===items.length-1],
          ['Remove',()=>confirm(`Remove ${label.toLowerCase()}?`,isSlot?'This removes its planned target.':'This removes the occurrence and all its planned targets, not the shared exercise.','Remove',()=>{
            items.splice(index,1);renderRows();
            const next=items[index] ?? items[index-1];focus(next?$(options(next.key)):add);
          },opener),isSlot && items.length===1]
        ],undefined,opener);
      }
      state.insert=exercise=>{
        library.set(exercise.id,exercise);
        const row={key:crypto.randomUUID(),exerciseId:exercise.id,slots:[blankSlot()]};
        rows.push(row);renderRows();return $(heading(row.key));
      };
      add.onclick=()=>{
        if (state.working || state.restore || state.leaving || state.picker) return;
        const key=crypto.randomUUID();state.picker={key,y:scroller().scrollTop};
        history.pushState({spottr:'exercises',picker:key,query:state.query},'');navigate();
      };
      renderRows();
      // Values are option indices, never sentinel strings in the persisted ID namespace.
      let value=base?.gymId, initialGym=value, needsChoice=false;
      let intent, intentDraft, blocked=false, resume;
      function selectOptions() {
        gym.replaceChildren(new Option('Choose a gym…',''),new Option('No gym','none'),...profiles.map((p,i)=>new Option(gymLabel(profiles,p),i)));
        const index=profiles.findIndex(p=>p.id===value);
        gym.value=value===null?'none':index>=0?String(index):'';
        needsChoice=typeof value==='string' && index<0;
        gymError.textContent=needsChoice?'Gym unavailable. Choose again.':'';
        $('workout-gym-hint').textContent=profiles.length?'':'No gyms saved. Add a gym from Home, or choose No gym.';
        describeGym();
      }
      const measure=area.querySelector('.workouts-select-probe > span'), choice=$('workout-gym-choice');
      function updateGymHelper() {
        if (!gym.isConnected) return;
        // Native selects reserve trailing space for the arrow; the invisible
        // text probe resizes with both font metrics and the selected label.
        const full=measure.textContent;
        const style=getComputedStyle(gym);
        const arrowAllowance=20;
        const available=gym.clientWidth-parseFloat(style.paddingInlineStart)-parseFloat(style.paddingInlineEnd)-arrowAllowance;
        const helper=measure.getBoundingClientRect().width>available?full:'';
        if (choice.textContent!==helper) choice.textContent=helper;
      }
      function describeGym() {
        measure.textContent=gym.value && gym.value!=='none'?visibleGymLabel(gym.selectedOptions[0].textContent):'';
        updateGymHelper();
      }
      state.gymObserver=new ResizeObserver(updateGymHelper);
      state.gymObserver.observe(gym);
      state.gymObserver.observe(measure);
      name.value=initialName;selectOptions();
      name.oninput=()=>{name.removeAttribute('aria-invalid');$('workout-name-error').textContent='';};
      gym.onchange=()=>{
        value=gym.value==='none'?null:gym.value===''?undefined:profiles[Number(gym.value)].id;
        needsChoice=false;gym.removeAttribute('aria-invalid');gymError.textContent='';describeGym();
      };
      state.dirty=()=>name.value!==initialName || value!==initialGym || JSON.stringify(rows)!==initialRows;
      $('workout-cancel').onclick=()=>leave();
      function confirm(title,text,label,action,opener=document.activeElement) {
        if (dialog.open) return;
        const y=scroller().scrollTop;
        resume=()=>{opener?.focus({preventScroll:true});scroller().scrollTop=y;};
        $('workout-confirm-title').textContent=title;
        dialog.querySelector('p').textContent=text;
        dialog.querySelectorAll('[data-workout-command]').forEach(button=>button.remove());
        $('workout-keep').textContent=Array.isArray(label)?'Keep':'Keep editing';
        for (const [text,run,disabled] of Array.isArray(label)?label:[[label,action,false]]) {
          const command=document.createElement('button');
          if (!Array.isArray(label)) command.id='workout-confirm-action';
          command.className='link';command.dataset.workoutCommand='';command.textContent=text;command.disabled=disabled;
          command.onclick=()=>{resume=undefined;dialog.close();run();};
          dialog.append(command);
        }
        dialog.showModal();
      }
      $('workout-keep').onclick=()=>dialog.close();
      dialog.onclose=()=>{if (!dialog.open) resume?.();};
      state.confirm=()=>confirm('Discard changes?','Your unsaved changes will be lost.','Discard changes',()=>leave(true));
      const alert=text=>{
        notice.className='problem';notice.textContent=text;
        notice.tabIndex=-1;notice.focus({preventScroll:true});
        $('workout-save-recovery').scrollIntoView({block:'nearest',behavior:'instant'});
      };
      function lock(working) {
        state.working=name.readOnly=gym.disabled=working;
        lineup.inert=working;add.disabled=working;
        save.setAttribute('aria-disabled',String(working));
        reload.setAttribute('aria-disabled',String(working));
      }
      const invalid=(field,label,text)=>{field.setAttribute('aria-invalid','true');label.textContent=text;focus(field);(field.closest('.workout-slot') ?? label).scrollIntoView({block:'nearest',behavior:'instant'});};
      function conflict(text,latest) {
        blocked=save.hidden=true;
        reload.hidden=false;
        alert(`${text}${latest?` Saved version: ${latest.name} · ${association(profiles,latest.gymId)}.`:''} Your changes are still here.`);
      }
      reload.onclick=()=>{
        if (state.working || state.restore) return;
        confirm('Reload saved version?','This replaces your unsaved changes with the saved workout.','Reload saved version',async()=>{
          lock(true);
          let next;
          try {
            const [latest,{profiles},exercises]=await Promise.all([getStore().readPersonalTemplate(id),getStore().readGyms(),getStore().readExercises()]);
            if (!latest) alert('Workout unavailable. Your changes are still here.');
            else next=()=>{
              if (!editing) return saved(latest,false);
              form(latest,profiles,exercises);focus($('workout-name'));
            };
          } catch {alert('Couldn’t reload the saved version. Your changes are still here.');}
          lock(false);
          settle(next);
        });
      };
      function settle(next) {
        if (state.restore) state.afterRestore=()=>{state.afterRestore=undefined;next?.();};
        else next?.();
      }
      area.querySelector('form').onsubmit=async event=>{
        event.preventDefault();
        if (blocked || state.working || state.restore || state.leaving) return;
        const title=name.value.trim();
        if (!title) return invalid(name,$('workout-name-error'),'Enter a workout name.');
        if (!gym.value) return invalid(gym,gymError,needsChoice?'Gym unavailable. Choose again.':'Choose a saved gym or No gym.');
        const weightHint=unit==='lb'?'Enter a decimal lb weight within 0.01–999.99 kg (about 0.02205–2204.60 lb).':'Enter 0.01–999.99 kg.';
        const canonical=[];
        for (const row of rows) {
          const slots=[];
          canonical.push({...row,slots});
          for (const slot of row.slots) {
            const target={...slot,kg:unit==='lb'?(pounds(slot)?.kg ?? ''):slot.kg};
            const {invalid:field}=validate(target);
            if (field) {
              const fieldId=inputId(slot,field);
              return invalid($(fieldId),$(fieldId+'-error'),field==='kg'?weightHint:'Enter 1–999 whole reps.');
            }
            slots.push(target);
          }
        }
        const draft=JSON.stringify(rows);
        if (!intent || intent.name!==title || intent.gymId!==value || intentDraft!==draft) {
          intentDraft=draft;
          intent={id,operationId:crypto.randomUUID(),expectedRevision:base?.revision ?? null,name:title,gymId:value,rows:canonical};
        }
        lock(true);save.textContent='Saving…';notice.textContent='';notice.className='';
        let next;
        try {
          const result=await getStore().savePersonalTemplate(intent);
          if (result.status==='unchanged' && result.template.revision!==(intent.expectedRevision ?? 0)+1) conflict('Workout changed elsewhere.',result.template);
          else if (result.status==='saved' || result.status==='unchanged') next=()=>saved(result.template);
          else if (result.status==='stale') conflict('Workout changed elsewhere.',result.template);
          else if (result.status==='missing') conflict('Workout unavailable.');
          else if (result.status==='gym-unavailable') {
            try {
              ({profiles}=await getStore().readGyms());
              // Require a fresh deliberate choice even if the gym reappeared.
              value=undefined;selectOptions();needsChoice=true;gymError.textContent='Gym unavailable. Choose again.';
              next=()=>focus(gym);
            } catch {alert('Gym unavailable. Couldn’t refresh choices. Try saving again to retry.');}
          } else if (result.status==='exercise-unavailable') {
            library.delete(result.exerciseId);renderRows();
            alert('A linked exercise is unavailable. Remove the unavailable occurrence or try again. Workout not saved.');
          }
          else conflict('Workout couldn’t be saved safely.');
        } catch {alert('Workout not confirmed saved. Your changes are still here. Try again.');}
        lock(false);save.textContent=saveLabel();settle(next);
      };
    }
    async function load(retry=false) {
      area.innerHTML='<p role="status">Loading workout editor…</p>';
      try {
        const data=getStore();
        const [base,{profiles},exercises,{preferences}]=await Promise.all([editing?data.readPersonalTemplate(id):undefined,data.readGyms(),data.readExercises(),data.readWorkoutPreferences()]);
        if (!panel.isConnected) return;
        if (editing && !base) return readIssue(area,'Workout unavailable.',()=>load(true),'Retry');
        state.unit=preferences.weightUnit;
        form(base,profiles,exercises);
        if (retry) focus($('workout-name'));
      } catch {if (panel.isConnected) readIssue(area,'Couldn’t load the workout editor.',()=>load(true));}
    }
    load();
  }
  function pick(route,row) {
    const state=editor, picker=state?.picker;
    if (!picker || route.picker!==picker.key || picker.returning) return false;
    state.query=route.spottr==='exercises'?route.query:route.rosterReturn?.query;
    picker.returning=true;picker.row=row;
    const panel=document.getElementById('exercise-screen');
    if (panel) panel.inert=true;
    history.back();return true;
  }
  const ownsPicker=key=>editor?.picker?.key===key;
  return {list,detail,edit,copy,interceptBack,pick,ownsPicker,rememberPicker(key,query) {
    if (ownsPicker(key)) editor.query=query;
  }};
}