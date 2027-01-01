import {comparison, defaultTemplate, demo, newSession, plannedSet, records, savedSetId, transition, validate} from './workout.mjs';
import {adjustTarget, decideTemplate, duplicatePlannedRows, personalFields, plannedRows, retainsTemplateIdentity, templateIdentity, usableTemplate} from './template.mjs';
import {normalizeExerciseDraft, searchExercises} from './exercise.mjs';
import {BACKUP_STORES} from './backup-contract.mjs';
import {recoverRestore} from './restore-storage.mjs';
import {workoutPreferenceDefaults, validWorkoutPreference} from './workout-preferences.mjs';
import {control, databaseName, databaseVersion, fencedStores, guardedWriteOn, idle, state,
  transactOn, verifyLayout, verifyStores} from './storage-guard.mjs';

const stores = ['meta','sessions','sets'];
const templateKey = `template:${demo.templateId}`;
const initialized = `${templateKey}:initialized`;
const preferenceKey = 'prCelebrations';
const personalPrefix = 'workout:personal:';
const personalKey = id => personalPrefix+templateIdentity(id);
const workoutIntentKey = id => `workout:intent:${templateIdentity(id)}`;
const authoringStores = ['meta','gyms','exercises'];
const request = req => new Promise((resolve,reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function readPrCelebrations(meta) {
  const value = await request(meta.get(preferenceKey));
  if (value !== undefined) {
    if (typeof value !== 'boolean') throw new Error('Invalid stored PR celebration preference');
    return value;
  }
  // A present key with an undefined value is invalid, not the absent default.
  if (await request(meta.count(preferenceKey))) throw new Error('Invalid stored PR celebration preference');
  return true;
}

async function readWorkoutPreferences(meta) {
  const preferences = {};
  for (const [field,fallback] of Object.entries(workoutPreferenceDefaults)) {
    const value = await request(meta.get(field));
    if (value === undefined && !(await request(meta.count(field)))) preferences[field] = fallback;
    else if (validWorkoutPreference(field,value)) preferences[field] = value;
    else throw new Error(`Invalid stored workout preference: ${field}`);
  }
  return preferences;
}

class MissingCommittedSet extends Error {}
export class DatabaseUpgradeBlocked extends Error {}
export class ShellAdmissionUnverified extends Error {}
export class WorkoutTemplateUnavailable extends Error {}
export class WorkoutExerciseUnavailable extends Error {
  constructor(exerciseId, rowKey) {
    super(`Workout exercise missing or invalid at template row ${rowKey}`);
    this.exerciseId = exerciseId;
    this.rowKey = rowKey;
  }
}

const gymStores = ['gyms','gymSelection'];
const activeGymKey = 'active';
const exerciseRows = ['exercises'];
const mediaStore = 'mediaAssets';
const exerciseInsert = [...exerciseRows,'exerciseIntents',mediaStore];
// String keys are insertion IDs; this separate numeric key holds the high-water mark.
const bibCounter = 0;
const demoRows = defaultTemplate().rows;

async function resolveTemplate(source, exercises) {
  if (!usableTemplate(source) || source.id !== demo.templateId) {
    throw new WorkoutTemplateUnavailable('Workout template missing or invalid');
  }
  const lookups = new Map();
  const rows = await Promise.all(source.rows.map(async row => {
    const id = row.exerciseId;
    if (typeof id !== 'string' || !id.trim() || id.trim() !== id) {
      throw new WorkoutExerciseUnavailable(id,row.key);
    }
    if (!lookups.has(id)) lookups.set(id,request(exercises.get(id)));
    const exercise = await lookups.get(id);
    if (exercise) return {...row,exercise:exercise.name,setup:exercise.setup,category:exercise.category,
      ...(exercise.media?.length && {media:exercise.media})};
    // Only shipped inline definitions qualify. Consent can change targets and
    // order, and a repeated occurrence can have a different key.
    if (demoRows.some(d => d.exerciseId===id && d.exercise===row.exercise && d.setup===row.setup)) return row;
    throw new WorkoutExerciseUnavailable(id,row.key);
  }));
  return {...source,rows};
}

function exerciseId(id) {
  if (typeof id !== 'string' || !id.trim() || id !== id.trim()) throw new TypeError('Invalid exercise ID');
  return id;
}

function exerciseRevision(revision) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new TypeError('Invalid exercise revision');
}

function mediaKey(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(key)) throw new TypeError('Invalid media key');
  return key;
}

function encodedBlob(blob,family) {
  if (!(blob instanceof Blob) || !blob.size || !new RegExp(`^${family}/[a-z0-9.+-]+$`).test(blob.type)) {
    throw new TypeError(`Expected a nonempty encoded ${family} blob`);
  }
}

// Omitted means preserve/inherit. An explicit empty list removes every link.
function prepareMedia(draft) {
  if (draft === undefined) return;
  if (!Array.isArray(draft) || draft.length > 5) throw new TypeError('Expected at most five media items');
  const seen = new Set();
  return Array.from(draft, item => {
    const key = mediaKey(item?.key);
    if (seen.has(key)) throw new TypeError('Duplicate media key');
    seen.add(key);
    const {blob,poster,kind,width,height,durationMs} = item;
    if (blob === undefined) {
      if (Object.keys(item).some(field=>field !== 'key')) throw new TypeError('Expected a key-only retained media reference');
      return {key};
    }
    if (kind !== 'photo' && kind !== 'video') throw new TypeError('Invalid media kind');
    encodedBlob(blob,kind === 'photo' ? 'image' : 'video');
    if (![width,height].every(value=>Number.isSafeInteger(value) && value > 0)) throw new TypeError('Invalid media dimensions');
    if (kind === 'video' ? !Number.isSafeInteger(durationMs) || durationMs <= 0 : durationMs !== undefined) {
      throw new TypeError('Invalid media duration');
    }
    if (poster !== undefined) encodedBlob(poster,'image');
    const descriptor = {key,kind,width,height,type:blob.type,bytes:blob.size,
      ...(kind === 'video' && {durationMs}),...(poster && {posterType:poster.type,posterBytes:poster.size})};
    // File is a Blob subtype; never persist its original name or timestamp.
    return {key,descriptor,blob:blob.slice(0,blob.size,blob.type),
      poster:poster?.slice(0,poster.size,poster.type)};
  });
}

// Compare the original insertion intent even if either exercise was edited.
// Hash staged bytes before opening the transaction (never await non-IDB work inside it).
async function mediaIntent(items) {
  if (!items) return;
  async function digest(blob) {
    if (!blob) return;
    const hash = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  const entries = [];
  for (const {key,descriptor,blob,poster} of items) {
    entries.push(blob ? {descriptor,blob:await digest(blob),poster:await digest(poster)} : {key});
  }
  return JSON.stringify(entries);
}

async function writeMedia(draft,owned,assets) {
  const items = draft ?? owned.map(({key})=>({key}));
  const descriptors = [];
  for (const {key,descriptor,blob,poster} of items) {
    if (descriptor) {
      // add, never put: a collision aborts the entire exercise write.
      await request(assets.add({key,descriptor,blob,...(poster && {poster})}));
      descriptors.push(descriptor);
    } else {
      const prior = owned.find(ref=>ref.key === key);
      if (!prior) throw new TypeError('Invalid media ownership');
      if (await request(assets.getKey(key)) === undefined) throw new Error('Missing media asset');
      descriptors.push(prior);
    }
  }
  return descriptors;
}

function sameMedia(a,b) {
  return a.length === b.length && a.every((ref,i)=>ref.key === b[i].key);
}

function sameExerciseText(a,b) {
  return a.name === b.name && a.category === b.category && a.setup === b.setup;
}

export function validateGymDraft({name,address = '',point = null} = {}) {
  if (typeof name !== 'string' || !name.trim()) throw new TypeError('Gym name is required');
  if (typeof address !== 'string') throw new TypeError('Invalid gym address');
  if (point !== null) {
    const {latitude,longitude,accuracy} = point;
    if (![latitude,longitude,accuracy].every(Number.isFinite) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) throw new TypeError('Invalid gym point');
    point = {latitude,longitude,accuracy};
  }
  return {name:name.trim(),address:address.trim(),point};
}

function gymId(id) {
  if (typeof id !== 'string' || !id.trim() || id !== id.trim()) throw new TypeError('Invalid gym ID');
  return id;
}

function sameDraft(a,b) {
  return a.name === b.name && a.address === b.address && (a.point === b.point ||
    !!a.point && !!b.point && a.point.latitude === b.point.latitude &&
    a.point.longitude === b.point.longitude && a.point.accuracy === b.point.accuracy);
}

async function readGymSelection(store) {
  return (await request(store.get(activeGymKey))) ?? {id:null,revision:0};
}

async function requireDatabaseHandover() {
  const workers = navigator.serviceWorker;
  const scope = new URL('.', import.meta.url).href;
  const navigation = performance.getEntriesByType('navigation')[0];
  // An activated worker may claim a network-loaded document, and some bypass
  // modes still expose a controller. Neither fact proves how this boot loaded.
  if (!(navigation?.workerStart > 0) || !workers?.controller) throw new ShellAdmissionUnverified();
  const controller = workers.controller;
  const registration = await workers.getRegistration(scope);
  const ownsShell = () => registration?.scope === scope && registration.active === controller &&
    workers.controller === controller && controller.state === 'activated';
  if (!ownsShell()) throw new ShellAdmissionUnverified();
  if (await askWorker(controller,'spottr:database-version') !== databaseVersion || !ownsShell()) {
    throw new ShellAdmissionUnverified();
  }
  return {ownsShell, controller};
}

async function askWorker(controller, message) {
  const channel = new MessageChannel();
  let timer;
  try {
    return await new Promise(resolve => {
      timer = setTimeout(resolve, 2000);
      channel.port1.onmessage = ({data}) => resolve(data);
      controller.postMessage(message,[channel.port2]);
    });
  } catch { /* A failed handshake is not permission. */ }
  finally {
    clearTimeout(timer);
    channel.port1.close();
    channel.port2.close();
  }
}

export class StartupRecoveryUnverified extends Error {}

export async function openWorkoutStore() {
  const {ownsShell,controller} = await requireDatabaseHandover();
  if (!ownsShell()) throw new ShellAdmissionUnverified();
  const opening = indexedDB.open(databaseName,databaseVersion);
  const db = await new Promise((resolve,reject) => {
    let blocked = false;
    opening.onupgradeneeded = ({oldVersion}) => {
      const database = opening.result;
      const tx = opening.transaction;
      try {
        // IDB cannot cancel a queued open. If it was blocked, abort its later
        // upgrade event and require a fresh admission through Retry instead.
        if (blocked || !ownsShell()) throw new ShellAdmissionUnverified();
        if (oldVersion === 0) {
          database.createObjectStore('meta');
          database.createObjectStore('sessions',{keyPath:'id'});
          const sets = database.createObjectStore('sets',{keyPath:'id'});
          sets.createIndex('exercise','exerciseId');
          for (const row of comparison) sets.add(row);
          database.createObjectStore('gyms',{keyPath:'id'});
          database.createObjectStore('gymSelection');
          const exercises = database.createObjectStore('exercises',{keyPath:'id'});
          exercises.createIndex('bib','bib',{unique:true});
          database.createObjectStore('exerciseIntents');
          database.createObjectStore(mediaStore,{keyPath:'key'});
        } else if (oldVersion === 4) {
          verifyStores(database,BACKUP_STORES);
          verifyLayout(tx,BACKUP_STORES);
        } else {
          throw new Error('Unsupported storage version for v5 migration');
        }
        database.createObjectStore(control).add({protocol:1,generation:crypto.randomUUID(),revision:0,pending:null},'state');
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    opening.onsuccess = () => {
      if (blocked || !ownsShell()) {
        opening.result.close();
        reject(new ShellAdmissionUnverified());
      } else resolve(opening.result);
    };
    opening.onerror = () => reject(opening.error);
    // An upgrade can be unblocked by closing or reloading other tabs.
    opening.onblocked = () => {
      blocked = true;
      reject(new DatabaseUpgradeBlocked('Database upgrade blocked'));
    };
  });
  db.onversionchange = () => db.close();
  let recovery='clear';
  try {
    verifyStores(db,fencedStores);
    const readState=()=>transactOn(db,fencedStores,'readonly',state);
    if ((await readState()).pending!==null) {
      try {
        recovery=await recoverRestore(ownsShell);
        if ((await readState()).pending!==null) throw new Error('Recovery hold still present');
      } catch(cause) {throw new StartupRecoveryUnverified('Restore outcome not verified',{cause});}
    }
    if (!ownsShell()) throw new ShellAdmissionUnverified();
  } catch (error) {
    db.close();
    throw error;
  }

  async function run(mode, work, scope = stores, expectedRevision) {
    if (!ownsShell()) throw new ShellAdmissionUnverified();
    return mode === 'readwrite' ? guardedWriteOn(db,scope,work,expectedRevision)
      : transactOn(db,scope,mode,tx => work(...scope.map(name => tx.objectStore(name))));
  }
  async function insertExercise(id,draft,source,media) {
    const prepared = prepareMedia(media);
    const fields = normalizeExerciseDraft(draft);
    const intent = await mediaIntent(prepared);
    return run('readwrite', async (exercises,intents,assets) => {
      exerciseId(id);
      if (source) {
        exerciseId(source.id);
        exerciseRevision(source.revision);
        if (source.id === id) throw new TypeError('Copy requires a new exercise ID');
      }
      const current = await request(exercises.get(id));
      const receipt = await request(intents.get(id));
      // Reconcile a committed insert before checking the source again: either
      // row may have been edited since the original commit.
      if (current || receipt) {
        if (current && receipt && receipt.source?.id === source?.id &&
            receipt.source?.revision === source?.revision && sameExerciseText(receipt.fields,fields) && receipt.media === intent) {
          return {status:'unchanged',exercise:current};
        }
        return {status:'stale',exercise:current};
      }
      let owned = [];
      if (source) {
        const original = await request(exercises.get(source.id));
        if (!original) return {status:'missing'};
        if (original.revision !== source.revision) return {status:'stale',exercise:original};
        owned = original.media ?? [];
      }
      const lastBib = (await request(intents.get(bibCounter))) ?? 0;
      if (!Number.isSafeInteger(lastBib) || lastBib < 0 || lastBib === Number.MAX_SAFE_INTEGER) {
        throw new RangeError('Invalid exercise bib allocation');
      }
      const bib = lastBib + 1;
      const refs = await writeMedia(prepared,owned,assets);
      const exercise = {id,revision:1,bib,...fields,origin:'personal',...(refs.length && {media:refs})};
      await request(intents.put(bib,bibCounter));
      await request(exercises.add(exercise));
      await request(intents.add({source,fields,...(intent !== undefined && {media:intent})},id));
      return {status:'saved',exercise};
    },exerciseInsert);
  }
  async function attach(session, sets) {
    if (!session) return session;
    const last = savedSetId(session);
    const ids = session.lineup ? Object.keys(session.marks ?? {}).filter(id=>session.marks[id]==='logged') : last?[last]:[];
    if (!ids.length) return session;
    const results = Object.fromEntries(await Promise.all(ids.map(async id => {
      const row = await request(sets.get(id));
      if (row?.sessionId !== session.id) throw new MissingCommittedSet('Missing committed set');
      return [id,row.result];
    })));
    return {...session, results, result:results[last]};
  }
  async function readTemplate(meta) {
    const current = await request(meta.get(templateKey));
    if (current !== undefined || await request(meta.count(templateKey)) || await request(meta.get(initialized))) return current;
    return defaultTemplate();
  }
  async function readPersonal(meta,id) {
    const current = await request(meta.get(personalKey(id)));
    return current?.id === id && current.origin === 'personal' ? current : undefined;
  }

  async function checkWorkoutLinks(rows,gym,gyms,exercises) {
    if (gym !== null && !(await request(gyms.get(gym)))) return {status:'gym-unavailable',gymId:gym};
    const checked = new Set();
    for (const {key,exerciseId} of rows) {
      if (checked.has(exerciseId)) continue;
      if (!(await request(exercises.get(exerciseId)))) return {status:'exercise-unavailable',exerciseId,rowKey:key};
      checked.add(exerciseId);
    }
  }

  async function writePersonal(id,operationId,intent,prepare) {
    if (id === demo.templateId) throw new TypeError('Demo is not a personal workout');
    const key = personalKey(id);
    const receiptKey = workoutIntentKey(operationId);
    const fingerprint = JSON.stringify([id,intent]);
    return run('readwrite', async (meta,gyms,exercises) => {
      const receipt = await request(meta.get(receiptKey));
      const current = await readPersonal(meta,id);
      if (receipt !== undefined) {
        if (receipt !== fingerprint) return {status:'operation-conflict'};
        return current ? {status:'unchanged',template:current} : {status:'missing'};
      }
      const result = await prepare(current,meta,gyms,exercises);
      if (result.status !== 'saved') return result;
      await request(meta.put(result.template,key));
      await request(meta.add(fingerprint,receiptKey));
      return result;
    },authoringStores);
  }

  return {
    recovery, ownsShell,
    async checkRestoreStorage() {
      if (!ownsShell() || await askWorker(controller,'spottr:restore-shell') !== 'phone-restore-47' || !ownsShell()) return false;
      // Verify the same native strict transaction mode as replacement; no puts,
      // seed records, or revision advance. Do not interpret support as capacity.
      await transactOn(db,fencedStores,'readwrite',async tx=>idle(await state(tx)));
      return ownsShell();
    },
    readPersonalTemplate: id => run('readonly',meta=>readPersonal(meta,id),['meta']),
    readPersonalTemplates: () => run('readonly',meta=>request(meta.getAll(IDBKeyRange.bound(personalPrefix,'workout:personal;',false,true))),['meta']),
    savePersonalTemplate: async input => {
      const {id,operationId,expectedRevision} = input;
      if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
        throw new TypeError('Expected a workout revision or explicit create');
      }
      const fields = personalFields(input);
      const rows = plannedRows(input.rows);
      return writePersonal(id,operationId,{kind:'save',expectedRevision,fields,rows},async (current,_meta,gyms,exercises) => {
        if (!current && expectedRevision !== null) return {status:'missing'};
        if (current && current.revision !== expectedRevision) return {status:'stale',template:current};
        if (current && !retainsTemplateIdentity(current.rows,rows)) return {status:'identity-conflict'};
        const blocked = await checkWorkoutLinks(rows,fields.gymId,gyms,exercises);
        if (blocked) return blocked;
        const revision = (current?.revision ?? 0)+1;
        if (!Number.isSafeInteger(revision)) throw new RangeError('Workout revision exhausted');
        return {status:'saved',template:{id,revision,origin:'personal',state:rows.length?'ready':'draft',...fields,rows}};
      });
    },
    duplicatePersonalTemplate: async input => {
      const {id,operationId,sourceId,sourceRevision} = input;
      templateIdentity(sourceId);
      if (id === sourceId) throw new TypeError('Copy requires a new workout ID');
      if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 1) throw new TypeError('Invalid workout source revision');
      if (input.gymId === null || input.gymId === undefined) throw new TypeError('Choose a saved destination gym');
      const fields = personalFields(input);
      return writePersonal(id,operationId,{kind:'copy',sourceId,sourceRevision,fields},async (current,meta,gyms,exercises) => {
        if (current) return {status:'stale',template:current};
        const source = await readPersonal(meta,sourceId);
        if (!source) return {status:'missing'};
        if (source.revision !== sourceRevision) return {status:'stale',template:source};
        if (source.state !== 'ready' || !usableTemplate(source)) return {status:'invalid-source'};
        const blocked = await checkWorkoutLinks(source.rows,source.gymId,gyms,exercises);
        if (blocked) return blocked;
        if (!(await request(gyms.get(fields.gymId)))) return {status:'gym-unavailable',gymId:fields.gymId};
        return {status:'saved',template:{id,revision:1,origin:'personal',state:'ready',...fields,rows:duplicatePlannedRows(source.rows)}};
      });
    },
    readExercises: (query = '') => run('readonly', async exercises =>
      searchExercises(await request(exercises.getAll()),query),exerciseRows),
    readExercise: id => run('readonly', exercises => request(exercises.get(exerciseId(id))),exerciseRows),
    readMediaAsset: key => run('readonly', assets => request(assets.get(mediaKey(key))),[mediaStore]),
    createExercise: (id,draft,media) => insertExercise(id,draft,null,media),
    copyExercise: (id,sourceId,sourceRevision,draft,media) =>
      insertExercise(id,draft,{id:sourceId,revision:sourceRevision},media),
    editExercise: (id,expectedRevision,draft,media) => run('readwrite', async (exercises,assets) => {
      exerciseId(id);
      exerciseRevision(expectedRevision);
      const fields = normalizeExerciseDraft(draft);
      const current = await request(exercises.get(id));
      if (!current) return {status:'missing'};
      if (current.revision !== expectedRevision) return {status:'stale',exercise:current};
      const owned = current.media ?? [];
      const refs = media === undefined ? owned : await writeMedia(prepareMedia(media),owned,assets);
      if (sameExerciseText(current,fields) && sameMedia(owned,refs)) return {status:'unchanged',exercise:current};
      const revision = current.revision+1;
      exerciseRevision(revision);
      const exercise = {...current,...fields,revision};
      if (refs.length) exercise.media = refs;
      else delete exercise.media;
      await request(exercises.put(exercise));
      return {status:'saved',exercise};
    },[...exerciseRows,mediaStore]),
    readGyms: () => run('readonly', async (gyms,selection) => ({
      profiles:await request(gyms.getAll()), selection:await readGymSelection(selection)
    }),gymStores),
    readGym: id => run('readonly', gyms => request(gyms.get(gymId(id))),['gyms']),
    createGym: (id,draft) => run('readwrite', async gyms => {
      gymId(id);
      const fields = validateGymDraft(draft);
      const current = await request(gyms.get(id));
      if (current) return current.revision === 1 && sameDraft(current,fields)
        ? {status:'unchanged',profile:current} : {status:'stale',profile:current};
      const profile = {id,revision:1,...fields};
      await request(gyms.add(profile));
      return {status:'saved',profile};
    },['gyms']),
    editGym: (id,expectedRevision,draft) => run('readwrite', async gyms => {
      gymId(id);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new TypeError('Invalid gym revision');
      const fields = validateGymDraft(draft);
      const current = await request(gyms.get(id));
      if (!current) return {status:'missing'};
      if (current.revision !== expectedRevision) return {status:'stale',profile:current};
      if (sameDraft(current,fields)) return {status:'unchanged',profile:current};
      const profile = {id,revision:current.revision+1,...fields};
      await request(gyms.put(profile));
      return {status:'saved',profile};
    },['gyms']),
    setActiveGym: (expected,id) => run('readwrite', async (gyms,selectionStore) => {
      if (id !== null) gymId(id);
      const {id:expectedId,revision:expectedRevision} = expected ?? {};
      const current = await readGymSelection(selectionStore);
      if (current.id !== expectedId || current.revision !== expectedRevision) return {status:'stale',selection:current};
      if (current.id === id) return {status:'unchanged',selection:current};
      if (id !== null && !(await request(gyms.get(id)))) return {status:'missing',selection:current};
      const selection = {id,revision:current.revision+1};
      await request(selectionStore.put(selection,activeGymKey));
      return {status:'saved',selection};
    },gymStores),
    readMediaBytes: () => run('readonly', assets => new Promise((resolve,reject) => {
      // Count each stored payload once, including media retained by frozen snapshots.
      let total=0;
      const cursor=assets.openCursor();
      cursor.onerror=()=>reject(cursor.error);
      cursor.onsuccess=()=>{
        const row=cursor.result;
        if (!row) return resolve(total);
        const {blob,poster}=row.value ?? {};
        if (!(blob instanceof Blob) || (poster!==undefined && !(poster instanceof Blob))) {
          return reject(new Error('Media size unavailable'));
        }
        total+=blob.size+(poster?.size ?? 0);
        if (!Number.isSafeInteger(total)) return reject(new Error('Media size unavailable'));
        row.continue();
      };
    }),[mediaStore]),
    readWorkoutPreferences: () => run('readonly',async (meta,guard) => {
      const record = await state(guard.transaction);
      idle(record);
      const {generation,revision} = record;
      return {preferences:await readWorkoutPreferences(meta),revision:{generation,revision}};
    },['meta',control]),
    setWorkoutPreference: async (field,value,expectedRevision) => {
      if (typeof field !== 'string' || !validWorkoutPreference(field,value)) throw new TypeError('Invalid workout preference');
      const {generation,revision} = expectedRevision ?? {};
      if (typeof generation !== 'string' || !generation || !Number.isSafeInteger(revision) || revision < 0) {
        throw new TypeError('Invalid workout preference revision');
      }
      return run('readwrite',async meta => {
        const preferences = await readWorkoutPreferences(meta);
        if (preferences[field] !== value) await request(meta.put(value,field));
        return {status:'saved',preferences:{...preferences,[field]:value},revision:{generation,revision:revision+1}};
      },['meta'],{generation,revision});
    },
    readPrCelebrations: () => run('readonly',readPrCelebrations,['meta']),
    setPrCelebrations: (expected,next) => run('readwrite', async meta => {
      if (typeof expected !== 'boolean' || typeof next !== 'boolean') throw new TypeError('Expected boolean preference values');
      const current = await readPrCelebrations(meta);
      if (current !== expected) return {stale:true,prCelebrations:current};
      if (next !== current) await request(meta.put(next,preferenceKey));
      return {stale:false,prCelebrations:next};
    },['meta']),
    readSaved: (id,setId) => run('readonly', async (_meta,sessions,sets) => {
      const session = await request(sessions.get(id));
      if (!session || (session.lineup ? session.marks[setId]!=='logged' : savedSetId(session)!==setId)) throw new Error('Missing saved occurrence');
      return attach(session,sets);
    }),
    readWorkout: id => run('readonly', async (meta,sessions,sets) => {
      const session = await attach(await request(sessions.get(id)),sets);
      return {session,active:!!session && await request(meta.get('active'))===id};
    }),
    readTemplatePreview: () => run('readonly', async (meta,exercises) =>
      resolveTemplate(await readTemplate(meta),exercises),['meta',...exerciseRows]),
    read: () => run('readonly', async (meta,sessions,sets) => {
      const id = await request(meta.get('active'));
      const current = id ? await attach(await request(sessions.get(id)),sets) : undefined;
      const completed = (await request(sessions.getAll())).filter(s => s.phase === 'completed');
      completed.sort((a,b) => b.start-a.start || b.end-a.end);
      return {current, history:await Promise.all(completed.map(async s => {
        try {return await attach(s,sets);}
        catch (error) {
          if (!(error instanceof MissingCommittedSet)) throw error;
          // Keep the damaged archive visible and retryable; do not let it hide active progress.
          return {id:s.id,plan:s.plan,start:s.start};
        }
      })), template:await readTemplate(meta)};
    }),
    start: () => run('readwrite', async (meta,sessions,sets,exercises) => {
      const existing = await request(meta.get('active'));
      if (existing) return attach(await request(sessions.get(existing)),sets);
      const source = await readTemplate(meta);
      const preview = await resolveTemplate(source,exercises);
      if (!(await request(meta.get(initialized)))) {
        if (await request(meta.get(templateKey)) === undefined) await request(meta.put(source,templateKey));
        await request(meta.put(true,initialized));
      }
      const session = newSession(crypto.randomUUID(),Date.now(),undefined,source,preview.rows);
      await request(sessions.add(session));
      await request(meta.put(session.id,'active'));
      return session;
    },[...stores,...exerciseRows]),
    startPersonal: (id,revision) => run('readwrite', async (meta,sessions,sets,gyms,exercises,assets) => {
      const active = await request(meta.get('active'));
      if (active) {
        const session = await attach(await request(sessions.get(active)),sets);
        if (!session) throw new Error('Missing active workout');
        return {status:'active',session};
      }
      const source = await readPersonal(meta,id);
      if (!source) return {status:'missing'};
      if (source.revision!==revision) return {status:'stale'};
      if (source.state!=='ready' || !usableTemplate(source)) return {status:'invalid-source'};
      const gym = source.gymId===null ? null : await request(gyms.get(source.gymId));
      if (gym===undefined) return {status:'gym-unavailable'};
      const resolved = new Map();
      const rows = [];
      for (const row of source.rows) {
        if (!resolved.has(row.exerciseId)) {
          const exercise = await request(exercises.get(row.exerciseId));
          if (!exercise || exercise.id!==row.exerciseId) return {status:'exercise-unavailable'};
          for (const ref of exercise.media ?? []) {
            if (await request(assets.getKey(mediaKey(ref.key)))===undefined) return {status:'media-unavailable'};
          }
          resolved.set(row.exerciseId,exercise);
        }
        const {name,setup,category,media} = resolved.get(row.exerciseId);
        rows.push({...row,exercise:name,setup,category,media});
      }
      const session = newSession(crypto.randomUUID(),Date.now(),undefined,source,rows);
      session.plan = {name:source.name,gym:gym?.name ?? 'No gym',gymId:source.gymId,
        ...(gym?.address && {gymAddress:gym.address})};
      await request(sessions.add(session));
      await request(meta.put(session.id,'active'));
      return {status:'started',session};
    },[...stores,'gyms',...exerciseRows,mediaStore]),
    decide: (expected, offer, accept) => run('readwrite', async (meta,sessions,sets,exercises) => {
      if (await request(meta.get('active')) !== expected.id) return {stale:true};
      const current = await request(sessions.get(expected.id));
      if (!current || current.revision!==expected.revision || current.phase!==expected.phase ||
          current.source?.id!==expected.source?.id || current.source?.origin!==expected.source?.origin ||
          current.source?.revision!==expected.source?.revision) return {stale:true};
      const durable = await attach(current,sets);
      const personal = current.source?.origin==='personal';
      if (personal && (typeof current.source.id!=='string' ||
          !current.source.id || current.source.id.trim()!==current.source.id)) return {stale:true};
      const source = personal?await readPersonal(meta,current.source.id):await request(meta.get(templateKey));
      let result = decideTemplate(durable,source,offer,accept);
      if (personal && result.template) {
        // Order consent touches every occurrence; target consent still checks only its selected link.
        const affected = offer.kind==='order' ? source.rows : source.rows.filter(row=>row.key===offer.occurrenceKey);
        for (const exerciseId of new Set(affected.map(row=>row.exerciseId))) {
          if ((await request(exercises.get(exerciseId)))?.id!==exerciseId) {
            result = decideTemplate(durable,undefined,offer,accept);
            break;
          }
        }
      }
      if (result.stale) return result;
      if (result.template) await request(meta.put(result.template,personal?personalKey(source.id):templateKey));
      // Results belong to the append-only set store, never to the session record.
      const {result:_last,results:_all,...next} = result.session;
      await request(sessions.put(next));
      return result;
    },[...stores,...exerciseRows]),
    change: (expected,action,draft) => run('readwrite', async (meta,sessions,sets) => {
      const current = await request(sessions.get(expected.id));
      if (!current) throw new Error('Missing workout');
      // Compare inside the same transaction that would otherwise save the set.
      if (action === 'commit' && (current.lineup ? current.marks[expected.setId]==='logged' : savedSetId(current)===expected.setId)) {
        const actuals = validate(draft);
        if (actuals.invalid) throw new Error('Invalid actuals');
        const row = await request(sets.get(expected.setId));
        if (!row) throw new MissingCommittedSet('Missing committed set');
        if (actuals.weightUnits !== row.weightUnits || actuals.reps !== row.reps) {
          return {conflict:row.result};
        }
        return {session:await attach(current,sets),fresh:false};
      }
      if (action === 'finish' && current.end) {
        return {session:await attach(current,sets), fresh:false};
      }
      if (await request(meta.get('active')) !== current.id || current.revision !== expected.revision) {
        return {stale:true};
      }
      let next;
      if (action === 'draft') {
        if (current.phase !== 'confirm') throw new Error('Draft phase ended');
        next = {...current,draft};
      } else if (action === 'adjust') {
        next = adjustTarget(current,draft.slotId,draft.values);
      } else {
        next = transition(current,action,Date.now(),draft);
        if (action === 'cancel') next.draft = draft;
        if (action === 'commit') {
          const actuals = validate(draft);
          if (actuals.invalid) throw new Error('Invalid actuals');
          const {exerciseId,occurrenceId} = plannedSet(current);
          const set = {id:current.setId, sessionId:current.id, exerciseId, occurrenceId, status:'completed', ...actuals};
          const prior = await request(sets.index('exercise').getAll(set.exerciseId));
          set.result = {...records(set,prior), reps:set.reps};
          await request(sets.add(set));
        }
        if (action === 'finish') await request(meta.delete('active'));
      }
      await request(sessions.put(next));
      const session = await attach(next,sets);
      return action === 'commit' ? {session,fresh:true,prCelebrations:await readPrCelebrations(meta)} : {session,fresh:true};
    })
  };
}