import assert from 'node:assert/strict';
import test from 'node:test';
import {assessAllocations,mappingInputs,validSources} from '../src/lib/commercial-carry.mjs';

const source=[{key:'ROOF',acceptedCents:'2300',installedCents:'1000',storedCents:'1300'}];
const target=[{key:'WEST',scheduledCents:'1300'},{key:'EAST',scheduledCents:'1000'}];
const allocation=(toKey,amount,storage)=>({fromKey:'ROOF',toKey,amount,storage});

test('a split preserves both balances and shows the combined amount assigned to each new line',()=>{
  const check=assessAllocations(source,target,[allocation('WEST','','13.00'),allocation('EAST','10.00','')]);
  assert.equal(check.issue,'');
  assert.deepEqual(check.mappings,[
    {fromKey:'ROOF',toKey:'WEST',amountCents:'1300',storedCents:'1300'},
    {fromKey:'ROOF',toKey:'EAST',amountCents:'1000',storedCents:'0'}
  ]);
  assert.deepEqual(check.received.get('WEST'),{installed:0n,stored:1300n});
  assert.deepEqual(assessAllocations(source,target,check.mappings.map(mappingInputs)).mappings,check.mappings);
});

test('preserving the gross alone cannot turn stored materials into installed work',()=>{
  const check=assessAllocations(source,target,[allocation('WEST','1.00','12.00'),allocation('EAST','10.00','')]);
  assert.match(check.issue,/of installed work from ROOF/);
  const over=assessAllocations(source,target,[allocation('WEST','10.00','13.00')]);
  assert.match(over.issue,/exceed the revised value for WEST/);
});

test('legacy accepted amounts are fully installed and invalid stored data is rejected',()=>{
  const old=[{key:'OLD',acceptedCents:'9007199254740993'}];
  assert.ok(validSources(old));
  const mapping={fromKey:'OLD',toKey:'NEW',amountCents:'9007199254740993'};
  const mapped=assessAllocations(old,[{key:'NEW',scheduledCents:mapping.amountCents}],[mappingInputs(mapping)]);
  assert.deepEqual(mapped.mappings,[mapping]);
  assert.equal(mapped.issue,'');
  assert.equal(validSources([{acceptedCents:'10',storedCents:'5'}]),false);
  assert.equal(validSources([{acceptedCents:'10',installedCents:'5',storedCents:'10'}]),false);
  assert.equal(mappingInputs({...mapping,amountCents:'3',storedCents:'4'}),null);
});
