import {displayLb} from './weight-entry.mjs';

export const displayWeight = (kg,unit) => unit==='lb'?displayLb(kg):String(kg);
const groupedWeight = new Intl.NumberFormat('en-GB',{maximumFractionDigits:2});
const weightText = (kg,unit,grouped) => {
  const value = displayWeight(kg,unit);
  return `${grouped?groupedWeight.format(Number(value)):value} ${unit}`;
};

// Paint canonical kg immediately; localize just the text, not the controls.
export function weightMarkup(kg,{grouped=false}={}) {
  if (!Number.isFinite(kg)) return '—';
  return `<span data-weight-kg="${kg}"${grouped?' data-weight-grouped':''}>${weightText(kg,'kg',grouped)}</span>`;
}

export function paintWeightUnit(scope,unit) {
  if (!scope.isConnected) return;
  const shown = unit==='lb'?'lb':'kg';
  for (const weight of scope.querySelectorAll('[data-weight-kg]')) {
    weight.textContent=weightText(Number(weight.dataset.weightKg),shown,weight.hasAttribute('data-weight-grouped'));
  }
}