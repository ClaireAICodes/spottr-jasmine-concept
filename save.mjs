import {comparison, newSession, records, transition, validate} from './workout.mjs';

const stores = ['meta','sessions','sets'];
const request = req => new Promise((resolve,reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function openWorkoutStore() {
  const opening = indexedDB.open(`spottr-s01:${new URL('.', import.meta.url).pathname}`, 1);
  const db = await new Promise((resolve,reject) => {
    opening.onupgradeneeded = () => {
      const database = opening.result;
      database.createObjectStore('meta');
      database.createObjectStore('sessions',{keyPath:'id'});
      const sets = database.createObjectStore('sets',{keyPath:'id'});
      sets.createIndex('exercise','exerciseId');
      for (const row of comparison) sets.add(row);
    };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
    // An upgrade can be unblocked by closing or reloading other tabs.
    opening.onblocked = () => reject(new Error('Database upgrade blocked'));
  });
  db.onversionchange = () => db.close();

  async function run(mode, work) {
    const tx = db.transaction(stores, mode, mode === 'readwrite' ? {durability:'strict'} : undefined);
    const done = new Promise((resolve,reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
    // Attach the abort observer immediately, including while a request is pending.
    done.catch(() => {});
    try {
      const result = await work(...stores.map(name => tx.objectStore(name)));
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Already settled */ }
      await done.catch(() => {});
      throw error;
    }
  }
  async function attach(session, sets) {
    if (!session?.saved) return session;
    const row = await request(sets.get(session.setId));
    if (!row) throw new Error('Missing committed set');
    return {...session, result:row.result};
  }
  return {
    read: () => run('readonly', async (meta,sessions,sets) => {
      const id = await request(meta.get('active'));
      const current = id ? await attach(await request(sessions.get(id)),sets) : undefined;
      const completed = (await request(sessions.getAll())).filter(s => s.phase === 'completed');
      completed.sort((a,b) => b.start-a.start || b.end-a.end);
      return {current, history:await Promise.all(completed.map(s => attach(s,sets)))};
    }),
    start: () => run('readwrite', async (meta,sessions,sets) => {
      const existing = await request(meta.get('active'));
      if (existing) return attach(await request(sessions.get(existing)),sets);
      const session = newSession(crypto.randomUUID(),Date.now());
      await request(sessions.add(session));
      await request(meta.put(session.id,'active'));
      return session;
    }),
    change: (expected,action,draft) => run('readwrite', async (meta,sessions,sets) => {
      const current = await request(sessions.get(expected.id));
      if (!current) throw new Error('Missing workout');
      // Resolve an already committed occurrence or finish without replaying it.
      if ((action === 'commit' && current.saved) || (action === 'finish' && current.end)) {
        return {session:await attach(current,sets), fresh:false};
      }
      if (await request(meta.get('active')) !== current.id || current.revision !== expected.revision) {
        throw new Error('Workout changed in another view');
      }
      let next;
      if (action === 'draft') {
        if (current.phase !== 'confirm') throw new Error('Draft phase ended');
        next = {...current,draft};
      } else {
        next = transition(current,action,Date.now());
        if (action === 'cancel') next.draft = draft;
        if (action === 'commit') {
          const actuals = validate(draft);
          if (actuals.invalid) throw new Error('Invalid actuals');
          const set = {id:current.setId, sessionId:current.id, exerciseId:current.plan.exerciseId, status:'completed', ...actuals};
          const prior = await request(sets.index('exercise').getAll(set.exerciseId));
          set.result = {...records(set,prior), reps:set.reps};
          await request(sets.add(set));
        }
        if (action === 'finish') await request(meta.delete('active'));
      }
      await request(sessions.put(next));
      return {session:await attach(next,sets), fresh:true};
    })
  };
}
