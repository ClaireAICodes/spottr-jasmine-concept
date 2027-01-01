import {validateBackup} from './backup.mjs';
import {isDemoComparisonSet} from './backup-data.mjs';
import {BACKUP_STORES, BACKUP_LIMITS, BackupError} from './backup-contract.mjs';
import {control, databaseName, databaseVersion, fencedStores as scope, guardedWriteOn, idle,
  putState, state, transactOn, verifyStores} from './storage-guard.mjs';

// Startup calls readback only. Replacement still requires an explicit ticket.
// This opener cannot provision or upgrade the database.
const tickets=new WeakMap();
const utf8=new TextEncoder();
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
const fail=(code,message,cause)=>new BackupError(code,message,cause);
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));

async function open() {
  // A pinned open at a higher version emits versionchange even when the
  // upgrade is immediately aborted. Do not disturb a known v4 connection.
  let existing;
  try {existing=(await indexedDB.databases()).find(item=>item.name===databaseName);}
  catch(cause) {throw fail('fence','Cannot establish existing storage version',cause);}
  if(existing?.version!==databaseVersion) throw fail('fence','No fenced database');
  const req=indexedDB.open(databaseName,databaseVersion);
  let blocked=false;
  req.onupgradeneeded=()=>req.transaction.abort();
  let db;
  try {
    db=await new Promise((resolve,reject)=>{
      req.onblocked=()=>{
        blocked=true;
        reject(fail('fence','Opening fenced storage was blocked'));
      };
      req.onsuccess=()=>blocked?req.result.close():resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  } catch(cause) {throw fail('fence','No fenced database',cause);}
  db.onversionchange=()=>db.close();
  try {verifyStores(db,scope);} catch(error) {db.close();throw error;}
  return db;
}

async function transact(names,mode,work) {
  const db=await open();
  try {return await transactOn(db,names,mode,work);}
  finally {db.close();}
}
function sameRevision(a,b) {return a.generation===b.generation && a.revision===b.revision;}
async function checkInactive(tx) {
  if(await request(tx.objectStore('meta').count('active'))) throw fail('active','Local workout must remain untouched');
}

export async function runGuardedWrite(names,work) {
  const db=await open();
  try {return await guardedWriteOn(db,names,work);}
  finally {db.close();}
}

// A bounded typed image of raw records. Preserve undefined, negative zero,
// object property order, keys and binary type/content rather than JSON-coercing
// records. No portable-file timestamp participates in the storage identity.
function image() {
  let count=0, metadata=0, media=0;
  // Receipts made with the older, lossy value image cannot prove equality.
  const rows=['spottr-restore-image:2\n'],blobs=[];
  return {
    add(store,key,value) {
      if(++count>BACKUP_LIMITS.records) throw fail('limit','Too many records to verify');
      let units=0,nodes=0;
      const seen=new WeakSet();
      const unsupported=()=>fail('unreadable','Unsupported value in readback');
      function ownValue(item,key) {
        const descriptor=Object.getOwnPropertyDescriptor(item,key);
        if(!descriptor?.enumerable || !Object.hasOwn(descriptor,'value')) throw unsupported();
        return descriptor.value;
      }
      const text=s=>{
        units+=s.length;
        if(metadata+units>BACKUP_LIMITS.manifestBytes*3) throw fail('limit','Readback metadata too large');
        return s;
      };
      function encode(item,depth=0) {
        if(++nodes>100000 || depth>32) throw fail('limit','Readback record too complex');
        if(item===undefined) return ['undefined'];
        if(Object.is(item,-0)) return ['negative-zero'];
        if(item===null || typeof item==='boolean' || Number.isFinite(item)) return item;
        if(typeof item==='string') return text(item);
        if(typeof item!=='object' || seen.has(item)) throw unsupported();
        seen.add(item);
        const prototype=Object.getPrototypeOf(item);
        if(prototype===Blob.prototype && store==='mediaAssets' && depth===1 && !Reflect.ownKeys(item).length) {
          media+=item.size;
          if(media>BACKUP_LIMITS.fileBytes) throw fail('limit','Readback media too large');
          return ['blob',blobs.push(item)-1,item.size,text(item.type)];
        }
        if(Array.isArray(item)) {
          if(prototype!==Array.prototype || item.length>100000 || Reflect.ownKeys(item).length!==item.length+1)
            throw unsupported();
          const elements=[];
          for(let i=0;i<item.length;i++) elements.push(encode(ownValue(item,i),depth+1));
          return ['array',elements];
        }
        if(prototype===Object.prototype)
          return ['object',Reflect.ownKeys(item).map(key=>{
            if(typeof key!=='string') throw unsupported();
            return [text(key),encode(ownValue(item,key),depth+1)];
          })];
        throw unsupported();
      }
      const row=utf8.encode(JSON.stringify([store,encode(key),encode(value)]));
      metadata+=row.byteLength+1;
      if(metadata>BACKUP_LIMITS.manifestBytes*3) throw fail('limit','Readback metadata too large');
      rows.push(row,'\n');
    },
    async fingerprint() {
      // Blob lengths and boundaries are included in the typed image.
      return digest(await new Blob([...rows,...blobs]).arrayBuffer());
    }
  };
}

function scan(os,add) {
  return new Promise((resolve,reject)=>{
    const req=os.openCursor();
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const row=req.result;
      if(!row) return resolve();
      try {add(row.primaryKey,row.value);row.continue();} catch(error) {reject(error);}
    };
  });
}
async function readback(preview=false,signal) {
  const data=image();
  const summary={gyms:0,exercises:0,templates:0,history:0,setLogs:0,photos:0,videos:0,mediaBytes:0,prCelebrations:true,resume:null};
  signal?.throwIfAborted();
  const record=await transact(scope,'readonly',async tx=>{
    const r=await state(tx);
    if(preview) {idle(r);await checkInactive(tx);}
    // Iterate in deterministic store order; each cursor uses primary-key order.
    for(const n of BACKUP_STORES) await scan(tx.objectStore(n),(key,value)=>{
      signal?.throwIfAborted();
      if(preview && n==='sessions' && value?.phase!=='completed') throw fail('active','Local session state is not inactive');
      data.add(n,key,value);
      if(n==='gyms' || n==='exercises') summary[n]++;
      if(n==='sessions') {
        if(value.phase==='completed') summary.history++;
        else summary.resume=true;
      }
      // The sets store holds committed logs and built-in comparison rows.
      // Exclude exact seeds only from the summary, never from the proof image.
      if(n==='sets' && !isDemoComparisonSet(key,value)) summary.setLogs++;
      if(n==='meta' && typeof key==='string' && key.startsWith('workout:personal:')) summary.templates++;
      if(n==='meta' && key==='prCelebrations') {
        if(typeof value!=='boolean' && preview) throw fail('unreadable','Cannot compare local PR preference');
        summary.prCelebrations=value;
      }
      if(n==='mediaAssets') {
        if(value.descriptor?.kind==='photo') summary.photos++;
        else if(value.descriptor?.kind==='video') summary.videos++;
        else if(preview) throw fail('unreadable','Cannot compare local media type');
        if(!(value.blob instanceof Blob) || value.poster!=null && !(value.poster instanceof Blob)) {
          if(preview) throw fail('unreadable','Cannot compare local media bytes');
        } else summary.mediaBytes+=value.blob.size+(value.poster?.size ?? 0);
      }
    });
    return r;
  });
  const fingerprint=await data.fingerprint();
  signal?.throwIfAborted();
  return {record,fingerprint,summary:Object.freeze(summary)};
}

// The opaque object is authority only when returned to commit by the caller
// after explicit confirmation. It cannot survive a reload or be replayed.
export async function previewRestore(file,{signal}={}) {
  const candidate=await validateBackup(file,{signal});
  const local=await readback(true,signal);
  const data=image();
  for(const n of BACKUP_STORES) {
    for(const [key,value] of [...candidate.stores[n]].sort(([a],[b])=>indexedDB.cmp(a,b))) data.add(n,key,value);
  }
  const ticket=Object.freeze({incoming:candidate.summary,here:local.summary,createdAt:candidate.createdAt,localRevision:local.record.revision});
  const after=await data.fingerprint();
  signal?.throwIfAborted();
  tickets.set(ticket,{candidate,local,after});
  return ticket;
}

async function exclusive(work) {
  if(!navigator.locks?.request) throw fail('fence','Restore coordination unavailable');
  return navigator.locks.request(`${databaseName}:restore`,{mode:'exclusive',ifAvailable:true},lock=>{
    if(!lock) throw fail('busy','Another tab is verifying or replacing storage');
    return work();
  });
}

async function resolvePending(expectedId,ownsShell=()=>true,details=false) {
  try {
    if(!ownsShell()) throw fail('fence','App shell no longer owns storage');
    // A fresh connection and a settled read of all records precede gate release.
    const {record,fingerprint,summary}=await readback();
    const p=record.pending;
    if(p===null && expectedId===undefined) return 'clear';
    const proof=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value);
    if(!p || typeof p.id!=='string' || !p.id || !Number.isSafeInteger(p.revision) || p.revision<0 ||
      !proof(p.before) || !proof(p.after) || (expectedId!==undefined && p.id!==expectedId)) {
      throw fail('unknown','No matching recovery receipt');
    }
    const retained=p.stage==='armed' && record.revision===p.revision && fingerprint===p.before;
    const replaced=p.stage==='replaced' && record.revision===p.revision+1 && fingerprint===p.after;
    if(!retained && !replaced) throw fail('unknown','Stored records do not match the recovery receipt');
    await transact([control],'readwrite',async tx=>{
      const current=await state(tx);
      if(!ownsShell()) throw fail('fence','App shell no longer owns storage');
      if(!sameRevision(current,record) || JSON.stringify(current.pending)!==JSON.stringify(p)) throw fail('unknown','Recovery receipt changed');
      await putState(tx,{...current,pending:null});
    });
    const outcome=replaced?'replaced':'retained';
    return details?{outcome,summary}:outcome;
  } catch(cause) {throw fail('unknown','Restore outcome unverified; do not repeat replacement',cause);}
}

export function recoverRestore(ownsShell,{details=false,receiptId}={}) {return exclusive(()=>resolvePending(receiptId,ownsShell,details));}

export async function commitRestore(ticket,{ownsShell=()=>true,details=false}={}) {
  const plan=tickets.get(ticket);
  if(!plan) throw fail('authorization','Fresh confirmed preview required');
  tickets.delete(ticket);
  return exclusive(async()=>{
    const {candidate,local,after}=plan;
    const pending={id:crypto.randomUUID(),stage:'armed',revision:local.record.revision,before:local.fingerprint,after};
    try {
      await transact(['meta',control],'readwrite',async tx=>{
        if(!ownsShell()) throw fail('fence','App shell no longer owns storage');
        const record=await state(tx);
        idle(record);
        await checkInactive(tx);
        if(!sameRevision(record,local.record)) throw fail('stale','Local records changed since preview');
        await putState(tx,{...record,pending});
      });
    } catch(cause) {
      if(cause instanceof BackupError && ['fence','active','stale','unknown'].includes(cause.code)) throw cause;
      throw Object.assign(fail('unknown','Could not confirm recovery gate; check storage before retrying',cause),{receiptId:pending.id});
    }
    try {
      await transact(scope,'readwrite',async tx=>{
        if(!ownsShell()) throw fail('fence','App shell no longer owns storage');
        const record=await state(tx);
        if(!sameRevision(record,local.record) || JSON.stringify(record.pending)!==JSON.stringify(pending)) throw fail('unknown','Restore fence changed');
        await checkInactive(tx);
        for(const n of BACKUP_STORES) {
          const os=tx.objectStore(n);
          await request(os.clear());
          for(const [key,value] of candidate.stores[n]) await request(os.add(...(os.keyPath===null?[value,key]:[value])));
        }
        await putState(tx,{...record,revision:record.revision+1,pending:{...pending,stage:'replaced'}});
      });
    } catch {
      // A transport error is not evidence of rollback. Resolve from disk only.
    }
    try {return await resolvePending(pending.id,ownsShell,details);}
    catch(error) {throw Object.assign(error,{receiptId:pending.id});}
  });
}
