import assert from 'node:assert/strict';
import test from 'node:test';
import {newSession} from '../workout.mjs';
import {summarize} from '../summary.mjs';

function mixed() {
  const s = newSession('mix',1000);
  const id = s.setId;
  s.overrides = {[id]:{targetKg:75,targetReps:8}};
  s.results = {};
  const fixture = [[85,8,true,true],null,[75,8],[55,10],[55,10],[50,11],null,null,[17.5,12],[15,12]];
  s.lineup.flatMap(row=>row.slots).forEach(({id},i) => {
    const actual = fixture[i];
    s.marks[id] = actual ? 'logged' : 'skipped';
    if (actual) {
      const [kg,reps,weight=false,volume=false] = actual;
      s.results[id] = {kg,reps,total:kg*reps,weight,volume};
    }
  });
  return {...s,phase:'completed',end:2053000};
}

test('design mixed fixture produces one canonical receipt and ledger', () => {
  const s = mixed();
  const before = JSON.stringify(s);
  const vm = summarize(s);
  assert.equal(vm.status,'ready');
  assert.deepEqual(vm.totals,{kg:3320,logged:7,skipped:3,completed:2,partial:1,skippedExercises:1,weightPRs:1,volumePRs:1});
  assert.equal(vm.durationMs,2052000);
  assert.equal(summarize({...s,phase:'finish',end:undefined}).durationMs,null);
  assert.deepEqual(vm.exercises.map(x=>[x.status,x.logged,x.slots.length]),[['partial',2,3],['completed',3,3],['skipped',0,2],['completed',2,2]]);
  const [first,skip] = vm.exercises[0].slots;
  assert.deepEqual(first.planned,{kg:75,reps:8});
  assert.deepEqual(first.actual,{kg:85,reps:8,total:680,weight:true,volume:true});
  assert.equal(first.adjusted,true);
  assert.equal(skip.adjusted,false);
  assert.equal(skip.actual,null);
  assert.equal(JSON.stringify(s),before);
});

test('repeated movements stay distinct in saved order; original slot numbers and frozen PRs survive', () => {
  const s = mixed();
  s.lineup[1].exercise = s.lineup[0].exercise;
  s.lineup[1].exerciseId = s.lineup[0].exerciseId;
  s.order.reverse();
  s.lineup[0].slots.reverse();
  s.setId = 'unrelated-cursor';
  s.source = {revision:900};
  const vm = summarize(s);
  assert.deepEqual(vm.exercises.map(x=>x.id),s.order);
  assert.deepEqual(vm.exercises[3].slots.map(x=>x.number),[1,2,3]);
  assert.equal(vm.exercises[2].slots[0].actual.weight,false);
  assert.equal(vm.exercises[3].slots[0].actual.weight,true);
  assert.equal(vm.exercises[3].slots[0].adjusted,true);
});

test('all skipped is valid, but unresolved or broken joins produce no ledger', () => {
  const s = mixed();
  const id = s.setId;
  assert.deepEqual(summarize({...s,results:{}}),{status:'invalid'});
  assert.deepEqual(summarize({...s,order:[],lineup:[]}),{status:'invalid'});
  assert.deepEqual(summarize({...s,order:[...s.order.slice(0,-1),s.order[0]]}),{status:'invalid'});
  const duplicate = mixed();
  duplicate.lineup[1].slots[0].id = duplicate.setId;
  assert.deepEqual(summarize(duplicate),{status:'invalid'});
  const marks = {...s.marks};
  delete marks[id];
  assert.deepEqual(summarize({...s,marks}),{status:'invalid'});
  assert.deepEqual(summarize({...s,phase:'ready',marks}),{status:'pending'});
  const vm = summarize({...s,results:{},marks:Object.fromEntries(Object.keys(marks).concat(id).map(id=>[id,'skipped']))});
  assert.deepEqual(vm.totals,{kg:0,logged:0,skipped:10,completed:0,partial:0,skippedExercises:4,weightPRs:0,volumePRs:0});
});

test('legacy uses attached single-set actuals, leaves unknown plans unknown, and rounds per set', () => {
  const result = {kg:80.01,reps:3,total:240.02999999999997,weight:true,volume:false};
  const legacy = {id:'legacy',setId:'legacy:set',plan:{exercise:'Press',targetReps:8},phase:'completed',start:0,end:3759000,result};
  const vm = summarize(legacy);
  assert.equal(vm.durationMs,3759000);
  assert.equal(vm.totals.kg,240.03);
  assert.equal(vm.totals.weightPRs,1);
  assert.equal(vm.totals.volumePRs,0);
  assert.deepEqual(vm.exercises[0].slots[0].planned,{kg:null,reps:8});
  assert.deepEqual(summarize({...legacy,result:undefined,results:{[legacy.setId]:result}}),vm);
  assert.deepEqual(summarize({...legacy,result:undefined}),{status:'invalid'});
});
