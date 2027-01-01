const origin='https://claireaicodes.github.io';
const path='/spottr-jasmine-concept/phone-test/';
// For a future coordinated shell release: this controls new Restore only.
// Startup recovery must continue through openWorkoutStore regardless.
const admitNewRestore=true;
export const restoreScope=new URL('.',import.meta.url).href===origin+path;
export function restoreLocation() {
  return admitNewRestore && restoreScope && location.origin===origin && location.pathname===path && !location.search;
}

export async function restoreCapability(store,presence) {
  if(!restoreLocation() || !presence || !store?.ownsShell() || !isSecureContext || window!==window.top ||
    !navigator.locks?.request || !crypto.subtle || !indexedDB?.databases || !crypto.randomUUID) return false;
  try {
    const granted=await navigator.locks.request('spottr-workout:restore-capability',
      {mode:'exclusive',ifAvailable:true},lock=>lock!==null);
    return granted && await store.checkRestoreStorage() && store.ownsShell();
  } catch(error) {
    if(error?.code==='unknown') throw error; // Known pending is a recovery hold, not limited capability.
    return false;
  }
}
