import test from 'node:test';
import assert from 'node:assert/strict';
import {previewSubcontractHold,releaseAmountCents} from '../src/lib/subcontract-retainage.mjs';

const allocation=(id,totalCents,lines)=>({allocationId:id,totalCents,lines});
const line=(category,baseCents,discountCents)=>({category,baseCents,discountCents});

test('release input permits partial and exact final releases and preserves cent precision',()=>{
  assert.equal(releaseAmountCents('0.01','545'),'1');
  assert.equal(releaseAmountCents('5.45','545'),'545');
  assert.equal(releaseAmountCents('90071992547409.95','9007199254740995'),'9007199254740995');
  for (const amount of ['5.46','0','-1','.001','']) assert.throws(()=>releaseAmountCents(amount,'545'));
});

test('the preview uses selected subcontract base less discount and rounds the bill once',()=>{
  const rows=[
    allocation('A','200',[line('subcontract','15','10'),line('material','10','0')]),
    allocation('B','30',[line('subcontract','5','0')]),
    allocation('C','30',[line('subcontract','5','0')]),
  ];
  assert.deepEqual(previewSubcontractHold(rows,['A','B'],1000),{
    grossCents:'230',eligibleCents:'10',heldCents:'1',payableNowCents:'229',
  });
});

test('a negative overall subcontract basis produces no hold and cent precision is exact',()=>{
  const rows=[allocation('A','9007199254740995',[line('subcontract','1','6'),line('subcontract','4','0')])];
  assert.deepEqual(previewSubcontractHold(rows,['A'],10000),{
    grossCents:'9007199254740995',eligibleCents:'0',heldCents:'0',payableNowCents:'9007199254740995',
  });
});

test('empty, unresolved or invalid selections never preview a partial bill',()=>{
  const rows=[allocation('A','2500',[line('subcontract','2000','0')])];
  for(const ids of [[],['A','missing']]) assert.equal(previewSubcontractHold(rows,ids,1000),null);
  for(const rate of [null,0,10001,2.5]) assert.equal(previewSubcontractHold(rows,['A'],rate),null);
});
