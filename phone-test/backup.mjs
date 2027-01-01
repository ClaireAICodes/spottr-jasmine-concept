import {validateDataset} from './backup-data.mjs';
import {BACKUP_LIMITS,BACKUP_STORES,BackupError,check,abortCheck} from './backup-contract.mjs';
import {databaseName,databaseVersion,fencedStores,idle,state,verifyLayout,verifyStores} from './storage-guard.mjs';
export {BACKUP_LIMITS,BackupError} from './backup-contract.mjs';
const magic = 'SPOTTRBK';
const headerSize = 45; // magic, version, manifest length (BE), SHA-256 of body
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});

async function read(blob, signal) {
  abortCheck(signal);
  let buffer;
  try { buffer = await blob.arrayBuffer(); }
  catch (cause) { throw new BackupError('unreadable','Could not read backup bytes',cause); }
  abortCheck(signal);
  return new Uint8Array(buffer);
}
const hash = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
const equal = (a,b) => a.length===b.length && a.every((v,i)=>v===b[i]);

// Bound nesting before JSON.parse (and before recursive validation/freezing).
function boundDepth(text) {
  let depth=0, quoted=false, escape=false;
  for (const c of text) {
    if (quoted) {
      if (escape) escape=false;
      else if (c==='\\') escape=true;
      else if (c==='"') quoted=false;
    } else if (c==='"') quoted=true;
    else if (c==='{' || c==='[') check(++depth<=32,'Manifest nested too deeply','limit');
    else if (c==='}' || c===']') check(--depth>=0,'Invalid manifest nesting');
  }
}
function freeze(value) {
  if (value && typeof value==='object') {
    if (!(value instanceof Blob)) Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export async function validateBackup(file, {signal}={}) {
  abortCheck(signal);
  check(file instanceof Blob,'Expected a local backup file');
  check(file.size<=BACKUP_LIMITS.fileBytes,'Backup exceeds file size limit','limit');
  check(file.size>=headerSize,'Backup is incomplete');
  const head = await read(file.slice(0,headerSize),signal);
  check(equal(head.subarray(0,8),encoder.encode(magic)),'Not a Spottr backup');
  check(head[8]<=1,'Backup requires a newer Spottr','incompatible');
  check(head[8]===1,'Unsupported backup version');
  const size = new DataView(head.buffer).getUint32(9);
  check(size<=BACKUP_LIMITS.manifestBytes,'Manifest exceeds size limit','limit');
  check(size>0 && headerSize+size<=file.size,'Backup manifest is incomplete');
  const body = await read(file.slice(headerSize),signal);
  check(equal(await hash(body),head.subarray(13)),'Backup integrity check failed');
  abortCheck(signal);
  let manifest;
  try {
    const text = decoder.decode(body.subarray(0,size));
    boundDepth(text);
    manifest = JSON.parse(text);
    // Canonical encoding disallows duplicate members, lossy numbers, and alternate spellings.
    check(JSON.stringify(manifest)===text,'Noncanonical manifest');
  } catch (cause) {
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('invalid','Invalid backup manifest',cause);
  }
  const verifiedPayload = new Blob([body.subarray(size)]);
  let offset = 0;
  const take = (length,type) => {
    check(Number.isSafeInteger(length) && length>0 && length<=verifiedPayload.size-offset,'Media extends beyond backup');
    const blob = verifiedPayload.slice(offset,offset+length,type);
    offset += length;
    return blob;
  };
  let summary;
  try { summary=await validateDataset(manifest,take,signal); }
  catch (cause) {
    abortCheck(signal);
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('invalid','Malformed backup dataset',cause);
  }
  check(offset===verifiedPayload.size,'Trailing backup payload');
  abortCheck(signal);
  return freeze({version:1,createdAt:manifest.createdAt,stores:manifest.stores,summary});
}

// Export makes no database creation/upgrade, and no mutation. All store cursors
// are queued synchronously in one transaction; binary reads happen after completion.
async function snapshot(signal) {
  abortCheck(signal);
  const existing=(await indexedDB.databases()).find(row=>row.name===databaseName);
  abortCheck(signal);
  check(existing,'No readable existing Spottr database','unreadable');
  const version=existing.version;
  check(version===4 || version===databaseVersion,'Unsupported database schema','incompatible');
  const fenced=version===databaseVersion;
  const names=fenced?fencedStores:BACKUP_STORES;
  const db = await new Promise((resolve,reject) => {
    const opening = indexedDB.open(databaseName,version);
    let blocked=false;
    opening.onupgradeneeded = () => opening.transaction.abort();
    opening.onerror = () => reject(opening.error?.name === 'VersionError'
      ? new BackupError('incompatible','Unsupported database schema',opening.error)
      : new BackupError('unreadable','No readable existing Spottr database',opening.error));
    opening.onblocked = () => {
      blocked=true;
      reject(new BackupError('unreadable','Opening Spottr storage was blocked'));
    };
    opening.onsuccess = () => {
      if (blocked || signal?.aborted) { opening.result.close(); reject(new BackupError('cancelled','Backup operation cancelled')); }
      else resolve(opening.result);
    };
  });
  try {
    verifyStores(db,names);
    const stores = Object.fromEntries(BACKUP_STORES.map(name=>[name,[]]));
    const parts=[];
    let count=0, bytes=0, mediaBytes=0;
    const tx=db.transaction(names,'readonly');
    verifyLayout(tx,names);
    await new Promise((resolve,reject)=>{
      let failure;
      const cancel=()=>{
        failure=new BackupError('cancelled','Backup operation cancelled');
        try { tx.abort(); } catch { /* Already settled; packing checks the signal again. */ }
      };
      signal?.addEventListener('abort',cancel,{once:true});
      tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel); resolve();};
      tx.onabort=()=>{signal?.removeEventListener('abort',cancel); reject(failure ?? new BackupError('unreadable','Snapshot interrupted',tx.error));};
      // Queue control first in the same transaction as the data cursors. A
      // replacement cannot interleave its journal or data with this snapshot.
      if(fenced) state(tx).then(idle).catch(error=>{
        failure??=error;
        try {tx.abort();} catch { /* Already aborted by the request. */ }
      });
      for (const name of BACKUP_STORES) {
        const store=tx.objectStore(name);
        const cursor=store.openCursor();
        cursor.onsuccess=()=>{
          if (failure) return;
          const row=cursor.result;
          if (!row) return;
          try {
            check(++count<=BACKUP_LIMITS.records,'Too many stored records','limit');
            let value=row.value;
            if (name==='mediaAssets') {
              const {blob,poster,...metadata}=value;
              for (const part of [blob,...(poster===undefined?[]:[poster])]) {
                check(part instanceof Blob && !(part instanceof File),'Invalid stored media bytes');
                mediaBytes+=part.size;
                check(mediaBytes<=BACKUP_LIMITS.fileBytes,'Stored media exceeds backup limit','limit');
                parts.push(part);
              }
              check(blob.type===metadata.descriptor?.type && blob.size===metadata.descriptor?.bytes &&
                poster?.type===metadata.descriptor?.posterType && poster?.size===metadata.descriptor?.posterBytes,'Stored media does not match its descriptor');
              value=metadata;
            }
            if (name==='exerciseIntents' && value?.source===undefined && Object.hasOwn(value ?? {},'source')) {
              // This is the one intentional undefined property in v4; decoder restores it.
              const {source,...receipt}=value;
              value=receipt;
            }
            let nodes=0, units=0;
            const seen=new Set();
            function addText(text) {
              units+=text.length;
              check(bytes+units<=BACKUP_LIMITS.manifestBytes,'Stored text exceeds limit','limit');
            }
            function jsonOnly(item,depth=0) {
              check(++nodes<=100000 && depth<=25,'Stored record exceeds structural limits','limit');
              if (item===null || typeof item==='boolean') return;
              if (typeof item==='string') {addText(item); return;}
              if (typeof item==='number') {check(Number.isFinite(item) && !Object.is(item,-0),'Unsupported stored number'); return;}
              check(item && (Array.isArray(item) || Object.getPrototypeOf(item)===Object.prototype) && !seen.has(item),'Unsupported stored value');
              seen.add(item);
              if (Array.isArray(item)) {
                check(item.length<=100000 && Object.keys(item).length===item.length,'Unsupported stored array');
                for (const child of item) jsonOnly(child,depth+1);
              } else for (const [key,child] of Object.entries(item)) {addText(key); jsonOnly(child,depth+1);}
              seen.delete(item);
            }
            const pair=[row.primaryKey,value];
            jsonOnly(pair);
            bytes+=encoder.encode(JSON.stringify(pair)).length+1;
            check(bytes<=BACKUP_LIMITS.manifestBytes,'Stored metadata exceeds backup limit','limit');
            stores[name].push(pair);
            row.continue();
          } catch (error) {
            failure=error;
            try {tx.abort();} catch { /* An external abort may already be in progress. */ }
          }
        };
      }
    });
    return {stores,parts};
  } finally { db.close(); }
}

export async function createBackup({signal}={}) {
  try {
    const {stores,parts}=await snapshot(signal);
    const manifest=encoder.encode(JSON.stringify({createdAt:Date.now(),stores}));
    check(manifest.length<=BACKUP_LIMITS.manifestBytes,'Manifest exceeds size limit','limit');
    const body=new Blob([manifest,...parts]);
    check(headerSize+body.size<=BACKUP_LIMITS.fileBytes,'Backup exceeds file size limit','limit');
    const head=new Uint8Array(headerSize);
    head.set(encoder.encode(magic)); head[8]=1;
    new DataView(head.buffer).setUint32(9,manifest.length);
    head.set(await hash(await read(body,signal)),13);
    const file=new Blob([head,body],{type:'application/octet-stream'});
    const {summary}=await validateBackup(file,{signal});
    return Object.freeze({file,summary});
  } catch (cause) {
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('unreadable','Could not create a complete backup',cause);
  }
}
