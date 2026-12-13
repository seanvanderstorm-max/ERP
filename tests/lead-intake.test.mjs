import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leadIntakeOptions} from '../src/lib/lead-intake.mjs';

const grants=['leads:create','customers:read','customers:create','properties:read','properties:create'];
const ctx={tenantId:'tenant',entityId:'entity',branchIds:['north','south'],grants};
const scope={branches:[{id:'north'},{id:'south'},{id:'other'}]};
const owners=[{id:'owner',branchIds:['north','other']}];
const records={customers:[],properties:[]};

test('an empty lead intake permits creating the customer and property with no jobs or job grants',()=>{
  const result=leadIntakeOptions(ctx,scope,records,owners);
  assert.equal(result.blocked,'');
  assert.equal(result.addCustomer,true);
  assert.equal(result.addProperty,true);
  assert.deepEqual(result.branches,[{id:'north'}]);
  assert.ok(leadIntakeOptions(ctx,scope,records,[]).blocked);
});

test('existing pairs work with read-only catalog access and cannot use disabled or out-of-scope records',()=>{
  const reader={...ctx,grants:['leads:create','customers:read','properties:read']};
  const data={customers:[{id:'a'},{id:'b',disabledAt:'2026-01-05'},{id:'c',entityId:'elsewhere'}],
    properties:[{id:'one',customerId:'a'},{id:'two',customerId:'b'},{id:'three',customerId:'a',tenantId:'elsewhere'}]};
  const result=leadIntakeOptions(reader,scope,data,owners);
  assert.equal(result.blocked,'');
  assert.equal(result.addCustomer,false);
  assert.equal(result.addProperty,false);
  assert.deepEqual(result.customers,[data.customers[0]]);
  assert.deepEqual(result.properties,[data.properties[0]]);
  assert.ok(leadIntakeOptions(reader,scope,records,owners).blocked);
  assert.ok(leadIntakeOptions(reader,scope,{...data,properties:[]},owners).blocked);
  assert.ok(leadIntakeOptions({...reader,grants:['customers:read','properties:read']},scope,data,owners).blocked);
});
