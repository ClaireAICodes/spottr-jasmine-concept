import {BACKUP_STORES,BACKUP_LIMITS,check,abortCheck,BackupError} from './backup-contract.mjs';
import {comparison,defaultTemplate,demo,validate} from './workout.mjs';
import {inspectBackupImage,PHOTO_LIMITS} from './photo-preparation.mjs';
import {VIDEO_LIMITS,decodeBackupClip} from './video-preparation.mjs';
import {inspectWebm} from './vp8-webm.mjs';
import {isWorkoutPreference,validWorkoutPreference} from './workout-preferences.mjs';

const record = x => x!==null && typeof x==='object' && !Array.isArray(x);
const int = (x,min=0,max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x>=min && x<=max;
const text = x => typeof x==='string' && x.length<=65536;
const id = x => text(x) && x.length>0 && x.length<=1024 && x===x.trim();
const date = x => int(x,0,8640000000000000);
const bool = x => typeof x==='boolean';
const exact = (a,b) => Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>Object.hasOwn(b,k) && a[k]===b[k]);
const demoRows = new Map(defaultTemplate().rows.map(r=>[r.exerciseId,r]));
const demoSets = new Map(comparison.map(set=>[set.id,set]));
export function isDemoComparisonSet(key,value) {
  return demoSets.has(key) && record(value) && exact(value,demoSets.get(key));
}
function shape(x, required, optional='') {
  check(record(x),'Expected a record');
  const keys=required ? required.split(' ') : [];
  const known=new Set([...keys,...(optional ? optional.split(' ') : [])]);
  check(keys.every(k=>Object.hasOwn(x,k)) && Object.keys(x).every(k=>known.has(k)),'Unknown or missing record fields');
}
function fields(x) {
  shape(x,'name category setup');
  check(id(x.name) && text(x.category) && text(x.setup),'Invalid exercise text');
}
function target(x) {
  check(typeof x.targetKg==='number' && typeof x.targetReps==='number' &&
    !validate({kg:String(x.targetKg),reps:String(x.targetReps)}).invalid,'Invalid set target');
}
function claim(keys,key) { check(id(key) && !keys.has(key),'Invalid or duplicate identity'); keys.add(key); }
const decisions = ['saved','declined','ignored'];

async function image(blob,edge,width,height) {
  const bounded=inspectBackupImage(new Uint8Array(await blob.arrayBuffer()),blob.type);
  check(Math.max(bounded.width,bounded.height)<=edge && (width===undefined ||
    bounded.width===width && bounded.height===height),'Image dimensions do not match');
  const bitmap=await createImageBitmap(blob);
  try { check(bitmap.width===bounded.width && bitmap.height===bounded.height,'Invalid decoded image dimensions'); }
  finally { bitmap.close(); }
}

async function mediaAsset(key,x,take,signal) {
  shape(x,'key descriptor');
  const d=x.descriptor;
  shape(d,'key kind width height type bytes','durationMs posterType posterBytes');
  check(key===x.key && key===d.key && /^[A-Za-z0-9_-]{1,128}$/.test(key),'Invalid media identity');
  const photo=d.kind==='photo', video=d.kind==='video';
  const edge=photo?PHOTO_LIMITS.outputEdge:VIDEO_LIMITS.outputEdge;
  check(int(d.width,1,edge) && int(d.height,1,edge),'Invalid media dimensions');
  check(photo ? d.type==='image/jpeg' && d.durationMs===undefined && d.posterType===undefined && d.posterBytes===undefined :
    video && d.type==='video/webm' && int(d.durationMs,1,VIDEO_LIMITS.durationMs) && d.posterType==='image/png' &&
    int(d.posterBytes,1,VIDEO_LIMITS.posterBytes),'Unsupported media format');
  check(int(d.bytes,1,photo?PHOTO_LIMITS.outputBytes:VIDEO_LIMITS.outputBytes),'Invalid media byte count');
  x.blob=take(d.bytes,d.type);
  try {
    if (photo) await image(x.blob,edge,d.width,d.height);
    else {
      const info=inspectWebm(new Uint8Array(await x.blob.arrayBuffer()),VIDEO_LIMITS,()=>abortCheck(signal));
      check(info.width===d.width && info.height===d.height && Math.abs(info.duration-d.durationMs)<=5,'Video metadata mismatch');
      x.poster=take(d.posterBytes,d.posterType);
      await decodeBackupClip(info,signal);
      await image(x.poster,VIDEO_LIMITS.posterEdge);
    }
  } catch (cause) {
    abortCheck(signal);
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('invalid','Media is corrupt or its codec is unavailable',cause);
  }
}

export async function validateDataset(manifest,take,signal) {
  shape(manifest,'createdAt stores');
  check(date(manifest.createdAt),'Invalid backup timestamp');
  shape(manifest.stores,BACKUP_STORES.join(' '));
  let count=0;
  const tables=Object.fromEntries(BACKUP_STORES.map(name=>{
    const rows=manifest.stores[name];
    check(Array.isArray(rows),'Invalid store inventory');
    count+=rows.length;
    check(count<=BACKUP_LIMITS.records,'Too many backup records','limit');
    const map=new Map();
    for (const pair of rows) {
      check(Array.isArray(pair) && pair.length===2,'Invalid store entry');
      const [key,value]=pair;
      check((id(key) || name==='exerciseIntents' && key===0) && !map.has(key),'Invalid or duplicate store key');
      map.set(key,value);
    }
    return [name,map];
  }));
  const {meta,sessions,sets,gyms,gymSelection,exercises,exerciseIntents,mediaAssets}=tables;
  const gymLink=key=>check(key===null || gyms.has(key),'Unknown gym reference');
  function exerciseLink(key,allowDemo=false) {check(exercises.has(key) || allowDemo && demoRows.has(key),'Unknown exercise reference');}
  function mediaLinks(refs) {
    if (refs===undefined) return;
    check(Array.isArray(refs) && refs.length<=5,'Invalid media references');
    const keys=new Set();
    for (const ref of refs) {
      check(record(ref),'Invalid media reference');
      claim(keys,ref.key);
      const asset=mediaAssets.get(ref.key);
      check(asset && exact(ref,asset.descriptor),'Missing or mismatched media reference');
    }
  }
  for (const [key,gym] of gyms) {
    shape(gym,'id revision name address point');
    check(key===gym.id && int(gym.revision,1) && id(gym.name) && text(gym.address),'Invalid gym');
    if (gym.point!==null) {
      shape(gym.point,'latitude longitude accuracy');
      const {latitude,longitude,accuracy}=gym.point;
      check([latitude,longitude,accuracy].every(Number.isFinite) && Math.abs(latitude)<=90 && Math.abs(longitude)<=180 && accuracy>=0,'Invalid gym position');
    }
  }
  for (const [key,selection] of gymSelection) {
    shape(selection,'id revision');
    check(key==='active' && int(selection.revision,1),'Invalid gym selection');
    gymLink(selection.id);
  }
  const digests=new WeakMap();
  let bib=0;
  const bibs=new Set();
  for (const [key,x] of exercises) {
    shape(x,'id revision bib name category setup origin','media');
    fields({name:x.name,category:x.category,setup:x.setup});
    check(x.id===key && int(x.revision,1) && int(x.bib,1) && !bibs.has(x.bib) && x.origin==='personal','Invalid exercise');
    bibs.add(x.bib); bib=Math.max(bib,x.bib);
    check(exerciseIntents.has(key),'Missing exercise insertion receipt');
  }
  let photos=0,videos=0,mediaBytes=0;
  for (const [key,x] of mediaAssets) {
    abortCheck(signal);
    await mediaAsset(key,x,take,signal);
    if (x.descriptor.kind==='photo') photos++; else videos++;
    mediaBytes+=x.blob.size+(x.poster?.size ?? 0);
  }
  for (const x of exercises.values()) mediaLinks(x.media);
  if (bib || exerciseIntents.has(0)) check(int(exerciseIntents.get(0),bib),'Invalid exercise allocation counter');
  for (const [key,x] of exerciseIntents) {
    if (key===0) continue;
    shape(x,'fields','source media');
    exerciseLink(key);
    fields(x.fields);
    if (x.source!=null) {
      shape(x.source,'id revision'); exerciseLink(x.source.id);
      check(x.source.id!==key && int(x.source.revision,1,exercises.get(x.source.id).revision),'Invalid exercise-copy source');
    }
    if (x.media!==undefined) {
      check(text(x.media),'Invalid exercise media receipt');
      const entries=parseReceipt(x.media);
      check(Array.isArray(entries) && entries.length<=5,'Invalid exercise media receipt');
      const ids=new Set();
      for (const entry of entries) {
        if (Object.hasOwn(entry,'key')) {
          shape(entry,'key'); claim(ids,entry.key); check(mediaAssets.has(entry.key),'Missing retained receipt asset');
        } else {
          shape(entry,'descriptor blob','poster'); claim(ids,entry.descriptor?.key);
          mediaLinks([entry.descriptor]);
          const asset=mediaAssets.get(entry.descriptor.key);
          await verifyDigest(entry.blob,asset.blob);
          if (asset.poster) await verifyDigest(entry.poster,asset.poster);
          else check(entry.poster===undefined,'Unexpected poster receipt');
        }
      }
    }
    if (!Object.hasOwn(x,'source')) x.source=undefined;
  }
  function template(t,personal) {
    shape(t,personal?'id revision origin state name gymId rows':'id revision rows');
    check(id(t.id) && int(t.revision,personal?1:0) && Array.isArray(t.rows),'Invalid template');
    if (personal) {
      check(t.id!==demo.templateId && t.origin==='personal' && id(t.name) && t.state===(t.rows.length?'ready':'draft'),'Invalid personal template');
      gymLink(t.gymId);
    } else check(t.id===demo.templateId && t.rows.length>0,'Invalid demo template');
    const keys=new Set();
    for (const r of t.rows) {
      shape(r,personal?'key exerciseId slots':'key exerciseId exercise setup slots');
      claim(keys,r.key); exerciseLink(r.exerciseId,!personal);
      if (!personal) check(text(r.exercise) && text(r.setup),'Invalid demo exercise text');
      slots(r.slots,keys);
    }
  }
  function slots(values,keys) {
    check(Array.isArray(values) && values.length>0,'Missing planned sets');
    for (const s of values) {
      shape(s,'key targetKg targetReps'); claim(keys,s.key); target(s);
    }
  }
  function parseReceipt(value) {
    try {const decoded=JSON.parse(value); check(JSON.stringify(decoded)===value,'Noncanonical receipt'); return decoded;}
    catch (cause) {throw new BackupError('invalid','Invalid operation receipt',cause);}
  }
  async function verifyDigest(expected,blob) {
    abortCheck(signal);
    check(typeof expected==='string' && /^[0-9a-f]{64}$/.test(expected),'Invalid media receipt digest');
    if (!digests.has(blob)) {
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
      digests.set(blob,Array.from(digest,b=>b.toString(16).padStart(2,'0')).join(''));
    }
    check(digests.get(blob)===expected,'Media does not match insertion receipt');
  }
  const templateKey=`template:${demo.templateId}`, personalPrefix='workout:personal:', intentPrefix='workout:intent:';
  let templates=0;
  for (const [key,x] of meta) {
    if (key==='prCelebrations') check(bool(x),'Invalid PR preference');
    else if (isWorkoutPreference(key)) check(validWorkoutPreference(key,x),'Invalid workout preference');
    else if (key==='active') check(id(x) && sessions.has(x),'Missing active session');
    else if (key===`${templateKey}:initialized`) check(x===true && meta.has(templateKey),'Invalid demo initialization');
    else if (key===templateKey) template(x,false);
    else if (key.startsWith(personalPrefix)) {
      template(x,true); check(key===personalPrefix+x.id,'Template key mismatch'); templates++;
    } else if (key.startsWith(intentPrefix)) {
      check(id(key.slice(intentPrefix.length)) && text(x),'Invalid workout receipt');
      const receipt=parseReceipt(x);
      check(Array.isArray(receipt) && receipt.length===2 && id(receipt[0]) && meta.has(personalPrefix+receipt[0]),'Orphaned workout receipt');
      const [owner,intent]=receipt;
      if (intent?.kind==='save') {
        shape(intent,'kind expectedRevision fields rows');
        check(intent.expectedRevision===null || int(intent.expectedRevision,1),'Invalid workout receipt revision');
        template({id:owner,revision:1,origin:'personal',state:intent.rows?.length?'ready':'draft',...intent.fields,rows:intent.rows},true);
      } else {
        shape(intent,'kind sourceId sourceRevision fields');
        check(intent.kind==='copy' && intent.sourceId!==owner && meta.has(personalPrefix+intent.sourceId) && int(intent.sourceRevision,1),'Invalid workout copy receipt');
      }
      shape(intent.fields,'name gymId');
      check(id(intent.fields.name),'Invalid workout receipt title'); gymLink(intent.fields.gymId);
    } else check(false,'Unsupported persisted meta record','incompatible');
  }

  const logged=new Map();
  let history=0;
  for (const [key,s] of sessions) {
    shape(s,'id plan start phase revision lineup order setId marks','source started ended saved stopped end draft lastSetId overrides readyDecisions restDecision orderDecision sourceBlocked');
    check(key===s.id && date(s.start) && int(s.revision) && ['ready','active','confirm','rest','finish','completed'].includes(s.phase),'Invalid workout session');
    const complete=s.phase==='completed';
    check(complete ? date(s.end) && meta.get('active')!==key : s.end===undefined && meta.get('active')===key,'Invalid active or completed workout reference');
    if (complete) history++;
    const personal=s.source?.origin==='personal';
    if (personal) {
      shape(s.plan,'name gym gymId','gymAddress');
      check(id(s.plan.name) && id(s.plan.gym) && (s.plan.gymAddress===undefined || text(s.plan.gymAddress)),'Invalid frozen gym context');
      gymLink(s.plan.gymId);
    } else check(record(s.plan) && exact(s.plan,demo),'Unsupported workout plan');
    if (s.source!==undefined) template(s.source,personal);
    check(Array.isArray(s.lineup) && s.lineup.length && Array.isArray(s.order) && s.order.length===s.lineup.length,'Invalid frozen lineup');
    const rowIds=new Set(), setIds=new Set(), sourceKeys=new Set();
    const sourceRows=new Map(s.source?.rows.map(r=>[r.key,r]));
    const frozen=new Map();
    for (const [i,r] of s.lineup.entries()) {
      shape(r,'id exerciseId exercise setup slots','sourceKey category media');
      claim(rowIds,r.id);
      check(r.id===`${key}:exercise:${i+1}` && id(r.exercise) && text(r.setup) && (r.category===undefined || text(r.category)),'Invalid frozen occurrence');
      exerciseLink(r.exerciseId,!personal); mediaLinks(r.media);
      const from=sourceRows.get(r.sourceKey);
      if (s.source) {
        claim(sourceKeys,r.sourceKey);
        check(from?.exerciseId===r.exerciseId && from.slots.length===r.slots?.length,'Frozen source occurrence mismatch');
      } else check(r.sourceKey===undefined,'Unexpected source occurrence');
      check(Array.isArray(r.slots) && r.slots.length>0,'Missing frozen sets');
      const sourceSlots=new Set(from?.slots.map(slot=>slot.key));
      for (const [j,slot] of r.slots.entries()) {
        shape(slot,'id number targetKg targetReps','sourceKey');
        claim(setIds,slot.id); target(slot);
        check(slot.number===j+1 && slot.id===`${r.id}:set:${j+1}` &&
          (from ? sourceSlots.delete(slot.sourceKey) : slot.sourceKey===undefined),'Invalid frozen set identity');
        frozen.set(slot.id,r);
      }
    }
    check((!s.source || sourceKeys.size===sourceRows.size) && new Set(s.order).size===rowIds.size && s.order.every(x=>rowIds.has(x)),'Invalid lineup order');
    check(record(s.marks),'Invalid set marks');
    for (const [slot,mark] of Object.entries(s.marks)) {
      check(setIds.has(slot) && ['logged','skipped'].includes(mark),'Invalid set mark');
      if (mark==='logged') logged.set(slot,[key,frozen.get(slot)]);
    }
    const requiresCursor=['ready','active','confirm'].includes(s.phase);
    check(s.setId===null ? !requiresCursor && setIds.size===Object.keys(s.marks).length :
      ['ready','active','confirm','rest'].includes(s.phase) && setIds.has(s.setId) && !Object.hasOwn(s.marks,s.setId),'Invalid workout cursor');
    for (const when of ['started','ended','saved','stopped']) check(s[when]===undefined || date(s[when]),'Invalid workout timer');
    check(!['active','confirm'].includes(s.phase) || date(s.started),'Missing set timer');
    const hasLogged=Object.values(s.marks).includes('logged');
    check(hasLogged ? s.marks[s.lastSetId]==='logged' && date(s.saved) : s.lastSetId===undefined && s.saved===undefined,'Invalid last logged set');
    check(s.phase!=='rest' || hasLogged,'Missing rest timer');
    if (s.draft!==undefined) {
      shape(s.draft,'kg reps','unit');
      check(text(s.draft.kg) && text(s.draft.reps) && (s.draft.unit===undefined || s.draft.unit==='lb'),'Invalid confirmation draft');
    }
    check(s.phase!=='confirm' || date(s.ended) && s.draft!==undefined,'Missing confirmation state');
    for (const kind of ['overrides','readyDecisions']) if (s[kind]!==undefined) {
      check(record(s[kind]),'Invalid set decisions');
      for (const [slot,value] of Object.entries(s[kind])) {
        check(setIds.has(slot),'Unknown decision set');
        if (kind==='overrides') {shape(value,'targetKg targetReps'); target(value);}
        else check(decisions.includes(value) && Object.hasOwn(s.overrides ?? {},slot),'Invalid ready decision');
      }
    }
    for (const kind of ['restDecision','orderDecision']) check(s[kind]===undefined || decisions.includes(s[kind]),'Invalid workout decision');
    check(s.sourceBlocked===undefined || ['missing','changed'].includes(s.sourceBlocked),'Invalid template conflict');
  }
  let setLogs=0;
  for (const [key,s] of sets) {
    if (demoSets.has(key)) { check(isDemoComparisonSet(key,s),'Invalid seeded comparison row'); continue; }
    shape(s,'id sessionId exerciseId occurrenceId status weightUnits reps result');
    const link=logged.get(key);
    check(link && key===s.id && link[0]===s.sessionId && link[1].exerciseId===s.exerciseId && link[1].id===s.occurrenceId &&
      s.status==='completed' && int(s.weightUnits,1,99999) && int(s.reps,1,999),'Invalid committed set reference');
    const r=s.result;
    shape(r,'kg total best weight volume reps');
    check(r.kg===s.weightUnits/100 && r.total===s.weightUnits*s.reps/100 && r.reps===s.reps && bool(r.weight) && bool(r.volume),'Invalid set result');
    if (r.best!==null) {
      shape(r.best,'kg total'); check(r.best.kg>0 && r.best.total>0 && typeof r.best.kg==='number' && typeof r.best.total==='number','Invalid prior record');
    }
    check(r.weight===(r.best!==null && r.kg>r.best.kg) && r.volume===(r.best!==null && r.total>r.best.total),'Invalid PR flags');
    logged.delete(key); setLogs++;
  }
  check(logged.size===0,'Missing committed sets');
  const active=meta.get('active');
  return {gyms:gyms.size,exercises:exercises.size,templates,history,setLogs,photos,videos,mediaBytes,
    prCelebrations:meta.get('prCelebrations') ?? true,
    resume:active===undefined?null:{id:active,name:sessions.get(active).plan.name,phase:sessions.get(active).phase}};
}
