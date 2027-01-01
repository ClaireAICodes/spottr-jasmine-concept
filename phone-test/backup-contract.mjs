export const BACKUP_LIMITS = Object.freeze({fileBytes:32*1024*1024, manifestBytes:4*1024*1024, records:20000});
export const BACKUP_STORES = Object.freeze(['meta','sessions','sets','gyms','gymSelection','exercises','exerciseIntents','mediaAssets']);

export class BackupError extends Error {
  constructor(code, message, cause) { super(message,{cause}); this.name='BackupError'; this.code=code; }
}
export function check(ok, message, code='invalid') { if (!ok) throw new BackupError(code,message); }
export function abortCheck(signal) { check(!signal?.aborted,'Backup operation cancelled','cancelled'); }
