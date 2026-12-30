import {plannedSet, savedSetId, validate} from './workout.mjs';

const copyTarget = ({targetKg,targetReps}) => ({targetKg,targetReps});
const sameTarget = (a,b) => a.targetKg===b.targetKg && a.targetReps===b.targetReps;
const validTarget = t => typeof t?.targetKg==='number' && typeof t.targetReps==='number' &&
  !validate({kg:String(t.targetKg),reps:String(t.targetReps)}).invalid;
const orderPhases = ['ready','rest','finish'];
const uniqueKeys = keys => keys.every(key=>typeof key==='string' && key.length) && new Set(keys).size===keys.length;
const sameKeys = (a,b) => a.length===b.length && uniqueKeys(a) && uniqueKeys(b) && a.every(key=>b.includes(key));
const equalOrder = (a,b) => a.length===b.length && a.every((key,i)=>key===b[i]);

export function usableTemplate(template) {
  return !!template && template.state!=='draft' && typeof template.id==='string' && Number.isSafeInteger(template.revision) && template.revision>=0 &&
    Array.isArray(template.rows) && template.rows.length>0 && uniqueKeys(template.rows.map(row=>row?.key)) &&
    template.rows.every(row=>Array.isArray(row.slots) && row.slots.length>0 && uniqueKeys(row.slots.map(slot=>slot?.key)) && row.slots.every(validTarget));
}

export function templateIdentity(value) {
  if (typeof value !== 'string' || !value || value.trim() !== value) throw new TypeError('Invalid template identity');
  return value;
}

export function personalFields({name,gymId}) {
  if (typeof name !== 'string' || !name.trim()) throw new TypeError('Workout name is required');
  if (gymId !== null) templateIdentity(gymId);
  return {name:name.trim(),gymId};
}

export function plannedRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError('Expected ordered workout rows');
  const keys = new Set();
  function claim(key) {
    templateIdentity(key);
    if (keys.has(key)) throw new TypeError('Duplicate workout row or slot key');
    keys.add(key);
    return key;
  }
  return Array.from(rows, ({key,exerciseId,slots}) => {
    if (!Array.isArray(slots) || !slots.length) throw new TypeError('An occurrence requires a planned set');
    return {key:claim(key),exerciseId:templateIdentity(exerciseId),slots:Array.from(slots, ({key,kg,reps}) => {
      if (typeof kg !== 'string' || typeof reps !== 'string') throw new TypeError('Expected raw target text');
      const target = validate({kg,reps});
      if (target.invalid) throw new TypeError(`Invalid target ${target.invalid}`);
      return {key:claim(key),targetKg:target.weightUnits/100,targetReps:target.reps};
    })};
  });
}

export function retainsTemplateIdentity(before, after) {
  const owners = new Map();
  for (const row of before) {
    owners.set(row.key,[null,row.exerciseId]);
    for (const slot of row.slots) owners.set(slot.key,[row.key,null]);
  }
  return after.every(row => {
    const owner = owners.get(row.key);
    return (!owner || (owner[0] === null && owner[1] === row.exerciseId)) && row.slots.every(slot => {
      const parent = owners.get(slot.key);
      return !parent || parent[0] === row.key;
    });
  });
}

export function duplicatePlannedRows(rows) {
  const allocated = new Set(rows.flatMap(row=>[row.key,...row.slots.map(slot=>slot.key)]));
  function newKey() {
    let key;
    do { key = crypto.randomUUID(); } while (allocated.has(key));
    allocated.add(key);
    return key;
  }
  return rows.map(({exerciseId,slots})=>({key:newKey(),exerciseId,
    slots:slots.map(slot=>({key:newKey(),...copyTarget(slot)}))}));
}

function mapping(session, source) {
  return usableTemplate(source) && session.lineup && sameKeys(session.lineup.map(row=>row.sourceKey),source.rows.map(row=>row.key)) &&
    sameKeys(session.order,session.lineup.map(row=>row.id)) &&
    uniqueKeys(session.lineup.flatMap(row=>row.slots.map(slot=>slot.id))) && session.lineup.every(row=>{
      const original = source.rows.find(r=>r.key===row.sourceKey);
      return row.exerciseId===original.exerciseId && sameKeys(row.slots.map(slot=>slot.sourceKey),original.slots.map(slot=>slot.key));
    });
}

export function adjustTarget(session, slotId, draft) {
  if (!session.lineup || session.phase!=='ready' || session.setId!==slotId || session.marks[slotId] || !plannedSet(session,slotId)) throw new Error('Target unavailable');
  const {invalid,weightUnits,reps} = validate(draft);
  if (invalid) throw new Error('Invalid target');
  const target = {targetKg:weightUnits/100,targetReps:reps};
  if (sameTarget(target,plannedSet(session,slotId))) return session;
  const readyDecisions = {...session.readyDecisions};
  delete readyDecisions[slotId];
  return {...session,revision:session.revision+1,overrides:{...session.overrides,[slotId]:target},readyDecisions};
}

// Personal authoring allocates keys across the entire plan, not per row.
function personalMapping(source) {
  return source.state==='ready' && source.id.trim()===source.id && source.id.length>0 &&
    source.revision>=1 && source.revision<Number.MAX_SAFE_INTEGER &&
    uniqueKeys(source.rows.flatMap(row=>[row.key,...row.slots.map(slot=>slot.key)])) &&
    source.rows.every(row=>typeof row.exerciseId==='string' && row.exerciseId.length>0 && row.exerciseId.trim()===row.exerciseId);
}

export function templateOffer(session, kind) {
  const {source} = session;
  const personal = source?.origin==='personal';
  if ((personal && kind==='order') || session.sourceBlocked || !mapping(session,source) ||
      (personal && !personalMapping(source))) return;
  if (kind==='order') {
    if (!orderPhases.includes(session.phase) || session.orderDecision) return;
    const before = source.rows.map(row=>row.key);
    const after = session.order.map(id=>session.lineup.find(row=>row.id===id).sourceKey);
    if (!equalOrder(before,after)) return {kind,before,after};
    return;
  }
  if ((kind!=='ready' && kind!=='rest') || session.phase!==kind) return;
  const slotId = kind==='ready'?session.setId:savedSetId(session);
  if (!slotId || (kind==='ready'?session.marks[slotId]:session.marks[slotId]!=='logged')) return;
  const decision = kind==='ready'?session.readyDecisions?.[slotId]:session.restDecision;
  const p = plannedSet(session,slotId);
  if (!p) return;
  const occurrenceKey = session.lineup.find(row=>row.id===p.occurrenceId).sourceKey;
  const slotKey = p.sourceKey;
  const before = copyTarget(source.rows.find(row=>row.key===occurrenceKey).slots.find(slot=>slot.key===slotKey));
  if (kind==='ready' && !session.overrides?.[slotId]) return;
  const r = session.result;
  if (kind==='rest' && !r) return;
  const after = kind==='ready'?copyTarget(p):{targetKg:r.kg,targetReps:r.reps};
  if (!validTarget(after)) return;
  if (decision==='ignored') return;
  const match = sameTarget(before,after);
  if (!decision && match && (kind==='ready' || !r.weight && !r.volume && sameTarget(p,after))) return;
  return {kind,slotId,occurrenceKey,slotKey,before,after,decision,match};
}

// Re-derive the exact presented proposal from durable workout state. A missing,
// newer or structurally different source never receives a best-effort patch.
export function decideTemplate(session, template, received, accept) {
  const offer = templateOffer(session,received?.kind);
  if (!offer || offer.decision || offer.match || typeof accept!=='boolean' ||
      JSON.stringify(received)!==JSON.stringify(offer)) return {stale:true};
  const {source} = session;
  const next = {...session,revision:session.revision+1};
  const mapped = template?.id===source.id && template.origin===source.origin && mapping(session,template) &&
    (source.origin!=='personal' || personalMapping(template));
  const unchanged = mapped && template.revision===source.revision &&
    equalOrder(source.rows.map(row=>row.key),template.rows.map(row=>row.key)) &&
    source.rows.every((row,i)=>row.slots.every((slot,j)=>{
      const live = template.rows[i].slots[j];
      return slot.key===live.key && sameTarget(slot,live);
    }));
  if (!unchanged) {
    const conflict = mapped?'changed':'missing';
    return {session:{...next,sourceBlocked:conflict},conflict};
  }
  const disposition = accept?'saved':'declined';
  if (offer.kind==='order') next.orderDecision = disposition;
  else if (offer.kind==='ready') next.readyDecisions = {...next.readyDecisions,[offer.slotId]:disposition};
  else next.restDecision = disposition;
  if (!accept) return {session:next};
  const rows = offer.kind==='order' ? offer.after.map(key=>template.rows.find(row=>row.key===key)) :
    template.rows.map(row=>row.key!==offer.occurrenceKey?row:{...row,slots:row.slots.map(slot=>slot.key!==offer.slotKey?slot:{...slot,...offer.after})});
  const updated = {...template,rows,revision:template.revision+1};
  return {session:{...next,source:updated},template:updated};
}
