import {orderedExercises, plannedSet} from './workout.mjs';
import {weightMarkup} from './weight-view.mjs';

export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const label = p => `${p.exercise} · Set ${p.number}`;

export function strips(session) {
  const rest = session.phase === 'rest';
  return orderedExercises(session).map((row,index,order) => {
    const current = row.slots.some(slot=>slot.id===session.setId);
    const logged = row.slots.filter(slot=>session.marks[slot.id]==='logged').length;
    const skipped = row.slots.filter(slot=>session.marks[slot.id]==='skipped').length;
    const status = current ? rest?'Up next':'Current' : logged===row.slots.length?'Completed' :
      skipped===row.slots.length?'Skipped' : logged||skipped?'Incomplete':'Remaining';
    const id = escape(row.id), name = escape(row.exercise);
    const move = (direction,edge) => `<button class="move" data-move="${direction}" data-occurrence="${id}" aria-label="Move ${name} ${direction<0?'up':'down'}" aria-disabled="${edge}">${direction<0?'↑':'↓'}</button>`;
    return `<li data-strip="${id}" class="${current?'current':''}"><div class="station"><b class="rank">${String(index+1).padStart(2,'0')}</b><div><h2>${name}</h2><span class="meta">${status} · ${logged}/${row.slots.length} logged</span></div>${move(-1,index===0)}${move(1,index===order.length-1)}</div><div class="spots">${row.slots.map(slot => {
      const selected = slot.id===session.setId;
      const mark = session.marks[slot.id];
      const state = mark==='logged'?'Logged':mark==='skipped'?'Skipped':selected?rest?'Next':'Ready':'Remaining';
      const r = session.results?.[slot.id], p = plannedSet(session,slot.id);
      const accessibleName = `queue-set-${index}-${slot.number}`;
      return `<button class="spot ${state}" data-slot="${escape(slot.id)}" aria-labelledby="${accessibleName}" ${r?'disabled':''} ${selected?'aria-current="step"':''}><span id="${accessibleName}" hidden>${escape(label(p))}, ${state}, ${weightMarkup(r?.kg ?? p.targetKg)} × ${escape(r?.reps ?? p.targetReps)}</span><b>${slot.number}</b> ${state}</button>`;
    }).join('')}</div></li>`;
  }).join('');
}
