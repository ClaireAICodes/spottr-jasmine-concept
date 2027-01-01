const fields = {
  weightUnit:'Default weight unit',
  overloadCues:'Progressive overload cues',
  restMinuteMarks:'Rest minute marks',
};
const describe = value => typeof value==='boolean' ? (value?'On':'Off') : value;
const toggle = (field,hint) => `<div class="workout-option">
  <button type="button" data-choice="${field}" role="switch" aria-label="${fields[field]}" aria-describedby="${field}-hint">
    ${fields[field]} <span aria-hidden="true"></span></button><p id="${field}-hint">${hint}</p></div>`;

export const workoutPreferencesMarkup = `<article class="backup-box workout-preferences" aria-labelledby="workout-preferences-title">
  <div class="workout-preferences-mast"><h2 id="workout-preferences-title">Workout preferences</h2><img src="spot.svg" alt=""></div>
  <p>Choices are saved on this device. Overload cues and minute marks apply on Rest. Choose kg or lb for targets and logged weights. Saved records stay the same.</p>
  <div class="workout-choices" hidden>
    <div role="radiogroup" aria-labelledby="workout-unit-title">
      <strong id="workout-unit-title">${fields.weightUnit}</strong>
      <div class="workout-units">${['kg','lb'].map(unit=>`<label><input type="radio" name="workout-unit" data-choice="weightUnit" value="${unit}" aria-label="${unit==='kg'?'Kilograms':'Pounds'}"> ${unit}</label>`).join('')}</div>
    </div>
    ${toggle('overloadCues','For comparisons with the plan during rest.')}
    ${toggle('restMinuteMarks','For whole minutes below the rest timer.')}
  </div>
  <p class="workout-preference-status" role="status">Reading preferences…</p>
  <p class="workout-preference-error" role="alert"></p>
  <div class="backup-actions" hidden>
    <button type="button" class="alt" data-action="retry"></button>
    <button type="button" class="alt" data-action="keep" hidden>Keep current</button>
  </div>
</article>`;

export function mountWorkoutPreferences(panel,store) {
  const get = selector => panel.querySelector(selector);
  const choices = get('.workout-choices');
  const controls = [...choices.querySelectorAll('[data-choice]')];
  const message = get('[role=status]'), error = get('[role=alert]');
  const retry = get('[data-action=retry]'), keep = get('[data-action=keep]');
  let confirmed, pending = false, rejected;
  const controlFor = (field,value) => controls.find(control => control.dataset.choice===field &&
    (field!=='weightUnit' || control.value===value));
  const focus = control => control?.focus({preventScroll:true});
  panel.addEventListener('focusin',({target}) => {
    const rail = document.querySelector('nav');
    const rect = target.getBoundingClientRect();
    if (rect.top<6 || rect.bottom+6>(rail?.getBoundingClientRect().top ?? innerHeight)) {
      target.scrollIntoView({block:'center',behavior:'instant'});
    }
  });
  function paint() {
    choices.hidden = !confirmed;
    retry.parentElement.hidden = !rejected && (pending || !!confirmed);
    retry.textContent = rejected ? `Retry ${describe(rejected.value)}` : 'Retry read';
    keep.hidden = !rejected;
    for (const control of controls) {
      const value = confirmed?.preferences[control.dataset.choice];
      if (control.type==='radio') control.checked = value===control.value;
      else {
        control.setAttribute('aria-checked',value===true);
        control.lastElementChild.textContent = confirmed ? describe(value) : '';
      }
      control.setAttribute('aria-disabled',pending || !!rejected);
    }
  }
  async function read(origin,changed=false) {
    pending = true;
    message.textContent = 'Reading preferences…';
    error.textContent = '';
    // Keep an initiating Retry in the tab order during the operation.
    retry.setAttribute('aria-disabled','true');
    try { confirmed = await store.readWorkoutPreferences(); }
    catch { confirmed = undefined; }
    if (!panel.isConnected) return;
    const returnFocus = origin && document.activeElement===origin;
    pending = false;
    message.textContent = confirmed ? (changed?'Preferences changed. Check your choices.':'On this device') : '';
    if (!confirmed) error.textContent = 'Couldn’t read workout preferences.';
    retry.removeAttribute('aria-disabled');
    paint();
    if (returnFocus) focus(confirmed ? controlFor(origin.dataset.choice ?? 'weightUnit',confirmed.preferences.weightUnit) : retry);
  }
  async function save(intent,origin) {
    if (pending || !confirmed) return;
    pending = true;
    message.textContent = 'Saving…';
    error.textContent = '';
    retry.setAttribute('aria-disabled','true');
    keep.setAttribute('aria-disabled','true');
    paint();
    const {field,value} = intent;
    let result, aborted = false;
    try { result = await store.setWorkoutPreference(field,value,confirmed.revision); }
    catch (failure) { aborted = failure?.code==='abort' || failure?.name==='AbortError'; }
    if (!panel.isConnected) return;
    const returnFocus = document.activeElement===origin;
    pending = false;
    retry.removeAttribute('aria-disabled');
    keep.removeAttribute('aria-disabled');
    if (result?.status==='saved') {
      confirmed = result;
      rejected = undefined;
      message.textContent = `${fields[field]}: ${describe(value)} saved on this device.`;
      paint();
      if (returnFocus) focus(controlFor(field,value));
    } else if (aborted) {
      rejected = intent;
      message.textContent = '';
      error.textContent = `${fields[field]} not saved. Still ${describe(confirmed.preferences[field])}.`;
      paint();
      if (returnFocus) focus(retry);
    } else {
      rejected = undefined;
      // No retry of the old intent: only a new choice can write after reread.
      return read(origin,true);
    }
  }
  panel.addEventListener('change',({target}) => {
    if (target.type!=='radio') return;
    const {value} = target;
    paint(); // Undo the browser's tentative selection until commit.
    if (!rejected && confirmed?.preferences.weightUnit!==value) save({field:'weightUnit',value},target);
  });
  panel.addEventListener('keydown',event => {
    if (event.target.type==='radio' && (pending || rejected) && /^(Arrow| $)/.test(event.key)) event.preventDefault();
  });
  panel.addEventListener('click',event => {
    const button = event.target.closest('button');
    if (!button || pending) return;
    if (button===retry) return rejected ? save(rejected,retry) : read(retry);
    if (button===keep && rejected) {
      const {field} = rejected;
      const returnFocus = document.activeElement===keep;
      rejected = undefined;
      error.textContent = '';
      message.textContent = `${fields[field]}: keeping ${describe(confirmed.preferences[field])}.`;
      paint();
      if (returnFocus) focus(controlFor(field,confirmed.preferences[field]));
      return;
    }
    const field = button.dataset.choice;
    if (field && !rejected && confirmed) save({field,value:!confirmed.preferences[field]},button);
  });
  read();
}
