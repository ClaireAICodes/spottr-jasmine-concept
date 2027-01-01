import {escape} from './queue.mjs';
import {weightMarkup} from './weight-view.mjs';

const weight = value => weightMarkup(value,{grouped:true});
const date = value => Number.isFinite(value) ? new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}) : 'Date not recorded';
const plural = (n,word) => `${n} ${word}${n===1?'':'s'}`;
const meta = (name,gym) => `${escape(name ?? 'Workout')}${gym?' · '+escape(gym):''}`;
const counts = t => `${plural(t.logged,'set')} logged · ${t.skipped} skipped`;
const load = (value,reps) => `${weight(value)} × ${plural(reps,'rep')}`;
const plan = ({kg:value,reps}) => value===null && reps===null ? 'Not recorded' :
  `${value===null?'Weight not recorded':weight(value)} × ${reps===null?'Reps not recorded':plural(reps,'rep')}`;

export function score(vm,duration,{fresh=false,receipt=false}={}) {
  const t = vm.totals;
  return `<div class="closeout-score">
    <div class="closeout-banner${t.logged?'':' neutral'}"><div><strong class="lab">Total volume</strong>
      <p class="closeout-kg">${weight(t.kg)}</p>${vm.durationMs===null?'':`<p>Duration <b>${duration(vm.durationMs)}</b></p>`}</div>
      ${receipt&&t.logged?'<img src="spot.svg" alt="">':''}</div>
    <div class="closeout-stats">
      <div class="closeout-marks${fresh?' print':''}" aria-hidden="true">${vm.exercises.map(row=>`<span>${row.slots.map((slot,i)=>`<i class="${slot.status}" style="--mark-delay:${i*30}ms"></i>`).join('')}</span>`).join('')}</div>
      <p>${counts(t)}</p>
      <table aria-label="Exercise outcomes"><thead><tr><th scope="col">Exercises</th><th scope="col">Count</th></tr></thead><tbody>
      <tr><th scope="row">Completed</th><td>${t.completed}</td></tr>
      ${t.partial?`<tr><th scope="row">Partial</th><td>${t.partial}</td></tr>`:''}
      <tr><th scope="row">Skipped</th><td>${t.skippedExercises}</td></tr></tbody></table>
      <div class="closeout-prs">${t.weightPRs||t.volumePRs?`<span>Weight PRs: ${t.weightPRs}</span><span>Set volume PRs: ${t.volumePRs}</span>`:'No personal records'}</div>
    </div></div>`;
}

export const metadata = vm => `<p>${meta(vm.name,vm.gym)}<br>${date(vm.start)}</p>`;
export function ledger(vm,{quiet=false}={}) {
  return `<div class="closeout-ledger"><h2>Set ledger</h2><p>Loads are shown with reps. Set volume is load × reps.</p>${vm.exercises.map((row,i)=>{
    const name = escape(row.name ?? 'Exercise');
    const state = {completed:'Completed',partial:'Partial',skipped:'Skipped'}[row.status];
    return `<div class="closeout-occurrence"><h3><span>${i+1}</span> ${name}</h3><p>${state} · ${row.logged}/${row.slots.length} logged</p>
      <table aria-label="Exercise ${i+1}: ${name} sets"><thead><tr><th scope="col">Set</th><th scope="col">Planned</th><th scope="col">Actual</th></tr></thead><tbody>${row.slots.map(slot=>{
        const a = slot.actual;
        const facts = a ? [a.weight?'Weight PR':'',a.volume?'Set volume PR':''].filter(Boolean) : [];
        return `<tr><th scope="row">${slot.number}</th><td>${plan(slot.planned)}${slot.adjusted?'<small>Adjusted</small>':''}</td>
          <td>${a?`<strong class="logged-actual">${load(a.kg,a.reps)}</strong><small>${weight(a.total)} volume</small>`:'<strong class="closeout-skipped">Skipped</strong>'}</td></tr>
          ${facts.length?`<tr class="closeout-flags${quiet?' quiet-fact':''}"><td colspan="3">Set ${slot.number} · ${facts.join(' · ')}</td></tr>`:''}`;
      }).join('')}</tbody></table></div>`;
  }).join('')}</div>`;
}

export function entry(session,vm,duration,{open=false,quiet=false}={}) {
  if (vm.status!=='ready') return `<div class="closeout-broken"><p>${meta(session.plan?.name,session.plan?.gym)} · ${date(session.start)}</p><p>Could not load this workout. Try again.</p><button class="link" data-retry-history>Retry read</button></div>`;
  return `<details class="closeout-entry"${open?' open':''} data-workout="${escape(vm.id)}"><summary><span>${meta(vm.name,vm.gym)}<small>${date(vm.start)}</small></span><b>${weight(vm.totals.kg)} volume · ${counts(vm.totals)}</b></summary>
  <div class="closeout-spread">${score(vm,duration)}${ledger(vm,{quiet})}</div></details>`;
}
