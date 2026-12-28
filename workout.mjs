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

export function newSession(id, start) {
  return {id, setId:`${id}:1`, plan:{...demo}, start, phase:'ready', revision:0};
}

const edges = {
  start:['ready','active'], end:['active','confirm'], cancel:['confirm','active'],
  stop:['rest','finish'], commit:['confirm','rest'], finish:['finish','completed']
};
export function transition(session, action, now) {
  const edge = Object.hasOwn(edges, action) && edges[action];
  if (!edge || session.phase !== edge[0]) throw new Error('Invalid workout transition');
  const next = {...session, phase:edge[1], revision:session.revision+1};
  if (action === 'start') next.started = now;
  if (action === 'end') {
    next.ended = now;
    next.draft ??= {kg:String(session.plan.targetKg), reps:String(session.plan.targetReps)};
  }
  if (action === 'commit') { next.saved = now; delete next.draft; }
  if (action === 'stop') next.stopped = now;
  if (action === 'finish') next.end = now;
  return next;
}
