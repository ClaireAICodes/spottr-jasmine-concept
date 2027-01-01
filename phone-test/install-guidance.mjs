const mode = matchMedia('(display-mode: standalone)');
let deferred, installed = false, awaiting = false, result = '';
const refresh = () => {
  const panel = document.querySelector('#install-guidance');
  if (!panel) return;
  const action = panel.querySelector('button');
  const knownInstalled = installed || mode.matches || navigator.standalone === true;
  const iosSafari = (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) &&
    /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
  const menu = 'Look for Install or Add to Home Screen in your browser menu. If neither appears, keep using Spottr in this tab.';
  const showAction = !knownInstalled && navigator.onLine && (awaiting || !!deferred);
  const message = knownInstalled ? 'Installed.' : !navigator.onLine ?
    'Reconnect for installation guidance. You can still export a local backup offline.' : awaiting ?
    'Waiting for your browser’s install choice…' : deferred ? 'Install Spottr from your browser.' :
    !isSecureContext ? 'Installation needs a secure connection. Your data remains in this browser’s storage.' :
    result ? `${result} ${menu}` : iosSafari ?
    'In Safari, tap Share → Add to Home Screen → Open as Web App (if shown) → Add.' : menu;
  const status = panel.querySelector('[role=status]');
  if (status.textContent !== message) status.textContent = message;
  // Only hand off focus when the currently focused action is going away.
  const handoff = !showAction && action === document.activeElement;
  action.hidden = !showAction;
  if (handoff) {
    status.focus({preventScroll:true});
    status.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  action.setAttribute('aria-disabled', String(awaiting));
};

addEventListener('beforeinstallprompt', event => {
  if (typeof event.prompt !== 'function') return;
  event.preventDefault();
  deferred = event;
  result = '';
  refresh();
});
addEventListener('appinstalled', () => {
  installed = true;
  deferred = undefined;
  refresh();
});
for (const event of ['online','offline','pageshow']) addEventListener(event,refresh);
mode.addEventListener('change',refresh);

export function mountInstall(panel) {
  panel.querySelector('button').onclick = async () => {
    if (awaiting || !deferred || !navigator.onLine || installed || mode.matches || navigator.standalone === true) return;
    const prompt = deferred;
    deferred = undefined;
    awaiting = true;
    refresh();
    try {
      const choice = await prompt.prompt() ?? await prompt.userChoice;
      result = choice?.outcome === 'accepted' ? 'Install request accepted; installation isn’t confirmed yet.' : 'Install not confirmed.';
    } catch { result = 'The browser prompt was unavailable.'; }
    finally { awaiting = false; refresh(); }
  };
  refresh();
}
