import {escape} from './queue.mjs';
import {validateGymDraft} from './save.mjs';

const tag = (label, detail) => `<i class="gym-eye" aria-hidden="true"></i><span><strong class="lab">My gyms</strong><b>${escape(label)}</b><small>${detail}</small></span>`;
const workoutContext = gym => gym===undefined?'Workout: Foundry · Fictional demo':`Workout: ${escape(gym)}`;
export const homeGymTag = gym => `<button id="my-gyms" class="gym-slip">${tag('Reading active gym…',workoutContext(gym))}</button>`;

function labels(profiles, row) {
  const names = profiles.filter(p => p.name === row.name);
  const peers = names.filter(p => p.address === row.address);
  let size = 6;
  while (names.some(p => p.id !== row.id && p.id.slice(0,size) === row.id.slice(0,size))) size++;
  const suffix = ` · ID ${row.id.slice(0,size)}`;
  return {name:row.name + (peers.length > 1 ? suffix : ''), active:row.name + (names.length > 1 ? suffix : '')};
}
const committed = result => ['saved','unchanged'].includes(result.status);
const samePoint = (a,b) => a === b || a && b && a.latitude === b.latitude && a.longitude === b.longitude && a.accuracy === b.accuracy;
const matches = (row, fields) => row && row.name === fields.name && row.address === fields.address && samePoint(row.point,fields.point);

const captureTimeout = 12000;
const captureErrors = {
  1:'Permission denied. Allow location in site settings to retry.',
  2:'Location unavailable. Check device location services.',
  3:'No fix in time. Try an open area.'
};
const newGymId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)),byte => byte.toString(16).padStart(2,'0')).join('');

function deviceLocation(station, initial, {locked, reveal, focus}) {
  const locate = station.querySelector('#gym-locate');
  const remove = station.querySelector('#gym-remove');
  const status = station.querySelector('[role=status]');
  const failure = station.querySelector('.gym-location-error');
  const output = station.querySelector('.gym-point');
  let point = initial, request;

  function render(message = '', error = '') {
    output.hidden = !point;
    output.firstElementChild.textContent = point ? (samePoint(point,initial) ? 'Saved coordinates' : 'Coordinates to save') : '';
    output.lastElementChild.textContent = point ? `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)} · ±${Math.round(point.accuracy)} m` : '';
    status.textContent = message;
    failure.textContent = error;
    locate.textContent = request ? 'Cancel capture' : error ? 'Retry location' : point ? 'Replace location' : 'Use current location';
    remove.hidden = !point || !!request;
  }
  function stop(message = 'Capture cancelled.') {
    if (!request) return;
    clearTimeout(request.timer);
    request = undefined;
    render(message);
  }
  function fail(code, unsupported = false) {
    const restore = document.activeElement === locate;
    const message = unsupported ? 'Location isn’t supported here. Enter the address manually.' :
      `${captureErrors[code] ?? captureErrors[2]}${point ? ' Previous coordinates kept.' : ' You can still save manually.'}`;
    render('',message);
    // When the user has already moved on, announce without interrupting them.
    if (restore) reveal(failure);
  }
  locate.onclick = () => {
    if (locked()) return;
    if (request) return stop();
    const geolocation = globalThis.isSecureContext && navigator.geolocation;
    if (typeof geolocation?.getCurrentPosition !== 'function') return fail(undefined,true);
    // Identity is scoped to this editor form and issued anew for every request.
    const token = request = {};
    const accept = () => {
      if (request !== token || !station.isConnected || locked()) return false;
      clearTimeout(token.timer);
      request = undefined;
      return true;
    };
    const reject = ({code}) => {if (accept()) fail(code);};
    render(`Finding your location… Saving now stops capture.${point ? ' Existing coordinates will be kept.' : ''}`);
    // The platform timeout may exclude time spent waiting on permission.
    token.timer = setTimeout(() => reject({code:3}),captureTimeout);
    try {
      geolocation.getCurrentPosition(position => {
        if (!accept()) return;
        try {point = validateGymDraft({name:'Gym',point:position.coords ?? {}}).point;}
        catch {return fail(2);}
        render('Check the coordinates before saving.');
      },reject,{maximumAge:0,timeout:captureTimeout});
    } catch {reject({code:2});}
  };
  remove.onclick = () => {
    if (locked() || request) return;
    point = null;
    render('No coordinates to save.');
    focus(locate);
  };
  const updateOffline = () => {
    station.querySelector('#gym-location-offline').hidden = navigator.onLine;
  };
  updateOffline();
  render();
  const setBusy = busy => {
    for (const button of [locate,remove]) {
      if (busy) button.setAttribute('aria-disabled','true');
      else button.removeAttribute('aria-disabled');
    }
  };
  return {stop,updateOffline,setBusy,get point() {return point;}};
}

export function gymViews({getStore, frame, reveal, navigate}) {
  let editor, returning;
  addEventListener('pagehide',() => editor?.location?.stop());
  for (const event of ['online','offline']) addEventListener(event,() => editor?.location?.updateOffline());
  const $ = id => document.getElementById(id);
  const show = (body, kind) => {
    $('status').textContent = '';
    frame(body,false,'',undefined,`gym-screen gym-${kind}`);
    return document.querySelector('.gym-screen');
  };
  const alert = (panel,text) => {
    const notice = panel.querySelector('[role=alert]');
    notice.textContent = text;
    notice.classList.add('problem');
    reveal(notice);
  };
  function focus(control) {
    control?.focus({preventScroll:true});
    control?.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  async function fillHomeTag(gym) {
    const control = $('my-gyms');
    try {
      const {profiles,selection} = await getStore().readGyms();
      if (!control.isConnected) return;
      const row = profiles.find(p => p.id === selection.id);
      control.classList.toggle('gym-active',!!row);
      control.innerHTML = tag(row ? labels(profiles,row).active : 'No active gym',workoutContext(gym));
    } catch {
      if (control.isConnected) control.innerHTML = tag('Active gym unavailable',workoutContext(gym));
    }
  }
  function open() {
    history.replaceState({spottr:'home',fromGyms:{id:'my-gyms',y:document.querySelector('main').scrollTop}},'');
    history.pushState({spottr:'gyms',fromHome:true},'');
    navigate();
  }
  function startEditor(id, invoker) {
    history.pushState({spottr:'gym-editor',id,invoker,y:scrollY},'');
    navigate();
  }
  function restoreList(panel) {
    if (!returning) return;
    const {invoker,y} = returning;
    returning = undefined;
    scrollTo(0,y ?? 0);
    focus($(invoker) || $('gym-add'));
  }
  function list() {
    editor?.location?.stop();
    editor = undefined;
    const panel = show(`<div class="gym-lead"><h1>My gyms</h1><img src="spot.svg" alt=""></div>
      <div class="gym-grid"><div class="gym-stack"><button id="gym-add" class="btn">Add gym</button>
      <p>Active gym is for future planning. It won’t change your current workout or History.</p></div>
      <div class="gym-stack"><h2>Personal gyms</h2><div role="alert"></div><div class="gym-list-body" aria-busy="true">Loading gyms…</div></div></div>`, 'list');
    const area = panel.querySelector('.gym-list-body');
    const notice = panel.querySelector('[role=alert]');
    let snapshot, working = false;
    const add = $('gym-add');
    add.disabled = true;
    add.onclick = () => {if (!working) startEditor(undefined,add.id);};
    const rowControl = (kind,id) => `gym-${kind}-${id}`;
    function draw(snap, changed, nextFocus) {
      area.before(notice);
      snapshot = snap;
      const {profiles,selection} = snap;
      area.removeAttribute('aria-busy');
      add.disabled = false;
      area.innerHTML = profiles.length ? `<ul>${profiles.map(row => {
        const chosen = selection.id === row.id, name = escape(labels(profiles,row).name);
        const address = row.address ? `<small>${escape(row.address)}</small>` : '';
        return `<li class="gym-row${chosen?' gym-active':''}${chosen && changed?' gym-snap':''}">
          <button class="gym-pick" id="${escape(rowControl('pick',row.id))}" aria-pressed="${chosen}">
          <i class="gym-eye" aria-hidden="true"></i><span><strong class="lab">${chosen?'Active':'Select gym'}</strong><b>${name}</b>${address}</span></button>
          <button class="link" id="${escape(rowControl('edit',row.id))}" aria-label="Edit ${name}${row.address ? `, ${escape(row.address)}` : ''}">Edit</button></li>`;
      }).join('')}</ul>${selection.id ? '<button id="gym-clear" class="link">Clear active gym</button>' : ''}` : '<p>No gyms saved yet. Add your first gym to get started.</p>';
      for (const row of profiles) {
        $(rowControl('pick',row.id)).onclick = () => select(row.id);
        $(rowControl('edit',row.id)).onclick = () => {if (!working) startEditor(row.id,rowControl('edit',row.id));};
      }
      if ($('gym-clear')) $('gym-clear').onclick = () => select(null);
      if (nextFocus) focus($(nextFocus));
      restoreList(panel);
    }
    function retry(text) {
      area.before(notice);
      snapshot = undefined;
      area.removeAttribute('aria-busy');
      area.innerHTML = '<button id="gym-retry" class="link">Reload gyms</button>';
      $('gym-retry').onclick = () => load(true);
      alert(panel,text);
    }
    async function load(retrying) {
      notice.textContent = '';
      area.setAttribute('aria-busy','true');
      try {
        const saved = await getStore().readGyms();
        if (panel.isConnected) draw(saved,false,retrying?'gym-add':undefined);
      } catch {
        if (panel.isConnected) retry('Can’t load gyms. Try again.');
      }
    }
    async function select(id) {
      if (working || !snapshot || snapshot.selection.id === id) return;
      const previous = snapshot.selection;
      const invoker = id === null ? 'gym-clear' : rowControl('pick',id);
      working = true;
      const controls = [...panel.querySelectorAll('button')].filter(b => b.id !== 'home');
      controls.forEach(b => b.setAttribute('aria-disabled','true'));
      notice.textContent = '';
      try {
        let result;
        try {result = await getStore().setActiveGym(previous,id);} catch { /* Reconcile before enabling retries. */ }
        if (!panel.isConnected) return;
        if (result && !committed(result)) return retry('Active gym changed in another view. Reload gyms before choosing again.');
        if (result) {
          draw({...snapshot,selection:result.selection},id !== null,id === null ? rowControl('pick',previous.id) : invoker);
          $('status').textContent = id === null ? 'Active gym cleared.' : 'Active gym saved.';
        } else {
          const saved = await getStore().readGyms();
          if (!panel.isConnected) return;
          if (saved.selection.id === id && saved.selection.revision === previous.revision+1) {
            return draw(saved,false,id === null ? rowControl('pick',previous.id) : invoker);
          }
          if (saved.selection.revision !== previous.revision) return retry('Active gym changed in another view. Reload gyms before choosing again.');
          draw(saved,false);
          // Place recovery directly before its keyboard retry target.
          const control = $(invoker);
          if (!control) return retry('Active gym wasn’t saved. Reload gyms to try again.');
          const row = control.closest('li');
          if (row) row.prepend(notice);
          else control.before(notice);
          alert(panel,'Active gym wasn’t saved. Try again.');
        }
      } catch {
        if (panel.isConnected) retry('Can’t load gyms. Reload before choosing again.');
      } finally {
        controls.forEach(b => b.removeAttribute('aria-disabled'));
        working = false;
      }
    }
    load(false);
  }
  function edit(route) {
    editor?.location?.stop();
    returning = {invoker:route.invoker,y:route.y};
    const panel = show(`<h1>${route.id ? 'Edit gym' : 'Add gym'}</h1><div class="gym-editor-body">${route.id?'Loading gym…':''}</div>`, 'editor');
    const area = panel.querySelector('.gym-editor-body');
    $('home').textContent = '← Back';
    const state = editor = {route,panel};
    $('home').onclick = event => {event.stopPropagation();leave();};
    function leave(saved = false) {
      if (state.working || state.leaving) return;
      state.location?.stop();
      if (!saved && state.dirty?.()) return discard();
      state.leaving = true;
      history.back();
    }
    function discard() {
      const dialog = $('gym-discard');
      if (dialog.open) return;
      state.resumeFocus = document.activeElement;
      dialog.showModal();
    }
    state.discard = discard;
    function form(base) {
      state.location?.stop();
      const id = base?.id ?? newGymId();
      const initial = base ?? {name:'',address:'',point:null};
      area.innerHTML = `<form novalidate><div class="gym-stack">
        <label class="gym-field">Name <small>(required)</small><input id="gym-name" required aria-describedby="gym-name-error"></label><p id="gym-name-error" role="alert"></p>
        <label class="gym-field">Address <small>(optional)</small><input id="gym-address"></label><p>Enter an address manually. No lookup.</p></div>
        <div class="gym-stack"><div class="gym-station gym-stack" role="region" aria-labelledby="gym-location-title">
          <h2 id="gym-location-title">Device location · optional</h2>
          <p>At the gym? Capture your coordinates once. They stay on this device and won’t fill in the address.</p>
          <p id="gym-location-offline" hidden>Offline. Location may still work. You can save without it.</p>
          <p class="gym-point" hidden><strong></strong><br><span></span></p>
          <p role="status" aria-atomic="true"></p><p class="gym-location-error" role="alert"></p>
          <div class="gym-location-actions"><button type="button" id="gym-locate">Use current location</button>
          <button type="button" class="link" id="gym-remove" hidden>Remove location</button></div></div>
        <div class="gym-stack"><div class="gym-save-error" role="alert"></div><button class="btn" id="gym-save">Save gym</button>
        <button class="link" type="button" id="gym-reload" hidden>Reload saved version</button><button type="button" class="link" id="gym-cancel">Cancel</button></div></div></form>
        <dialog id="gym-discard" aria-labelledby="gym-discard-title"><h2 id="gym-discard-title">Discard changes?</h2>
        <p>Your unsaved changes will be lost.</p><button id="gym-keep" class="btn" autofocus>Keep editing</button><button id="gym-drop" class="link">Discard changes</button></dialog>`;
      const name = $('gym-name'), address = $('gym-address'), save = $('gym-save'), reload = $('gym-reload');
      const notice = panel.querySelector('.gym-save-error');
      const panelForSave = notice.parentElement;
      const location = state.location = deviceLocation(panel.querySelector('.gym-station'),initial.point,{
        locked:() => state.working || state.leaving, reveal, focus
      });
      name.value = initial.name;
      address.value = initial.address;
      state.dirty = () => name.value !== initial.name || address.value !== initial.address || !samePoint(location.point,initial.point);
      $('gym-cancel').onclick = () => leave();
      const dialog = $('gym-discard');
      $('gym-keep').onclick = () => dialog.close();
      $('gym-drop').onclick = () => {dialog.close();leave(true);};
      dialog.onclose = () => {if (!state.leaving) focus(state.resumeFocus);};
      name.oninput = () => {name.removeAttribute('aria-invalid');$('gym-name-error').textContent = '';};
      let uncertain;
      function success() {
        returning = {...returning,invoker:`gym-pick-${id}`,y:returning?.y ?? 0};
        leave(true);
      }
      function stale() {
        save.hidden = true;
        reload.hidden = false;
        alert(panelForSave,'Gym changed in another view. Reload the saved version to replace this draft, or cancel.');
      }
      reload.onclick = async () => {
        if (state.working) return;
        location.stop();
        state.working = true;
        location.setBusy(true);
        reload.setAttribute('aria-disabled','true');
        try {
          const latest = await getStore().readGym(id);
          if (!panel.isConnected) return;
          if (!latest) return alert(panelForSave,'This gym no longer exists. Your draft is still here.');
          form(latest);
          focus($('gym-name'));
        } catch {
          if (panel.isConnected) alert(panelForSave,'Can’t reload the saved version. Your draft is still here.');
        } finally {
          state.working = false;
          location.setBusy(false);
          reload.removeAttribute('aria-disabled');
        }
      };
      panel.querySelector('form').onsubmit = async event => {
        event.preventDefault();
        if (state.working || save.hidden || state.leaving) return;
        location.stop('Capture stopped.');
        let fields;
        try {fields = validateGymDraft({name:name.value,address:address.value,point:location.point});}
        catch {
          name.setAttribute('aria-invalid','true');
          $('gym-name-error').textContent = 'Enter a gym name.';
          return focus(name);
        }
        const data = getStore();
        state.working = name.readOnly = address.readOnly = true;
        location.setBusy(true);
        save.setAttribute('aria-disabled','true');
        save.textContent = 'Saving…';
        notice.textContent = '';
        let saved = false;
        try {
          if (uncertain) {
            const row = await data.readGym(id);
            const expected = base?.revision;
            if (row?.revision !== expected) {
              if (row?.revision !== (expected ?? 0)+1 || !matches(row,uncertain)) return stale();
              if (matches(row,fields)) {saved = true;return;}
              return stale();
            }
            uncertain = undefined;
          }
          const result = await (base ? data.editGym(id,base.revision,fields) : data.createGym(id,fields));
          if (committed(result)) saved = true;
          else stale();
        } catch {
          uncertain ??= fields;
          if (panel.isConnected) alert(panelForSave,'Gym wasn’t confirmed saved. Your draft is still here. Try saving again.');
        } finally {
          state.working = name.readOnly = address.readOnly = false;
          location.setBusy(false);
          save.removeAttribute('aria-disabled');
          save.textContent = 'Save gym';
          if (saved && panel.isConnected) success();
        }
      };
    }
    async function read() {
      if (!route.id) return form();
      try {
        const base = await getStore().readGym(route.id);
        if (!panel.isConnected) return;
        if (base) return form(base);
      } catch { /* Render a read error, not a new profile. */ }
      if (!panel.isConnected) return;
      area.innerHTML = '<div role="alert"></div><button id="gym-retry" class="link">Retry read</button>';
      $('gym-retry').onclick = read;
      alert(area,'Can’t load this gym. Try again.');
    }
    read();
  }
  function interceptBack() {
    if (!editor?.panel.isConnected) return false;
    editor.location?.stop();
    if (editor.leaving || history.state?.spottr === 'gym-editor') return false;
    if (!editor.working && !editor.dirty?.()) return false;
    // Restore the editor entry without tearing down its live draft or dialog.
    history.pushState(editor.route,'');
    if (!editor.working) editor.discard();
    return true;
  }
  return {open,fillHomeTag,list,edit,interceptBack};
}