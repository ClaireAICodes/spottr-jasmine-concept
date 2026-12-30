import {escape} from './queue.mjs';

export const workoutRoutes = ['workouts','workout-detail','workout-new','workout-edit'];
const rowId = id => `workout-row-${id}`;
const gymLabel = (profiles, gym) => {
  const same = profiles.filter(p=>p.id!==gym.id && p.name===gym.name && p.address===gym.address);
  let length=6;
  while (same.some(p=>p.id.slice(0,length)===gym.id.slice(0,length))) length++;
  return `${gym.name}${gym.address ? ` · ${gym.address}` : ''}${same.length ? ` · ID ${gym.id.slice(0,length)}` : ''}`;
};
const association = (profiles,id) => id===null ? 'No gym' : profiles.find(p=>p.id===id)?.name ?? 'Gym unavailable';
const params = rows => rows.map(({key,exerciseId,slots})=>({key,exerciseId,slots:slots.map(slot=>({key:slot.key,kg:String(slot.targetKg),reps:String(slot.targetReps)}))}));

export function workoutViews({getStore,frame,navigate,reveal,openDemo}) {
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
  function push(spottr,id,button) {
    const parent={...history.state,returnTo:{id:button.id,y:scroller().scrollTop}};
    history.replaceState(parent,'');
    history.pushState({spottr,id,parent,...(spottr==='workout-detail'?{}:{editorKey:crypto.randomUUID()})},'');
    navigate();
  }
  function readIssue(area,message,retry,label='Try again') {
    area.innerHTML=`<div class="problem" role="alert">${message}</div><button class="link">${label}</button>`;
    area.lastElementChild.onclick=retry;
    reveal(area.firstElementChild);
  }
  function list(route) {
    const panel=show(`<div class="workouts-mast"><h1>Workouts</h1><img src="spot.svg" alt=""></div>
      <div class="workouts-columns"><section><div class="flex"><h2>Personal workouts</h2><button class="btn" id="workout-new">New</button></div><div id="workouts-list"></div></section>
      <section class="workouts-demo"><strong class="lab">Fictional demo</strong><h2>Upper body</h2><p>Foundry</p><div id="notice" role="alert"></div><div id="workouts-demo-action"></div></section></div>`,'workouts');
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
            return `<li><button class="workouts-row" id="${escape(rowId(row.id))}"><span dir="auto"><b>${escape(row.name)}</b><small>${escape(gym?gymLabel(profiles,gym):association(profiles,row.gymId))}</small><small>${row.rows.length?`${row.rows.length} exercises · ${row.rows.reduce((n,r)=>n+r.slots.length,0)} sets`:'Draft · No exercises'}</small></span><strong aria-hidden="true">›</strong></button></li>`;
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
        demo.innerHTML=preview?`<button id="workout-demo" class="btn">${current?'Resume workout':'Start demo'}</button>`:'<p>Demo workout unavailable.</p>';
        if (preview) $('workout-demo').onclick=openDemo;
        if (retry) focus(demo.firstElementChild);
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
    $('workout-detail-back').onclick=()=>history.back();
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
          return readIssue(area.lastElementChild,'This personal workout is no longer available.',()=>load(true),'Retry');
        }
        const [{profiles},exercises]=await Promise.all([data.readGyms(),row.rows.length?data.readExercises():[]]);
        if (!panel.isConnected) return;
        const names=new Map(exercises.map(e=>[e.id,e.name]));
        const planned=row.rows.reduce((sum,line)=>sum+line.slots.length,0);
        const gym=profiles.find(p=>p.id===row.gymId);
        area.innerHTML=`<div class="workouts-columns"><div class="workouts-card"><strong class="lab">${row.state==='draft'?'Personal · Draft':'Personal workout'}</strong>
          <h1 tabindex="-1" dir="auto">${escape(row.name)}</h1><p>${escape(gym?gymLabel(profiles,gym):association(profiles,row.gymId))}</p>
          <button class="link" id="workout-edit">Edit workout</button></div><section><h2>Plan</h2>${row.rows.length?`<ol class="workouts-plan">${row.rows.map(line=>`<li><b dir="auto">${escape(names.get(line.exerciseId) ?? 'Exercise unavailable')}</b>${planned<=20?`<div class="workouts-spine" aria-hidden="true">${line.slots.map(()=>'<i></i>').join('')}</div>`:''}<ul>${line.slots.map(slot=>`<li>${slot.targetKg} kg × ${slot.targetReps} reps</li>`).join('')}</ul></li>`).join('')}</ol>`:'<p>No exercises planned.</p>'}</section></div>`;
        document.title=`${row.name} · Spottr`;
        $('workout-edit').onclick=event=>push('workout-edit',row.id,event.currentTarget);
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
    if (detailReturn?.panel.isConnected && detailReturn.created && history.state?.spottr==='workouts') {
      history.replaceState({...history.state,returnTo:{...history.state.returnTo,id:rowId(detailReturn.id)}},'');
    }
    const state=editor;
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
    const panel=show(`<button class="link" id="workout-editor-back">← Back to ${editing?'workout':'Workouts'}</button><div class="workouts-editor"><h1>${editing?'Edit workout':'New workout'}</h1><div id="workout-form-body"></div></div>`);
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
    function form(base,profiles) {
      area.innerHTML=`<form novalidate><label>Name <input id="workout-name" required aria-describedby="workout-name-error"></label><p id="workout-name-error" role="alert"></p>
        <label>Gym <select id="workout-gym" required aria-describedby="workout-gym-choice workout-gym-error"></select></label>
        <p id="workout-gym-choice"></p><p id="workout-gym-hint"></p><p id="workout-gym-error" role="alert"></p>
        <section><h2>Plan</h2><p>${base?.rows.length?'Existing exercises and targets stay unchanged.':'No exercises planned.'}</p></section>
        <div id="workout-save-error" role="alert"></div><button class="btn" id="workout-save">${base?.rows.length?'Save changes':'Save draft'}</button>
        <button class="link" id="workout-reload" type="button" hidden>Reload saved version</button>
        <button class="link" id="workout-cancel" type="button">Cancel</button></form>
        <dialog id="workout-confirm" aria-labelledby="workout-confirm-title"><h2 id="workout-confirm-title"></h2><p></p>
        <button class="btn" id="workout-keep" autofocus>Keep editing</button><button class="link" id="workout-confirm-action"></button></dialog>`;
      const name=$('workout-name'), gym=$('workout-gym'), save=$('workout-save'), reload=$('workout-reload');
      const notice=$('workout-save-error'), dialog=$('workout-confirm'), gymError=$('workout-gym-error');
      const saveLabel=save.textContent, initialName=base?.name ?? '';
      // Values are option indices, never sentinel strings in the persisted ID namespace.
      let value=base?.gymId, initialGym=value, needsChoice=false;
      let intent, blocked=false, resume;
      function selectOptions() {
        gym.replaceChildren(new Option('Choose a gym…',''),new Option('No gym','none'),...profiles.map((p,i)=>new Option(gymLabel(profiles,p),i)));
        const index=profiles.findIndex(p=>p.id===value);
        gym.value=value===null?'none':index>=0?String(index):'';
        needsChoice=typeof value==='string' && index<0;
        gymError.textContent=needsChoice?'Gym unavailable. Choose again.':'';
        $('workout-gym-hint').textContent=profiles.length?'':'No gyms saved. Add a gym from Home, or choose No gym.';
        describeGym();
      }
      function describeGym() {$('workout-gym-choice').textContent=gym.value?gym.selectedOptions[0].textContent:'';}
      name.value=initialName;selectOptions();
      name.oninput=()=>{name.removeAttribute('aria-invalid');$('workout-name-error').textContent='';};
      gym.onchange=()=>{
        value=gym.value==='none'?null:gym.value===''?undefined:profiles[Number(gym.value)].id;
        needsChoice=false;gym.removeAttribute('aria-invalid');gymError.textContent='';describeGym();
      };
      state.dirty=()=>name.value!==initialName || value!==initialGym;
      $('workout-cancel').onclick=()=>leave();
      function confirm(title,text,label,action) {
        if (dialog.open) return;
        const active=document.activeElement, y=scroller().scrollTop;
        resume=()=>{active?.focus({preventScroll:true});scroller().scrollTop=y;};
        $('workout-confirm-title').textContent=title;
        dialog.querySelector('p').textContent=text;
        const commit=$('workout-confirm-action');
        commit.textContent=label;commit.onclick=()=>{resume=undefined;dialog.close();action();};
        dialog.showModal();
      }
      $('workout-keep').onclick=()=>dialog.close();
      dialog.onclose=()=>resume?.();
      state.confirm=()=>confirm('Discard changes?','Your unsaved changes will be lost.','Discard changes',()=>leave(true));
      const alert=text=>{notice.className='problem';notice.textContent=text;reveal(notice);};
      function lock(working) {
        state.working=name.readOnly=gym.disabled=working;
        save.setAttribute('aria-disabled',String(working));
        reload.setAttribute('aria-disabled',String(working));
      }
      const invalid=(field,label,text)=>{field.setAttribute('aria-invalid','true');label.textContent=text;focus(field);};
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
            const [latest,{profiles}]=await Promise.all([getStore().readPersonalTemplate(id),getStore().readGyms()]);
            if (!latest) alert('Workout unavailable. Your changes are still here.');
            else next=()=>{
              if (!editing) return saved(latest,false);
              form(latest,profiles);focus($('workout-name'));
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
        if (!intent || intent.name!==title || intent.gymId!==value) intent={id,operationId:crypto.randomUUID(),expectedRevision:base?.revision ?? null,name:title,gymId:value,rows:params(base?.rows ?? [])};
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
          } else if (result.status==='exercise-unavailable') alert('An existing exercise is unavailable. Workout not saved.');
          else conflict('Workout couldn’t be saved safely.');
        } catch {alert('Workout not confirmed saved. Your changes are still here. Try again.');}
        lock(false);save.textContent=saveLabel;settle(next);
      };
    }
    async function load(retry=false) {
      area.innerHTML='<p role="status">Loading workout editor…</p>';
      try {
        const data=getStore();
        const [base,{profiles}]=await Promise.all([editing?data.readPersonalTemplate(id):undefined,data.readGyms()]);
        if (!panel.isConnected) return;
        if (editing && !base) return readIssue(area,'Workout unavailable.',()=>load(true),'Retry');
        form(base,profiles);
        if (retry) focus($('workout-name'));
      } catch {if (panel.isConnected) readIssue(area,'Couldn’t load the workout editor.',()=>load(true));}
    }
    load();
  }
  return {list,detail,edit,interceptBack};
}
