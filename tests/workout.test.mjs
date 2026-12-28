import test from 'node:test';
import assert from 'node:assert/strict';
import {validate, records, newSession, transition} from '../workout.mjs';

const set = (id, kg, reps, exerciseId = 'press', status = 'completed') => ({id, exerciseId, status, weightUnits: Math.round(kg * 100), reps});
const prior = [set('heavy', 80, 6), set('volume', 64, 10), set('different', 100, 10, 'row'), set('skip', 100, 10, 'press', 'skipped')];
for (const [name, kg, reps, expected, history] of [
  ['weight only', 85, 7, [true, false], prior], ['volume only', 75, 9, [false, true], prior],
  ['both', 82.5, 9, [true, true], prior], ['ties and current excluded', 80, 8, [false, false], [...prior, set('next', 100, 15)]],
  ['first performance', 85, 9, [false, false], []], ['small decimal tie', .3, 3, [true, false], [set('previous', .1, 9)]]
]) test(name, () => {
  const {weight, volume} = records(set('next', kg, reps), history);
  assert.deepEqual([weight, volume], expected);
});
test('actuals accept decimal comma and reject invalid inputs', () => {
  assert.deepEqual(validate({kg:'82,50', reps:'9'}), {weightUnits:8250, reps:9});
  for (const kg of ['', '0', '-2', '1e2', 'Infinity', '1.234', '1000']) assert.equal(validate({kg,reps:'9'}).invalid, 'kg');
  for (const reps of ['', '0', '-2', '9.5', '1000']) assert.equal(validate({kg:'80',reps}).invalid, 'reps');
});
test('session restores draft and original lift epoch; cannot skip lifecycle states', () => {
  const ready = newSession('example', 10);
  assert.throws(() => transition(ready,'stop',15));
  const active = transition(ready,'start',20);
  const confirm = transition(active,'end',30);
  assert.deepEqual(confirm.draft,{kg:'80', reps:'8'});
  const back = transition({...confirm,draft:{kg:'81',reps:'7'}},'cancel',40);
  const again = transition(back,'end',50);
  assert.deepEqual([again.started,again.ended,again.draft], [20,50,{kg:'81', reps:'7'}]);
  assert.throws(() => transition(again,'stop',60));
});
