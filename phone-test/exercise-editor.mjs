import {normalizeExerciseDraft,exerciseSearchKey} from './exercise.mjs';
import {setupMediaEditor} from './exercise-media-editor.mjs';

const keys=['name','category','setup'];
const same=(a,b)=>keys.every(key=>a[key]===b[key]);
const sameLinks=(a,b)=>a.length===b.length && a.every((ref,i)=>ref.key===b[i].key);

export function exerciseEditor({getStore,show,focus,bib,onSaved,reveal,navigate,recoverRoute}) {
  let active;
  function release(draft) {
    draft.leaving=true;
    draft.disposeMedia?.();
    if (active===draft) active=undefined;
  }
  function recover(draft) {
    if (!draft.panel.isConnected || !draft.fallback) return;
    if (history.state?.editorKey!==draft.route.editorKey) draft.route=recoverRoute(draft.route);
    draft.fallback=false;
  }
  function finishRestore(draft, restored) {
    const {done,ask,timer}=draft.restore;
    clearTimeout(timer);
    draft.restore=undefined;
    draft.fallback=!restored;
    // Keep the mounted form (including the original revision and write intent).
    // A working form decides after settlement: successful writes must not replay.
    if (draft.fallback && !draft.working) recover(draft);
    done();
    if (!draft.working && ask && draft.panel.isConnected) draft.confirm?.();
  }
  function interceptBack() {
    const draft=active;
    if (!draft?.panel.isConnected || draft.leaving) return false;
    if (draft.fallback) return true; // A live operation still owns this editor.
    if (history.state?.editorKey===draft.route.editorKey) {
      if (draft.restore) finishRestore(draft,true);
      return true;
    }
    if (!draft.working && !draft.dirty?.()) {
      release(draft);
      return false;
    }
    if (!draft.restore) {
      let done;
      const ready=new Promise(resolve=>{done=resolve;});
      // A history-menu jump can land more than one entry behind this editor.
      // A throttled/no-op traversal may not dispatch popstate at all.
      const timer=setTimeout(()=>finishRestore(draft,history.state?.editorKey===draft.route.editorKey),1000);
      draft.restore={ready,done,ask:!draft.working,timer,steps:0};
    }
    if (draft.restore.steps++>=8) {
      finishRestore(draft,false);
      return true;
    }
    history.forward();
    return true;
  }
  async function render(route) {
    const editing=route.spottr==='exercise-edit';
    const copying=route.spottr==='exercise-copy';
    const existing=editing || copying;
    const sourceId=copying?route.sourceId:route.exerciseId;
    const heading=copying?'Duplicate exercise':editing?'Edit exercise':'New exercise';
    const panel=show(`<button class="link" id="exercise-editor-back">← Back to ${copying?'Original':existing?'Exercise':'Exercises'}</button>`,
      `<div class="exercise-editor-body"><h1>${heading}</h1><div class="exercise-read-error"><p role="status">Loading exercises…</p></div></div>`);
    const state=active={route,panel};
    const here=()=>!state.leaving && panel.isConnected && history.state?.editorKey===route.editorKey;
    function leave(force=false) {
      if (state.working || state.leaving || state.restore) return;
      if (!force && state.dirty?.()) return state.confirm();
      release(state);
      history.back();
    }
    panel.querySelector('header button').onclick=()=>leave();
    panel.onkeydown=event=>{
      if (event.key==='Escape' && !panel.querySelector('dialog[open]')) {
        event.preventDefault();leave();
      }
    };
    let rows;
    try {rows=await getStore().readExercises();}
    catch {
      if (!here()) return;
      const area=panel.querySelector('.exercise-read-error');
      area.innerHTML='<p class="problem" role="alert">Couldn’t load exercises</p><button class="link">Retry</button>';
      area.lastElementChild.onclick=()=>render(route);
      reveal(area.firstElementChild);
      return;
    }
    if (!here()) return;
    const base=existing?rows.find(row=>row.id===sourceId):undefined;
    if (existing && !base) {
      panel.querySelector('h1').textContent='Exercise unavailable';
      panel.querySelector('.exercise-read-error').remove();
      return;
    }
    let id=editing?base.id:crypto.randomUUID();
    let intent, stale=false;
    function form(initial) {
      state.disposeMedia?.();
      panel.querySelector('.exercise-editor-body').innerHTML=`<div class="exercise-split"><div><h1 tabindex="-1">${heading}</h1>${copying?
        `<div class="exercise-transfer">${bib(initial)} Original <span aria-hidden="true">→</span> <span class="exercise-bib exercise-bib-new" aria-hidden="true"></span> <span>New</span></div><p>This makes a separate exercise. Your original stays unchanged.</p>`:editing?
        `<div class="exercise-transfer">${bib(initial)} Shared exercise</div><p>Changes apply to future workouts using this entry. Your current workout and History stay as they are.</p>`:
        '<p>Available across all your gyms.</p>'}</div><form class="exercise-form" novalidate>
        <label for="exercise-name">Exercise name</label><input id="exercise-name" name="name" required dir="auto" aria-describedby="exercise-invalid exercise-same">
        <p id="exercise-invalid" role="alert"></p><p id="exercise-same" role="status"></p>
        <label for="exercise-category">Category <small>Optional</small></label><input id="exercise-category" name="category" dir="auto" placeholder="e.g. Chest">
        <label for="exercise-setup">Notes &amp; setup <small>Optional</small></label><textarea id="exercise-setup" name="setup" dir="auto" rows="4" placeholder="Seat, grip or a cue to remember"></textarea>
        <section class="setup-media" aria-labelledby="setup-media-title"></section>
        <div class="exercise-recovery"><div role="alert" tabindex="-1"></div><button type="${copying?'button':'submit'}" class="exercise-key" id="exercise-save">${copying?'Save copy':editing?'Save changes':'Save exercise'}</button></div>
        <button type="button" class="link exercise-cancel">Cancel</button></form></div>
        <dialog class="exercise-editor-dialog" aria-labelledby="exercise-confirm-title" aria-describedby="exercise-confirm-text"><h2 id="exercise-confirm-title"></h2><p id="exercise-confirm-text"></p>
        <button class="exercise-key" autofocus>Keep editing</button><button class="link"></button></dialog>`;
      const find=selector=>panel.querySelector(selector);
      const formEl=find('form'), fields=keys.map(key=>formEl.elements.namedItem(key));
      const [name]=fields, save=find('#exercise-save'), dialog=find('dialog');
      const notice=find('.exercise-recovery [role=alert]'), initialFields=copying?{...initial,name:`${initial.name} (copy)`}:initial ?? {name:'',category:'',setup:''};
      fields.forEach(field=>{field.value=initialFields[field.name];});
      // HTML controls canonicalize line breaks. Preserve the loaded raw value
      // when its displayed value has not changed.
      const values=()=>Object.fromEntries(fields.map(field=>[field.name,field.value]));
      const displayed=values();
      const saveLabel=save.textContent;
      function revised() {
        if (intent && !stale && !save.hidden) {
          intent=undefined;
          notice.textContent='';
          save.textContent=saveLabel;
        }
      }
      const media=setupMediaEditor(find('.setup-media'),{initial:initial?.media,
        readAsset:key=>getStore().readMediaAsset(key),focus,changed(){
          const pending=media.pending();
          if (intent && !pending && !sameLinks(media.intent(),intent.attachments)) revised();
          save.disabled=state.working || pending;
        }});
      state.disposeMedia=media.dispose;
      state.dirty=()=>stale || !!intent || media.dirty() || !same(values(),displayed);
      const draftFields=()=>Object.fromEntries(fields.map(field=>[field.name,field.value===displayed[field.name]?initialFields[field.name]:field.value]));
      const update=()=>{
        name.removeAttribute('aria-invalid');
        find('#exercise-invalid').textContent='';
        find('#exercise-same').textContent=rows.some(row=>row.id!==id && exerciseSearchKey(row.name)===exerciseSearchKey(name.value))?
          'Same name, separate entries. Check the number.':'';
      };
      formEl.oninput=event=>{if (fields.includes(event.target)) {revised();update();}};
      update();
      find('.exercise-cancel').onclick=()=>leave();
      const [keep,confirm]=dialog.querySelectorAll('button');
      function ask(reload=false) {
        if (dialog.open) return;
        const prior=document.activeElement, main=panel.closest('main'), y=main.scrollTop;
        find('#exercise-confirm-title').textContent=reload?'Replace your draft?':'Discard changes?';
        find('#exercise-confirm-text').textContent=reload?'Your unsaved changes will be lost.':'Your edits haven’t been saved.';
        confirm.textContent=reload?'Replace draft':'Discard changes';
        keep.onclick=()=>dialog.close();
        confirm.onclick=()=>{dialog.close();if (reload) reloadSaved();else leave(true);};
        dialog.onclose=()=>{
          if (state.leaving || !panel.isConnected) return;
          if (prior.isConnected && !prior.disabled) {prior.focus({preventScroll:true});main.scrollTop=y;}
          else focus(find('#exercise-name'));
        };
        dialog.showModal();
      }
      state.confirm=ask;
      const controls=working=>{
        state.working=working;
        fields.forEach(field=>{field.readOnly=working;});
        media.lock(working);
        save.disabled=working || media.pending();
      };
      const failure=(text,action)=>{
        notice.textContent=text;
        save.textContent=action;
        notice.focus({preventScroll:true});
        notice.parentElement.scrollIntoView({block:'center',behavior:'instant'});
      };
      async function reloadSaved() {
        controls(true);
        try {
          const latest=await getStore().readExercises();
          await state.restore?.ready;
          recover(state);
          if (!here()) return;
          const row=latest.find(row=>row.id===sourceId);
          if (!row) {failure('Exercise unavailable. Your draft is still here.','Reload saved version');return;}
          rows=latest;intent=undefined;stale=false;
          if (copying) id=crypto.randomUUID();
          form(row);focus(find('#exercise-name'));
        } catch {
          await state.restore?.ready;
          recover(state);
          if (here()) failure('Couldn’t reload the saved version. Your draft is still here.','Reload saved version');
        } finally {controls(false);}
      }
      async function submit() {
        if (state.working || state.leaving || state.restore || save.hidden || media.pending()) return;
        if (stale) return ask(true);
        let attempt;
        try {attempt=intent ?? {fields:normalizeExerciseDraft(draftFields()),attachments:media.intent()};}
        catch {
          find('#exercise-invalid').textContent='Enter an exercise name.';
          name.setAttribute('aria-invalid','true');focus(name);return;
        }
        controls(true);notice.textContent='';save.textContent='Saving…';
        find('#exercise-same').textContent='Saving…';
        let result, rejected=false;
        try {
          const store=getStore();
          const {fields,attachments}=attempt;
          if (editing && intent) {
            const latest=await store.readExercise(id);
            if (latest?.revision!==initial.revision) {
              result=latest?.revision===initial.revision+1 && same(latest,fields) &&
                sameLinks(latest.media ?? [],attachments)?
                {status:'unchanged',exercise:latest}:{status:latest?'stale':'missing'};
            }
          }
          result ??= await (copying?store.copyExercise(id,sourceId,initial.revision,fields,attachments):
            editing?store.editExercise(id,initial.revision,fields,attachments):store.createExercise(id,fields,attachments));
        } catch {rejected=true;intent=attempt;}
        await state.restore?.ready;
        controls(false);
        const saved=!rejected && (result.status==='saved' || result.status==='unchanged');
        if (saved && state.fallback && history.state?.editorKey!==state.route.editorKey) {
          release(state);
          if (panel.isConnected) navigate();
          return;
        }
        recover(state);
        if (!here()) return;
        update();
        if (rejected) return failure('Couldn’t save on this device. Your draft is still here. If storage is full, free space or remove media.','Retry save');
        if (saved) {
          release(state);
          return onSaved(state.route,result.exercise);
        }
        stale=existing;
        if (existing) return failure(result.status==='missing'?'Exercise unavailable. Your draft hasn’t been saved.':
          'This exercise changed elsewhere. Your draft hasn’t been saved. Reload to replace it with the saved version.','Reload saved version');
        // A different receipt under this UUID must never be overwritten or
        // silently retried under a fresh identity.
        intent=attempt;controls(false);
        save.hidden=true;
        failure('This save conflicts with an existing entry. Your draft hasn’t been saved.','');
      }
      formEl.onsubmit=event=>{event.preventDefault();if (!copying) submit();};
      if (copying) save.onclick=submit;
    }
    form(base);
    focus(panel.querySelector('h1'));
  }
  return {render,interceptBack};
}