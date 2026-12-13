import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPriorities} from '../src/reviewPriority.mjs';

const groups=[['increased','Increased'],['selected_only','Selected only'],['decreased','Decreased']];
const row=(contribution,n=1)=>({n,contribution});
test('rank the largest positive group even when other groups offset it',()=>{
  const values={all:row(-70),increased:row(10),selected_only:row(20),decreased:row(-100)};
  assert.deepEqual(reviewPriorities(groups,values),[groups[1]]);
});
test('retain all tied groups in display order',()=>{
  assert.deepEqual(reviewPriorities(groups,{increased:row(10),selected_only:row(10)}),groups.slice(0,2));
});
test('empty, unobserved, unchanged and improving groups get no priority',()=>{
  assert.deepEqual(reviewPriorities(groups,{}),[]);
  assert.deepEqual(reviewPriorities(groups,{increased:row(15,0),selected_only:row(0),decreased:row(-5)}),[]);
});
