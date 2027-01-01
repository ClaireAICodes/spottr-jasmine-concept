import {displayLb} from './weight-entry.mjs';

export const demo = Object.freeze({templateId:'demo-upper', name:'Upper body', gym:'Foundry', exerciseId:'demo-chest-press', exercise:'Chest press', targetKg:80, targetReps:8});
export const comparison = Object.freeze([
  {id:'synthetic-weight', exerciseId:demo.exerciseId, status:'completed', weightUnits:8000, reps:7},
  {id:'synthetic-volume', exerciseId:demo.exerciseId, status:'completed', weightUnits:6400, reps:10}
]);

export function validate({kg, reps}) {
  const raw = kg.replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) return {invalid:'kg'};
  if (!/^[1-9]\d{0,2}$/.test(reps)) return {invalid:'reps'};
  return {weightUnits:Math.round(Number(raw)*100), reps:Number(reps)};
}

export function records(set, prior) {
  let best = null;
  for (const row of prior) {
    if (row.id === set.id || row.exerciseId !== set.exerciseId || row.status !== 'completed') continue;
    best = {kg:Math.max(best?.kg ?? 0, row.weightUnits), total:Math.max(best?.total ?? 0, row.weightUnits * row.reps)};
  }
  const total = set.weightUnits * set.reps;
  return {kg:set.weightUnits/100, total:total/100,
    best:best && {kg:best.kg/100,total:best.total/100},
    weight:best !== null && set.weightUnits > best.kg, volume:best !== null && total > best.total};
}

const template = [
  {...demo, key:'press', setup:'Seat 4. Keep wrists straight.', targets:[[80,8],[80,8],[75,10]]},
  {key:'row', exerciseId:'demo-seated-row', exercise:'Seated row', setup:'Chest against the pad. Pull to your ribs.', targets:[[55,10],[55,10],[50,12]]},
  {key:'pull', exerciseId:'demo-lat-pulldown', exercise:'Lat pulldown', setup:'Wide grip. Pull to your collarbone.', targets:[[60,8],[55,10]]},
  {key:'curl', exerciseId:'demo-cable-curl', exercise:'Cable curl', setup:'Low pulley. Keep elbows tucked.', targets:[[17.5,12],[15,12]]}
];

export function defaultTemplate() {
  return {id:demo.templateId, revision:0, rows:template.map(({key,exerciseId,exercise,setup,targets})=>({
    key, exerciseId, exercise, setup, slots:targets.map(([targetKg,targetReps],i)=>({key:`${key}-${i+1}`,targetKg,targetReps}))
  }))};
}

export function newSession(id, start, exercises=template, source, snapshotRows=source?.rows ?? exercises) {
  const lineup = snapshotRows.map(({key,exerciseId,exercise,setup,category,media,targets,slots},i) => {
    const occurrence = `${id}:exercise:${i+1}`;
    return {id:occurrence,exerciseId,exercise,setup,...(category !== undefined && {category}),...(source && {sourceKey:key}),
      ...(media?.length && {media:media.map(ref=>({...ref}))}),
      slots:(slots ?? targets.map(([targetKg,targetReps])=>({targetKg,targetReps}))).map(({key,targetKg,targetReps},j) =>
        ({id:`${occurrence}:set:${j+1}`,number:j+1,targetKg,targetReps,...(source && {sourceKey:key})}))};
  });
  return {id, plan:{...demo}, start, phase:'ready', revision:0, lineup,...(source && {source}),
    order:lineup.map(row=>row.id), setId:lineup[0].slots[0].id, marks:{}};
}

export function orderedExercises(session) {
  return session.order?.map(id=>session.lineup.find(row=>row.id===id)) ?? [];
}

export function plannedSet(session, id=session.setId) {
  if (!session.lineup) return {...session.plan,id,number:1,count:1};
  for (const {slots,...row} of session.lineup) {
    const slot = slots.find(slot=>slot.id===id);
    if (slot) return {...row,...slot,...session.overrides?.[id],occurrenceId:row.id,count:slots.length};
  }
}

export const savedSetId = session => session.lineup ? session.lastSetId : session.saved === undefined ? undefined : session.setId;
export const queueActions = Object.freeze(['move','select','skip-set','skip-exercise']);
const available = (session,id) => !session.marks[id];

function advanceCursor(next,last) {
  const ids = orderedExercises(next).flatMap(row=>row.slots.map(slot=>slot.id));
  const pivot = ids.indexOf(last)+1;
  next.setId = [...ids.slice(pivot),...ids.slice(0,pivot)].find(id=>available(next,id)) ?? null;
}

function changeQueue(session,action,{id,direction}={}) {
  const next = {...session,revision:session.revision+1};
  if (!session.lineup || !['ready','rest','finish'].includes(session.phase)) throw new Error('Queue unavailable');
  if (action === 'move') {
    const from = session.order.indexOf(id), to = from+direction;
    if (from<0 || ![-1,1].includes(direction) || !session.order[to]) throw new Error('Invalid move');
    next.order = [...session.order];
    [next.order[from],next.order[to]] = [next.order[to],next.order[from]];
    delete next.orderDecision;
    return next;
  }
  next.marks = {...session.marks};
  if (action === 'select') {
    if (!id || !plannedSet(session,id) || next.marks[id]==='logged') throw new Error('Invalid selection');
    next.setId = id;
    delete next.marks[id];
  } else {
    if (session.phase!=='ready' || !session.setId) throw new Error('No set to skip');
    const row = session.lineup.find(row=>row.slots.some(slot=>slot.id===session.setId));
    for (const slot of row.slots) {
      if (available(session,slot.id) && (action==='skip-exercise' || slot.id===session.setId)) next.marks[slot.id] = 'skipped';
    }
    advanceCursor(next,session.setId);
  }
  if (session.phase!=='rest') next.phase = next.setId?'ready':'finish';
  return next;
}

const edges = {
  start:['ready','active'], end:['active','confirm'], cancel:['confirm','active'],
  stop:['rest','finish'], commit:['confirm','rest'], finish:['finish','completed']
};
export function transition(session, action, now, detail) {
  if (queueActions.includes(action)) return changeQueue(session,action,detail);
  const edge = Object.hasOwn(edges, action) && edges[action];
  if (!edge || session.phase !== edge[0]) throw new Error('Invalid workout transition');
  const next = {...session, phase:edge[1], revision:session.revision+1};
  if (action === 'start') {
    next.started = now;
    if (next.overrides?.[next.setId] && !next.readyDecisions?.[next.setId]) next.readyDecisions = {...next.readyDecisions,[next.setId]:'ignored'};
  }
  if (action === 'end') {
    next.ended = now;
    const {targetKg,targetReps} = plannedSet(session);
    next.draft ??= detail?.unit==='lb'
      ? {kg:displayLb(targetKg), reps:String(targetReps), unit:'lb'}
      : {kg:String(targetKg), reps:String(targetReps)};
  }
  if (action === 'commit') {
    next.saved = now;
    delete next.restDecision;
    delete next.draft;
    if (session.lineup) {
      next.lastSetId = session.setId;
      next.marks = {...session.marks,[session.setId]:'logged'};
      advanceCursor(next,session.setId);
    }
  }
  if (action === 'stop') {
    next.stopped = now;
    if (next.source && !next.restDecision) next.restDecision = 'ignored';
    if (session.lineup && session.setId) next.phase = 'ready';
  }
  if (action === 'finish') next.end = now;
  return next;
}