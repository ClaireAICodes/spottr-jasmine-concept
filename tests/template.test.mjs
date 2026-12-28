import assert from 'node:assert/strict';
import test from 'node:test';
import {defaultTemplate, newSession, plannedSet, transition} from '../workout.mjs';
import {adjustTarget, templateOffer, decideTemplate} from '../template.mjs';

test('today’s target is independent, and a post-log update follows the saved slot, not the cursor', () => {
  const template = defaultTemplate();
  const initial = newSession('workout',0,undefined,template);
  const first = initial.setId;
  let s = adjustTarget(initial,first,{kg:'75',reps:'8'});
  assert.equal(plannedSet(s).targetKg,75);
  assert.equal(s.lineup[0].slots[0].targetKg,80);
  assert.equal(templateOffer(s,'ready').after.targetKg,75);
  s = transition(transition(s,'start',1),'end',2);
  assert.deepEqual(s.draft,{kg:'75',reps:'8'});
  s = {...transition(s,'commit',3),result:{kg:85,reps:8,weight:true}};
  assert.notEqual(s.setId,first);
  const offer = templateOffer(s,'rest');
  assert.equal(offer.slotId,first);
  const saved = decideTemplate(s,template,offer,true);
  assert.equal(saved.template.rows[0].slots[0].targetKg,85);
  assert.equal(saved.template.rows[0].slots[1].targetKg,80);
  assert.equal(plannedSet(saved.session,first).targetKg,75);
  assert.equal(saved.session.saved,3);
});
