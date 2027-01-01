import {escape} from './queue.mjs';
import {weightMarkup} from './weight-view.mjs';

export const target = p => `${p.targetKg} kg × ${p.targetReps} reps`;
const pair = p => `${weightMarkup(p.targetKg)} × ${p.targetReps}`;
const button = (id,text,css='') => `<button id="${id}" class="${css}">${text}</button>`;
const label = (plan={name:'Upper body',gym:'Foundry'}) => `<b class="lab">${escape(plan.name)} · ${escape(plan.gym)} · Next time</b>`;
const actions = `<div class="actions">${button('keep-template','Keep template','link')}${button('save-template','Update template target')}</div>`;
export const receipt = (text,animate=false) => `<span class="stamp${animate?' fresh':''}" id="copy-receipt" tabindex="-1">${text}</span>`;

export function scopeNote(kind,problem) {
  const subject = kind==='order'?'Today’s order is safe.':kind==='rest'?'Logged set saved.':'Today’s target is safe.';
  const title = problem==='missing'?'No matching template slot.':problem==='changed'?'Template changed elsewhere.':'Template not saved.';
  return `<b>${title}</b><span>${subject} ${problem?'Review the original template before making changes.':'Try again or leave the template unchanged.'}</span>`;
}
export function copyConflict(kind,problem,plan) {
  return `<div class="stub">${label(plan)}<div class="problem" id="copy-receipt" tabindex="-1">${scopeNote(kind,problem)}</div></div>`;
}
export function targetSlip(offer,name,animate=false,plan) {
  if (!offer) return '';
  if (offer.decision) return `<div class="stub">${receipt(`${offer.decision==='saved'?'Target saved':'Not updated'} · ${pair(offer.before)}`,animate)}<p>${offer.kind==='rest'?'Logged set saved.':'Today’s target applied.'}</p></div>`;
  if (offer.match) return `<p class="copy-match">Already matches the template.</p>`;
  return `<div class="stub">${label(plan)}<h2>${escape(name)}</h2><p>Template → ${offer.kind==='rest'?'logged set':'today’s target'}</p><div class="pair"><b>${pair(offer.before)}</b> → <strong>${pair(offer.after)}</strong></div><div id="copy-error" role="alert"></div>${actions}</div>`;
}
export function orderReview(session,offer) {
  const name = key => {
    const row = session.lineup.find(r=>r.sourceKey===key);
    const repeats = session.lineup.filter(r=>r.exercise===row.exercise);
    return escape(`${row.exercise}${repeats.length>1?` (${repeats.indexOf(row)+1})`:''}`);
  };
  return `<h1>Save this order?</h1><p>Only exercise order changes. Targets and skipped sets stay as they are.</p><table class="review"><thead><tr><th scope="col">#</th><th scope="col">Template</th><th scope="col">Proposed</th></tr></thead><tbody>${offer.after.map((key,i)=>`<tr${offer.before[i]!==key?' class="moved"':''}><th scope="row">${i+1}</th><td>${name(offer.before[i])}</td><td><span>${name(key)}</span></td></tr>`).join('')}</tbody></table><div class="stub">${label(session.source?.origin==='personal'?session.plan:undefined)}<div id="copy-error" role="alert"></div><div class="actions">${button('keep-template','Keep today only','link')}${button('save-template','Save template order')}</div></div>`;
}
