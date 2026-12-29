import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeExerciseDraft,searchExercises} from '../exercise.mjs';

test('drafts trim only the name, keep full display text, and allow only editable fields', () => {
  assert.deepEqual(normalizeExerciseDraft({name:'  Ｃafé  ',category:' Pull ',setup:' first\nsecond\n',origin:'imported'}),
    {name:'Ｃafé',category:' Pull ',setup:' first\nsecond\n'});
  assert.deepEqual(normalizeExerciseDraft({name:'Row'}),{name:'Row',category:'',setup:''});
  for (const draft of [null,{}, {name:'  '},{name:3},{name:'Row',category:null},{name:'Row',setup:[]}]) {
    assert.throws(() => normalizeExerciseDraft(draft),TypeError);
  }
});

test('Unicode name/category substring search keeps equal names and does not mutate its input', () => {
  const rows = Object.freeze([
    {id:'late',bib:5,name:'Straẞe',category:''},
    {id:'a',bib:3,name:'Ｃafé',category:'下半身'},
    {id:'first',bib:1,name:'Straẞe',category:''},
    {id:'greek',bib:6,name:'ΟΣ',category:''},
    {id:'dotless',bib:8,name:'ı',category:''},
    {id:'hidden',bib:9,name:'Row',category:'',setup:'Straße'}
  ].map(Object.freeze));
  const ids = query => searchExercises(rows,query).map(row => row.id);
  assert.deepEqual(ids('  STRASSE '),['first','late']);
  assert.deepEqual(ids('cafe\u0301'),['a']);
  assert.deepEqual(ids('半身'),['a']);
  assert.deepEqual(ids('ος'),['greek']);
  assert.deepEqual(ids('I'),[]);
  assert.deepEqual(ids(' '),['a','hidden','first','late','dotless','greek']);
  assert.equal(rows[0].id,'late');
});
