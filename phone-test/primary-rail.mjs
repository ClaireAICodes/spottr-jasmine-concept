const icons = {
  Home:'M3 10L12 2l9 8v11h-6v-7H9v7H3Z',
  Exercises:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
  Workouts:'M4 5h16v16H4z M9 3h6v4H9z M8 12h8M8 16h5',
  History:'M4 9a9 9 0 1 1 0 7M3 4v6h6M12 7v6l4 2',
  Settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z'
};
export const primaryTabs = Object.keys(icons).map(label=>label.toLowerCase());
export const icon = path => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
export function primaryRail(current,open) {
  const nav=document.querySelector('.primary-rail');
  nav.hidden=!current;
  nav.innerHTML=current ? Object.entries(icons).map(([label,path])=>{
    const tab=label.toLowerCase();
    return `<button id="rail-${tab}" data-tab="${tab}"${current===tab?' aria-current="page"':''}>${icon(path)}${label}</button>`;
  }).join('') : '';
  nav.onclick=event=>{
    const button=event.target.closest('[data-tab]');
    if (button) open(button.dataset.tab);
  };
}
