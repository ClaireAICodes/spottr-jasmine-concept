export function normalizeExerciseDraft({name,category = '',setup = ''} = {}) {
  if (typeof name !== 'string' || !name.trim()) throw new TypeError('Exercise name is required');
  if (typeof category !== 'string' || typeof setup !== 'string') throw new TypeError('Invalid exercise text');
  return {name:name.trim(),category,setup};
}

export function exerciseSearchKey(text) {
  // Fold per code point so contextual lowercasing cannot distinguish sigma forms.
  // Keep dotless i distinct; expand both forms of sharp s. Uppercase Cherokee
  // is the Unicode fold (rather than lowercase as for most other scripts).
  return Array.from(text.trim().normalize('NFKC'), char => {
    if (char === 'ı') return char;
    if (char === 'ẞ') return 'ss';
    if (/\p{Script=Cherokee}/u.test(char)) return char.toUpperCase();
    return char.toUpperCase().toLowerCase();
  }).join('').normalize('NFKC');
}

export function searchExercises(exercises,query = '') {
  const key = exerciseSearchKey(query);
  return exercises.map(exercise => ({exercise,name:exerciseSearchKey(exercise.name)}))
    .filter(({exercise,name}) => !key || name.includes(key) || exerciseSearchKey(exercise.category).includes(key))
    .sort((a,b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.exercise.bib-b.exercise.bib)
    .map(({exercise}) => exercise);
}
