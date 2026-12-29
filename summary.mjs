import {orderedExercises, plannedSet} from './workout.mjs';

const invalid = () => ({status:'invalid'});
const isId = value => typeof value === 'string' && value.length > 0;
const positive = value => Number.isFinite(value) && value > 0;
const reps = value => Number.isSafeInteger(value) && value > 0;

// Consume the saved snapshot and attached results; never query PR baselines.
// Non-ready outcomes deliberately have no ledger or zero-valued receipt.
export function summarize(session) {
  if (!isId(session?.id)) return invalid();
  const completed = session.phase === 'completed';
  const legacy = session.lineup === undefined;
  let order;
  if (legacy) {
    if (!session.plan || !isId(session.setId)) return invalid();
    order = [{id:session.setId, exercise:session.plan.exercise, slots:[{id:session.setId,number:1}]}];
  } else {
    if (!Array.isArray(session.lineup) || !Array.isArray(session.order) || !session.lineup.length ||
        session.order.length !== session.lineup.length || new Set(session.order).size !== session.order.length ||
        session.lineup.some(row => !isId(row?.id) || !Array.isArray(row.slots) || !row.slots.length ||
          row.slots.some(slot => !isId(slot?.id) || !reps(slot.number)) ||
          new Set(row.slots.map(slot=>slot.number)).size !== row.slots.length)) return invalid();
    order = orderedExercises(session);
  }

  const totals = {kg:0,logged:0,skipped:0,completed:0,partial:0,skippedExercises:0,weightPRs:0,volumePRs:0};
  const exercises = [], seen = new Set();
  let hundredths = 0, pending = false;
  for (const row of order) {
    if (!row) return invalid();
    const slots = [];
    let logged = 0, skipped = 0;
    for (const {id,number} of [...row.slots].sort((a,b)=>a.number-b.number)) {
      if (seen.has(id)) return invalid();
      seen.add(id);
      const attached = Object.hasOwn(session.results ?? {},id);
      const result = attached ? session.results[id] : legacy ? session.result : undefined;
      const mark = legacy ? (result || session.saved !== undefined ? 'logged' : undefined) :
        Object.hasOwn(session.marks ?? {},id) ? session.marks[id] : undefined;
      if (mark === undefined) { pending = true; continue; }
      let actual = null;
      if (mark === 'logged') {
        if (!positive(result?.kg) || !reps(result.reps) || !positive(result.total)) return invalid();
        const {kg,reps:actualReps,total,weight,volume} = result;
        actual = {kg,reps:actualReps,total,weight:weight === true,volume:volume === true};
        hundredths += Math.round(total * 100);
        if (!Number.isSafeInteger(hundredths)) return invalid();
        logged++;
        if (actual.weight) totals.weightPRs++;
        if (actual.volume) totals.volumePRs++;
      } else if (mark === 'skipped') skipped++;
      else return invalid();
      const {targetKg,targetReps} = plannedSet(session,id);
      slots.push({id,number,status:mark,planned:{kg:positive(targetKg)?targetKg:null,reps:reps(targetReps)?targetReps:null},
        adjusted:!legacy && Object.hasOwn(session.overrides ?? {},id),actual});
    }
    if (slots.length !== row.slots.length) continue;
    const status = !skipped ? 'completed' : !logged ? 'skipped' : 'partial';
    totals[status === 'skipped' ? 'skippedExercises' : status]++;
    totals.logged += logged;
    totals.skipped += skipped;
    exercises.push({id:row.id,name:row.exercise,status,logged,skipped,slots});
  }
  if (!legacy && Object.keys(session.marks ?? {}).some(id=>!seen.has(id))) return invalid();
  if (pending) return completed ? invalid() : {status:'pending'};
  const {id,start,end,plan} = session;
  if (completed && (!Number.isFinite(start) || !Number.isFinite(end) || end < start)) return invalid();
  totals.kg = hundredths / 100;
  return {status:'ready',id,name:plan?.name,gym:plan?.gym,start,durationMs:completed ? end-start : null,totals,exercises};
}
