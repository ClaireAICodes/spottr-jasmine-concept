import assert from 'node:assert/strict';
import test from 'node:test';
import {defaultTemplate, newSession, plannedSet, transition} from '../workout.mjs';
import {adjustTarget, templateOffer, decideTemplate} from '../template.mjs';

test('personal target consent patches only the addressed slot; it does not promote pending order', () => {
  const row = defaultTemplate().rows[0];
  const source = {id:'personal',origin:'personal',state:'ready',revision:1,rows:[row,
    {...row,key:'repeat',slots:[{key:'repeat-slot',targetKg:65,targetReps:9}]}]};
  const initial = newSession('personal-run',0,undefined,source);
  const moved = transition(initial,'move',1,{id:initial.order[1],direction:-1});
  assert.deepEqual(templateOffer(moved,'order'),{kind:'order',before:[row.key,'repeat'],after:['repeat',row.key]});
  assert.deepEqual(decideTemplate(moved,source,{kind:'order'},true),{stale:true});
  const slotId=initial.lineup[1].slots[0].id;
  const selected=transition(moved,'select',2,{id:slotId});
  const s = adjustTarget(selected,slotId,{kg:'75',reps:'6'});
  const offer = templateOffer(s,'ready');
  assert.equal(offer.occurrenceKey,'repeat');
  assert.equal(offer.slotKey,'repeat-slot');
  const declined = decideTemplate(s,source,offer,false);
  assert.equal(declined.template,undefined);
  assert.equal(templateOffer(declined.session,'ready').decision,'declined');
  const accepted = decideTemplate(s,source,offer,true);
  const expected = structuredClone(source);
  Object.assign(expected.rows[1].slots[0],{targetKg:75,targetReps:6});
  expected.revision=2;
  assert.deepEqual(accepted.template,expected);
  assert.deepEqual(templateOffer(accepted.session,'order'),templateOffer(moved,'order'));
  assert.deepEqual(accepted.session.lineup,initial.lineup);
  assert.deepEqual(decideTemplate(accepted.session,expected,offer,true),{stale:true});
  for (const bad of [undefined,{...source,id:'other'},{...source,origin:'demo'},{...source,state:'draft'},
    {...source,revision:2},{...source,rows:[row,{...source.rows[1],exerciseId:'other'}]},
    {...source,rows:[row,{...source.rows[1],slots:[{...source.rows[1].slots[0],key:row.slots[0].key}]}]}]) {
    const result=decideTemplate(s,bad,offer,true);
    assert.ok(result.conflict);
    assert.equal(result.template,undefined);
  }
});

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

test('order consent moves full occurrences, including skipped ones; decline cannot write the template', () => {
  const t = defaultTemplate();
  const initial = newSession('order',0,undefined,t);
  const press = initial.order[0];
  let s = transition(initial,'skip-exercise',1);
  s = transition(s,'move',2,{id:press,direction:1});
  const proposal = templateOffer(s,'order');
  const declined = decideTemplate(s,t,proposal,false);
  assert.equal(declined.template,undefined);
  assert.equal(templateOffer(declined.session,'order'),undefined);
  const accepted = decideTemplate(s,t,proposal,true);
  assert.deepEqual(accepted.template.rows.map(row=>row.key),['row','press','pull','curl']);
  assert.deepEqual(accepted.template.rows[1],t.rows[0]);
  assert.deepEqual(accepted.session.marks,s.marks);
  assert.equal(templateOffer(accepted.session,'order'),undefined);
  const moved = transition(accepted.session,'move',3,{id:press,direction:1});
  assert.deepEqual(templateOffer(moved,'order').before,['row','press','pull','curl']);
});

test('personal order fails closed on missing, changed or ambiguous source and forged permutations', () => {
  const source={...defaultTemplate(),id:'personal',origin:'personal',state:'ready',revision:1};
  const initial=newSession('personal-order',0,undefined,source);
  const moved=transition(initial,'move',1,{id:initial.order[0],direction:1});
  const offer=templateOffer(moved,'order');
  assert.deepEqual(offer.after,['row','press','pull','curl']);
  assert.deepEqual(decideTemplate(moved,source,{...offer,after:['row','press','pull','pull']},true),{stale:true});
  assert.equal(templateOffer({...moved,order:[moved.order[0],...moved.order.slice(0,-1)]},'order'),undefined);
  const ambiguous=structuredClone(source);
  ambiguous.rows[1].slots[0].key=ambiguous.rows[0].slots[0].key;
  const altered=structuredClone(source);
  altered.rows[1].slots[0].targetReps++;
  for (const [live,conflict] of [[undefined,'missing'],[ambiguous,'missing'],[altered,'changed'],
    [{...source,id:'other'},'missing'],[{...source,revision:2},'changed']]) {
    const decision=decideTemplate(moved,live,offer,true);
    assert.equal(decision.conflict,conflict);
    assert.equal(decision.template,undefined);
    assert.deepEqual(decision.session.order,moved.order);
    assert.equal(templateOffer(decision.session,'order'),undefined);
  }
});

test('a forged proposal, later revision or ambiguous mapping cannot patch a template', () => {
  const t = defaultTemplate();
  const initial = newSession('ready',0,undefined,t);
  const s = adjustTarget(initial,initial.setId,{kg:'75',reps:'8'});
  const offer = templateOffer(s,'ready');
  assert.deepEqual(decideTemplate(s,t,{...offer,slotKey:t.rows[0].slots[1].key},true),{stale:true});
  const changed = decideTemplate(s,{...t,revision:1},offer,true);
  assert.equal(changed.conflict,'changed');
  assert.equal(changed.template,undefined);
  assert.equal(templateOffer(changed.session,'ready'),undefined);
  const broken = structuredClone(t);
  broken.rows[0].slots[1].key=broken.rows[0].slots[0].key;
  assert.equal(decideTemplate(s,broken,offer,true).conflict,'missing');
  assert.equal(decideTemplate(s,undefined,offer,true).conflict,'missing');
  const legacy = newSession('legacy',0);
  assert.equal(templateOffer(adjustTarget(legacy,legacy.setId,{kg:'75',reps:'8'}),'ready'),undefined);
});

test('meeting an adjusted target may still merit a last-set Rest offer; exact matches are not writable', () => {
  const t = defaultTemplate();
  const source = {...t,rows:[{...t.rows[0],slots:[t.rows[0].slots[0]]}]};
  let s = newSession('last',0,undefined,source);
  s = adjustTarget(s,s.setId,{kg:'75',reps:'8'});
  s = transition(transition(transition(s,'start',1),'end',2),'commit',3);
  assert.equal(s.setId,null);
  const rest = {...s,result:{kg:75,reps:8}};
  assert.equal(templateOffer(rest,'rest').after.targetKg,75);
  const match = {...s,result:{kg:80,reps:8}};
  assert.equal(templateOffer(match,'rest').match,true);
  assert.deepEqual(decideTemplate(match,source,templateOffer(match,'rest'),true),{stale:true});
  assert.equal(templateOffer(transition(rest,'stop',4),'rest'),undefined);
});
