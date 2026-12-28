import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession, transition} from '../workout.mjs';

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