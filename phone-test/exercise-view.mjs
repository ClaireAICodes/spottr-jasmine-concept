import {escape} from './queue.mjs';
import {exerciseSearchKey, searchExercises} from './exercise.mjs';
import {exerciseEditor} from './exercise-editor.mjs';
import {icon} from './primary-rail.mjs';
import {mountSetupFrames} from './exercise-setup-frames.mjs';

const brand='<b class="brand">spottr<span>.</span></b>';
const mast=picker=>`<div class="exercise-mast"><h1>${picker?'Add exercise':'Exercises'}</h1><p>${picker?'Open a lift to check its setup.':'All gyms · On this device'}</p><img src="spot.svg" alt=""></div>`;
const bib = ({bib}) => `<span class="exercise-bib">#${String(bib).padStart(2,'0')}</span>`;
const meta = row => `<bdi>${escape(row.category || 'Uncategorised')}</bdi>${row.origin==='imported'?' · Imported':''}`;
const back = '<button class="link" id="exercise-back">← Back to Exercises</button>';
const backOriginal = '<button class="link" id="exercise-back">← Back to Original</button>';
const focus = el => {
  el?.focus({preventScroll:true});
  el?.scrollIntoView({block:'nearest',behavior:'instant'});
};

export function exerciseViews({getStore,frame,navigate,reveal,mediaViewer,pick,rememberPicker}) {
  function show(header, body, primary) {
    frame(`<header>${header}</header>${body}`,false,'exercise-screen',undefined,'exercise-screen',primary);
    return document.getElementById('exercise-screen');
  }
  let flash, editorParent, disposeFrames;
  function recoverRoute(route) {
    // Re-anchor at the current history position when native restoration fails.
    // Recreate the invoker so Cancel/Discard and save still have a real parent.
    // The old parent's relative offsets cannot be reused on this new branch.
    const creating=route.spottr==='exercise-new';
    const parent=editorParent?.key===route.editorKey?editorParent.state:undefined;
    if (history.state?.recoveryParent!==route.editorKey) {
      const identity=creating?{spottr:'exercises'}:{spottr:'exercise',exerciseId:route.sourceId ?? route.exerciseId};
      const context=creating?{query:route.rosterReturn?.query}:{rosterReturn:route.rosterReturn};
      history.pushState({...identity,...context,picker:route.picker,
        returnTo:parent?.returnTo ?? {id:creating?'exercise-new':route.spottr},recoveryParent:route.editorKey},'');
    }
    const recovered={...route,fromList:undefined,backSteps:undefined,originalSteps:undefined};
    history.pushState(recovered,'');
    return recovered;
  }
  const editor=exerciseEditor({getStore,show,focus,bib,reveal,navigate,recoverRoute,onSaved(route,row) {
    const copying=route.spottr==='exercise-copy';
    flash={id:row.id,text:copying?`Copy saved as #${String(row.bib).padStart(2,'0')}. Original unchanged.`:route.spottr==='exercise-edit'?'Changes saved for future workouts.':'Exercise saved.'};
    if (route.spottr==='exercise-edit') {
      history.replaceState({spottr:'exercise',picker:route.picker,exerciseId:row.id,rosterReturn:route.rosterReturn,fromList:route.fromList,backSteps:(route.backSteps ?? 1)+1,
        ...(route.originalSteps?{originalSteps:route.originalSteps+1}:{})},'');
      history.back();
    } else {
      history.replaceState({spottr:'exercise',picker:route.picker,exerciseId:row.id,rosterReturn:route.rosterReturn,fromList:copying?route.fromList:true,
        ...(copying?{originalSteps:1}:{})},'');
      navigate();
    }
  }});
  function openEditor(spottr,button,identity={}) {
    const state=history.state;
    const editorKey=crypto.randomUUID(), parent={...state,returnTo:{id:button.id,y:button.closest('main').scrollTop}};
    editorParent={key:editorKey,state:parent};
    history.replaceState(parent,'');
    const rosterReturn=spottr==='exercise-new'?{query:parent.query,returnTo:parent.returnTo}:state.rosterReturn;
    history.pushState({spottr,editorKey,picker:state.picker,...identity,rosterReturn,fromList:state.fromList,backSteps:state.backSteps,
      originalSteps:state.originalSteps},'');
    navigate();
  }
  function backToList(state) {
    if (state.fromList) history.go(-(state.backSteps ?? 1));
    else {
      history.replaceState({spottr:'exercises',picker:state.picker,...state.rosterReturn},'');
      navigate();
    }
  }
  function detailFrame(state, body) {
    const panel=show(state.originalSteps?backOriginal:back,body);
    panel.querySelector('#exercise-back').onclick=event=>{
      event.currentTarget.disabled=true;
      if (state.originalSteps) history.go(-state.originalSteps);
      else backToList(state);
    };
    return panel;
  }
  function failure(panel, retry) {
    const notice=panel.querySelector('.exercise-read-error');
    notice.innerHTML='<p class="problem" role="alert">Couldn’t load exercises</p><button class="link">Retry</button>';
    notice.lastElementChild.onclick=retry;
    reveal(notice.firstElementChild);
  }
  async function list(state) {
    const panel=show(state.picker?'<button class="link" id="exercise-picker-cancel">← Cancel picker</button>':brand,`<div class="exercise-split"><div>${mast(state.picker)}<div class="exercise-search-area"></div></div><div class="exercise-results" aria-busy="true"><p role="status">Loading exercises…</p></div></div>`, state.picker?undefined:'exercises');
    if (state.picker) panel.querySelector('#exercise-picker-cancel').onclick=()=>pick(history.state);
    const results=panel.querySelector('.exercise-results');
    const stillHere=()=>panel.isConnected && history.state===state;
    let rows;
    try {rows=await getStore().readExercises();}
    catch {
      if (!stillHere()) return;
      results.removeAttribute('aria-busy');
      results.innerHTML='<div class="exercise-read-error"></div>';
      failure(panel,()=>list(history.state));
      return;
    }
    if (!stillHere()) return;
    results.removeAttribute('aria-busy');
    const searchArea=panel.querySelector('.exercise-search-area');
    searchArea.insertAdjacentHTML('afterend','<button class="exercise-key" id="exercise-new">＋ New exercise</button>');
    const add=panel.querySelector('#exercise-new');
    add.onclick=()=>openEditor('exercise-new',add);
    if (!rows.length && !state.returnTo?.exerciseId) {
      results.innerHTML='<div class="exercise-empty"><h2>No exercises yet</h2><p>Your library is shared across all gyms.</p></div>';
      if (state.returnTo?.id) focus(document.getElementById(state.returnTo.id));
      return;
    }

    const names=new Map();
    for (const row of rows) {
      const name=exerciseSearchKey(row.name);
      names.set(name,(names.get(name) ?? 0)+1);
    }
    function cue(row) {
      if (!row.setup.trim() || names.get(exerciseSearchKey(row.name))<2) return '';
      const text=Array.from(row.setup);
      return `<small dir="auto" class="exercise-cue">${escape(text.slice(0,48).join(''))}${text.length>48?'…':''}</small>`;
    }
    panel.querySelector('.exercise-search-area').innerHTML=`<div class="exercise-search">${icon('M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0')}<input type="search" id="exercise-query" dir="auto" aria-label="Search exercises by name or category" placeholder="Name or category"><button class="link" id="exercise-clear" aria-label="Clear search">Clear</button></div>`;
    results.innerHTML='<p class="lab exercise-count" role="status"></p><div class="exercise-rows"></div>';
    const input=panel.querySelector('input'), clear=panel.querySelector('#exercise-clear');
    const roster=results.querySelector('.exercise-rows');
    input.value=state.query ?? '';
    function filter() {
      const query=input.value;
      const hits=searchExercises(rows,query);
      clear.hidden=!query;
      results.querySelector('[role=status]').textContent=query.trim()?`${hits.length} of ${rows.length} exercises`:`${hits.length} exercise${hits.length===1?'':'s'}`;
      roster.innerHTML=hits.length?`<ul>${hits.map(row=>`<li><button class="exercise-row" data-exercise-id="${escape(row.id)}">${bib(row)}<span><b dir="auto">${escape(row.name)}</b><small>${meta(row)}</small>${cue(row)}</span>${icon('M9 5l7 7-7 7')}</button></li>`).join('')}</ul>`:
        '<div class="exercise-empty"><h2>No matches</h2><p>Check the spelling or try a category.</p><button class="link" data-clear-query>Clear search</button></div>';
    }
    function changeQuery() {
      if (state.picker) rememberPicker(state.picker,input.value);
      history.replaceState({...history.state,query:input.value},'');
      filter();
    }
    function reset() {input.value='';changeQuery();focus(input);}
    input.oninput=changeQuery;
    clear.onclick=reset;
    roster.onclick=event=>{
      if (event.target.closest('[data-clear-query]')) return reset();
      const exerciseId=event.target.closest('[data-exercise-id]')?.dataset.exerciseId;
      if (!exerciseId) return;
      // Keep the roster destination even if recovery invalidates native offsets.
      const rosterReturn={query:input.value,returnTo:{exerciseId,y:panel.closest('main').scrollTop}};
      history.replaceState({...history.state,...rosterReturn},'');
      history.pushState({spottr:'exercise',picker:state.picker,exerciseId,rosterReturn,fromList:true},'');
      navigate();
    };
    filter();
    if (state.returnTo) {
      const {id,exerciseId,y}=state.returnTo;
      panel.closest('main').scrollTop=y ?? 0;
      const row=[...roster.querySelectorAll('[data-exercise-id]')].find(button=>button.dataset.exerciseId===exerciseId);
      focus(id?document.getElementById(id):row ?? input);
    }
  }
  async function detail(state) {
    if (typeof state.exerciseId!=='string' || !state.exerciseId) return detailFrame(state,'<h1>Exercise unavailable</h1>');
    const panel=detailFrame(state,'<h1>Exercise</h1><div class="exercise-read-error"><p role="status">Loading exercise…</p></div>');
    let row;
    try {row=await getStore().readExercise(state.exerciseId);}
    catch {
      if (panel.isConnected && history.state===state) failure(panel,()=>detail(history.state));
      return;
    }
    if (!panel.isConnected || history.state!==state) return;
    if (!row) return detailFrame(state,'<h1>Exercise unavailable</h1>');
    const message=flash?.id===row.id?flash.text:'';
    flash=undefined;
    const detailPanel=detailFrame(state,`${message?`<p class="exercise-success" role="status">${message}</p>`:''}<div class="exercise-split"><div class="exercise-patch">${bib(row)}<h1 dir="auto" tabindex="-1">${escape(row.name)}</h1><p>${meta(row)}</p></div><div><h2>Notes &amp; setup</h2><p dir="auto" class="exercise-notes">${escape(row.setup || 'No notes yet.')}</p><div class="exercise-setup-frames" role="region" aria-labelledby="exercise-setup-title"></div><button class="exercise-key" id="exercise-edit">Edit exercise</button><button class="link exercise-duplicate" id="exercise-copy">Duplicate</button></div></div>`);
    disposeFrames=mountSetupFrames(detailPanel.querySelector('.exercise-setup-frames'),row.media ?? [],{
      viewer:mediaViewer,readAsset:key=>getStore().readMediaAsset(key)
    });
    const edit=detailPanel.querySelector('#exercise-edit');
    const copy=detailPanel.querySelector('#exercise-copy');
    if (state.picker) {
      detailPanel.querySelector('.exercise-patch').insertAdjacentHTML('beforeend','<button class="btn" id="exercise-pick">Add to workout</button><div role="alert" id="exercise-pick-error"></div>');
      const add=detailPanel.querySelector('#exercise-pick');
      add.onclick=async()=>{
        add.disabled=true;
        try {
          const live=await getStore().readExercise(row.id);
          if (!add.isConnected || history.state!==state) return;
          if (live && pick(state,live)) return;
          throw new Error('Unavailable selection');
        } catch {
          if (!add.isConnected) return;
          add.disabled=false;
          const notice=detailPanel.querySelector('#exercise-pick-error');
          notice.textContent='Couldn’t link this exercise. Try again or return to Exercises.';
          reveal(notice);
        }
      };
    }
    edit.onclick=()=>openEditor('exercise-edit',edit,{exerciseId:row.id});
    copy.onclick=()=>openEditor('exercise-copy',copy,{sourceId:row.id});
    const target=[edit,copy].find(button=>button.id===state.returnTo?.id);
    if (target) {
      detailPanel.closest('main').scrollTop=state.returnTo.y ?? 0;
      focus(target);
    } else if (state.originalSteps) focus(detailPanel.querySelector('h1'));
  }
  return {list,detail,editor,disposeFrames() {disposeFrames?.();disposeFrames=undefined;}};
}