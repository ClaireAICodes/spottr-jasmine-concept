import {BACKUP_STORES, BackupError} from './backup-contract.mjs';

export const databaseName = `spottr-s01:${new URL('.',import.meta.url).pathname}`;
export const databaseVersion = 5;
export const control = 'restoreControl';
export const fencedStores = [...BACKUP_STORES,control];
const fence = message => new BackupError('fence',message);
const keyPath = name => name==='mediaAssets'?'key':['sessions','sets','gyms','exercises'].includes(name)?'id':null;
const request = req => new Promise((resolve,reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export function verifyStores(db,names) {
  if(db.objectStoreNames.length!==names.length || !names.every(name=>db.objectStoreNames.contains(name))) {
    throw fence('Unexpected database stores');
  }
}

export function verifyLayout(tx,names) {
  for(const name of names) {
    const store=tx.objectStore(name);
    const expected=name==='sets'?['exercise','exerciseId',false]:name==='exercises'?['bib','bib',true]:null;
    if(store.autoIncrement || store.keyPath!==keyPath(name) || store.indexNames.length!==Number(!!expected)) {
      throw fence('Unexpected store layout');
    }
    if(expected) {
      const [indexName,path,unique]=expected;
      if(!store.indexNames.contains(indexName)) throw fence('Missing storage index');
      const index=store.index(indexName);
      if(index.keyPath!==path || index.unique!==unique || index.multiEntry) throw fence('Unexpected index layout');
    }
  }
}

export async function transactOn(db,names,mode,work) {
  const tx=db.transaction(names,mode,mode==='readwrite'?{durability:'strict'}:undefined);
  const done=new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error ?? new BackupError('abort','Transaction aborted'));
  });
  done.catch(()=>{});
  try {
    if(mode==='readwrite' && tx.durability!=='strict') throw fence('Strict durability unavailable');
    verifyLayout(tx,names);
    const value=await work(tx);
    await done;
    return value;
  } catch(error) {
    try {tx.abort();} catch { /* Already settled. */ }
    await done.catch(()=>{});
    throw error;
  }
}

export async function state(tx) {
  const record=await request(tx.objectStore(control).get('state'));
  if(record?.protocol!==1 || typeof record.generation!=='string' || !record.generation ||
    !Number.isSafeInteger(record.revision) || record.revision<0 || record.revision>=Number.MAX_SAFE_INTEGER-1 ||
    !Object.hasOwn(record,'pending')) throw fence('Missing writer guard');
  return record;
}
export const putState=(tx,record)=>request(tx.objectStore(control).put(record,'state'));
export function idle(record) {
  if(record.pending!==null) throw new BackupError('unknown','Previous replacement must be verified before writes');
}

// All normal writers claim the common store in the same transaction. The
// revision counts committed write admissions (including idempotent replays),
// never failed or rolled-back transactions. Work may await IDB requests only.
export function guardedWriteOn(db,names,work,expectedRevision) {
  if(!names.length || !names.every(name=>BACKUP_STORES.includes(name))) throw fence('Invalid writer scope');
  return transactOn(db,[...names,control],'readwrite',async tx=>{
    const record=await state(tx);
    idle(record);
    if (expectedRevision && (record.generation!==expectedRevision.generation ||
      record.revision!==expectedRevision.revision)) return {status:'stale'};
    await putState(tx,{...record,revision:record.revision+1});
    return work(...names.map(name=>tx.objectStore(name)));
  });
}
