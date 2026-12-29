import assert from 'node:assert/strict';
import test from 'node:test';
import {validateGymDraft} from '../save.mjs';

test('gym drafts trim manual fields and preserve valid optional coordinates', () => {
  assert.deepEqual(validateGymDraft({name:' Foundry '}), {name:'Foundry',address:'',point:null});
  assert.deepEqual(validateGymDraft({name:' Foundry ',address:'  2 Main St ',point:{latitude:-90,longitude:180,accuracy:0}}),
    {name:'Foundry',address:'2 Main St',point:{latitude:-90,longitude:180,accuracy:0}});
});

test('gym drafts reject blank names and malformed or out-of-range fixes', () => {
  assert.throws(() => validateGymDraft({name:'  '}), /name/);
  assert.throws(() => validateGymDraft({name:'A',address:3}), /address/);
  for (const [latitude,longitude,accuracy] of [[91,0,1],[-91,0,1],[0,-181,1],[0,181,1],[0,0,-1],[0,0,Infinity],[NaN,0,0],['0',0,1],[0,0,undefined]]) {
    assert.throws(() => validateGymDraft({name:'A',point:{latitude,longitude,accuracy}}), /point/);
  }
});
