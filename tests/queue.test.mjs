import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession, savedSetId, transition} from '../workout.mjs';

const fixture = () => newSession('test', 1, [
  {exerciseId:'press', exercise:'Press', targets:[[80,8],[75,10]]},
  {exerciseId:'press', exercise:'Press', targets:[[60,12]]}
]);

test('swapping duplicate movements preserves their set identities and the cursor', () => {
  const ready = fixture();
  const [first, other] = ready.lineup;
  assert.notEqual(first.id, other.id);
  assert.notEqual(first.slots[0].id, other.slots[0].id);
  const moved = transition(ready,'move',2,{id:first.id,direction:1});
  assert.deepEqual(moved.order,[other.id,first.id]);
  assert.deepEqual(ready.order,[first.id,other.id]);
  assert.equal(moved.setId,first.slots[0].id);
  assert.equal(moved.revision,1);
});

test('a rest change never changes the timestamp or committed-set identity', () => {
  const ready = fixture();
  const active = transition(ready,'start',2);
  assert.throws(()=>transition(active,'skip-set',3));
  const confirm = transition(active,'end',3);
  assert.throws(()=>transition(confirm,'select',4,{id:ready.lineup[1].slots[0].id}));
  const rest = transition(confirm,'commit',4);
  const other = ready.lineup[1].slots[0].id;
  const selected = transition(rest,'select',5,{id:other});
  assert.equal(selected.phase,'rest');
  assert.equal(selected.saved,4);
  assert.equal(savedSetId(selected),ready.setId);
  assert.equal(selected.setId,other);
  const next = transition(selected,'stop',6);
  assert.equal(next.phase,'ready');
  assert.equal(next.setId,other);
});

test('an all-skipped session can be reviewed, reopen exactly one set, and finish without actuals', () => {
  const ready = fixture();
  const second = transition(ready,'skip-exercise',2);
  const review = transition(second,'skip-set',3);
  assert.equal(review.phase,'finish');
  assert.equal(review.setId,null);
  assert.equal(savedSetId(review),undefined);
  assert.deepEqual(Object.values(review.marks),['skipped','skipped','skipped']);
  const reopened = transition(review,'select',4,{id:ready.setId});
  assert.equal(reopened.phase,'ready');
  assert.deepEqual(Object.values(reopened.marks),['skipped','skipped']);
  const completed = transition(review,'finish',5);
  assert.deepEqual(completed.marks,review.marks);
  assert.throws(()=>transition(completed,'select',6,{id:ready.setId}));
});