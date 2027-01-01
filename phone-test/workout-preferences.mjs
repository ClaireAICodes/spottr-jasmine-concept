export const workoutPreferenceDefaults = Object.freeze({
  weightUnit: 'kg',
  overloadCues: false,
  restMinuteMarks: false,
});

export const isWorkoutPreference = field => Object.hasOwn(workoutPreferenceDefaults,field);

export function validWorkoutPreference(field,value) {
  if (!isWorkoutPreference(field)) return false;
  return field === 'weightUnit' ? value === 'kg' || value === 'lb' : typeof value === 'boolean';
}
