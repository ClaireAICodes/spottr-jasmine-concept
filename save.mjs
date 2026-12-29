import {comparison, defaultTemplate, demo, newSession, plannedSet, records, savedSetId, transition, validate} from './workout.mjs';
import {adjustTarget, decideTemplate, usableTemplate} from './template.mjs';
import {normalizeExerciseDraft, searchExercises} from './exercise.mjs';

const stores = ['meta','sessions','sets'];
const templateKey = `template:${demo.templateId}`;
const initialized = `${templateKey}:initialized`;
const preferenceKey = 'prCelebrations';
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

class MissingCommittedSet extends Error {}
export class DatabaseUpgradeBlocked extends Error {}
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
const exerciseInsert = [...exerciseRows,'exerciseIntents'];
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
    if (exercise) return {...row,exercise:exercise.name,setup:exercise.setup,category:exercise.category};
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

export async function openWorkoutStore() {
  const opening = indexedDB.open(`spottr-s01:${new URL('.', import.meta.url).pathname}`, 3);
  const db = await new Promise((resolve,reject) => {
    let blocked = false;
    opening.onupgradeneeded = ({oldVersion}) => {
      const database = opening.result;
      if (oldVersion < 1) {
        database.createObjectStore('meta');
        database.createObjectStore('sessions',{keyPath:'id'});
        const sets = database.createObjectStore('sets',{keyPath:'id'});
        sets.createIndex('exercise','exerciseId');
        for (const row of comparison) sets.add(row);
      }
      if (oldVersion < 2) {
        database.createObjectStore('gyms',{keyPath:'id'});
        database.createObjectStore('gymSelection');
      }
      if (oldVersion < 3) {
        const exercises = database.createObjectStore('exercises',{keyPath:'id'});
        exercises.createIndex('bib','bib',{unique:true});
        database.createObjectStore('exerciseIntents');
      }
    };
    opening.onsuccess = () => blocked ? opening.result.close() : resolve(opening.result);
    opening.onerror = () => reject(opening.error);
    // An upgrade can be unblocked by closing or reloading other tabs.
    opening.onblocked = () => {
      blocked = true;
      reject(new DatabaseUpgradeBlocked('Database upgrade blocked'));
    };
  });
  db.onversionchange = () => db.close();

  async function run(mode, work, scope = stores) {
    const tx = db.transaction(scope, mode, mode === 'readwrite' ? {durability:'strict'} : undefined);
    const done = new Promise((resolve,reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
    // Attach the abort observer immediately, including while a request is pending.
    done.catch(() => {});
    try {
      const result = await work(...scope.map(name => tx.objectStore(name)));
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Already settled */ }
      await done.catch(() => {});
      throw error;
    }
  }
  function insertExercise(id,draft,source) {
    return run('readwrite', async (exercises,intents) => {
      exerciseId(id);
      const fields = normalizeExerciseDraft(draft);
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
            receipt.source?.revision === source?.revision && sameExerciseText(receipt.fields,fields)) {
          return {status:'unchanged',exercise:current};
        }
        return {status:'stale',exercise:current};
      }
      if (source) {
        const original = await request(exercises.get(source.id));
        if (!original) return {status:'missing'};
        if (original.revision !== source.revision) return {status:'stale',exercise:original};
      }
      const lastBib = (await request(intents.get(bibCounter))) ?? 0;
      if (!Number.isSafeInteger(lastBib) || lastBib < 0 || lastBib === Number.MAX_SAFE_INTEGER) {
        throw new RangeError('Invalid exercise bib allocation');
      }
      const bib = lastBib + 1;
      const exercise = {id,revision:1,bib,...fields,origin:'personal'};
      await request(intents.put(bib,bibCounter));
      await request(exercises.add(exercise));
      await request(intents.add({source,fields},id));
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
  return {
    readExercises: (query = '') => run('readonly', async exercises =>
      searchExercises(await request(exercises.getAll()),query),exerciseRows),
    readExercise: id => run('readonly', exercises => request(exercises.get(exerciseId(id))),exerciseRows),
    createExercise: (id,draft) => insertExercise(id,draft,null),
    copyExercise: (id,sourceId,sourceRevision,draft) =>
      insertExercise(id,draft,{id:sourceId,revision:sourceRevision}),
    editExercise: (id,expectedRevision,draft) => run('readwrite', async exercises => {
      exerciseId(id);
      exerciseRevision(expectedRevision);
      const fields = normalizeExerciseDraft(draft);
      const current = await request(exercises.get(id));
      if (!current) return {status:'missing'};
      if (current.revision !== expectedRevision) return {status:'stale',exercise:current};
      if (sameExerciseText(current,fields)) return {status:'unchanged',exercise:current};
      const revision = current.revision+1;
      exerciseRevision(revision);
      const exercise = {...current,...fields,revision};
      await request(exercises.put(exercise));
      return {status:'saved',exercise};
    },exerciseRows),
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
    decide: (expected, offer, accept) => run('readwrite', async (meta,sessions,sets) => {
      if (await request(meta.get('active')) !== expected.id) return {stale:true};
      const current = await request(sessions.get(expected.id));
      if (!current || current.revision!==expected.revision || current.phase!==expected.phase ||
          current.source?.id!==expected.source?.id || current.source?.revision!==expected.source?.revision) return {stale:true};
      const durable = await attach(current,sets);
      const result = decideTemplate(durable,await request(meta.get(templateKey)),offer,accept);
      if (result.stale) return result;
      if (result.template) await request(meta.put(result.template,templateKey));
      // Results belong to the append-only set store, never to the session record.
      const {result:_last,results:_all,...next} = result.session;
      await request(sessions.put(next));
      return result;
    }),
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