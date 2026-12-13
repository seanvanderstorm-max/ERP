import test from 'node:test';
import assert from 'node:assert/strict';
import {firstJobSetup} from '../src/lib/first-job-setup.mjs';

const grants=['customers','properties','jobs'].flatMap(type=>[type+':read',type+':create']);
const ctx={tenantId:'tenant',entityId:'company',branchIds:['north','south'],grants};
const scope={branches:[{id:'north'}]},customer={id:'customer'},property={id:'site',customerId:customer.id};
const job={id:'job',branchId:'north',customerId:customer.id,propertyId:property.id,state:'draft'};
const empty={customers:[],properties:[],jobs:[]};
const full={customers:[customer],properties:[property],jobs:[job]};
const setup=(data,selection={},overrides={})=>firstJobSetup({ctx,scope,data,selection,...overrides});

test('a fresh company uses the existing customer, property and job in order',()=>{
  assert.equal(setup(empty).action,'create_customer');
  assert.equal(setup({...empty,customers:[customer]}).action,'create_property');
  const ready=setup({...full,jobs:[]});
  assert.equal(ready.action,'create_job');
  assert.deepEqual([ready.customer,ready.property,ready.branch.id,ready.hasActiveJob],[customer,property,'north',false]);
  assert.equal(setup(full).action,'open_job');
  assert.deepEqual(setup(full).job,job);
  assert.equal(setup(full).hasActiveJob,true);
});

test('missing access and unloaded lists never masquerade as an empty workspace',()=>{
  const restricted=setup(full,{}, {ctx:{...ctx,grants:grants.filter(g=>g!=='customers:read')}});
  assert.deepEqual([restricted.action,restricted.reason,restricted.resource,restricted.hasActiveJob],['blocked','read_access','customers',null]);
  assert.deepEqual([restricted.customers,restricted.properties,restricted.jobs],[[],[],[]]);
  const loading=setup({customers:[],properties:[]});
  assert.deepEqual([loading.reason,loading.resource,loading.hasActiveJob],['data_unavailable','jobs',null]);
  assert.equal(setup(empty,{},{scope:null}).reason,'data_unavailable');
  const noBranch=setup(empty,{},{scope:{branches:[{id:'unassigned'},{id:'north',disabledAt:'yesterday'}]}});
  assert.deepEqual([noBranch.action,noBranch.reason,noBranch.branches],['blocked','no_branch',[]]);
});

test('read-only users can open valid jobs and see why they cannot create missing records',()=>{
  const options={ctx:{...ctx,grants:grants.filter(g=>g.endsWith(':read'))}};
  for(const [data,resource] of [[empty,'customers'],[{...empty,customers:[customer]},'properties'],[{...full,jobs:[]},'jobs']]){
    const state=setup(data,{},options);
    assert.deepEqual([state.action,state.resource,state.reason],['blocked',resource,'create_access']);
  }
  assert.equal(setup(full,{},options).action,'open_job');
});

test('records from other scopes, disabled relations, archived jobs and mismatched identities are excluded',()=>{
  const state=setup({
    customers:[customer,{id:'disabled',disabledAt:'yesterday'},{id:'foreign',entityId:'other'}],
    properties:[property,{id:'inactive',customerId:'disabled'},{id:'foreign-site',customerId:customer.id,tenantId:'other'}],
    jobs:[{...job,state:'archived'},{...job,branchId:'outside'},{...job,customerId:'wrong'},{...job,propertyId:'inactive'}]
  });
  assert.deepEqual([state.hasActiveJob,state.action,state.customers,state.properties,state.jobs],[false,'create_job',[customer],[property],[]]);
});

test('ambiguous relationships require choices, and a selected job or property can establish its parents',()=>{
  const alternate={id:'alternate',customerId:'another'};
  const second={...job,id:'job2',customerId:'another',propertyId:'alternate',branchId:'south'};
  const data={customers:[{id:'another'},customer],properties:[alternate,property],jobs:[second,job]};
  const options={scope:{branches:[{id:'south'},{id:'north'}]}};
  assert.equal(setup(data,{},options).action,'select_customer');
  const selected=setup(data,{propertyId:property.id},options);
  assert.deepEqual([selected.customer,selected.property,selected.job],[customer,property,job]);
  const fromJob=setup(data,{jobId:second.id},options);
  assert.deepEqual([fromJob.customer.id,fromJob.property,fromJob.branch.id,fromJob.job],['another',alternate,'south',second]);
  const conflict=setup(data,{customerId:customer.id,propertyId:alternate.id},options);
  assert.deepEqual([conflict.action,conflict.customer,conflict.property,conflict.properties],['select_property',customer,null,[property]]);
  assert.equal(setup(data,{customerId:'removed'},options).action,'select_customer');
});

test('choosing a property, branch or job never silently takes the first ambiguous row',()=>{
  const twoSites={...full,properties:[property,{id:'second-site',customerId:customer.id}]};
  assert.equal(setup(twoSites).action,'select_property');
  const multi={scope:{branches:[{id:'south'},{id:'north'}]}};
  const data={...full,jobs:[job,{...job,id:'job-south',branchId:'south'}]};
  assert.equal(setup(data,{},multi).action,'select_job');
  assert.equal(setup(data,{branchId:'SOUTH'},multi).job.id,'job-south');
  assert.equal(setup({...full,jobs:[]},{},multi).action,'select_branch');
  assert.equal(setup({...full,jobs:[]},{branchId:'south'},multi).action,'create_job');
  assert.equal(setup(data,{branchId:'unassigned'},multi).action,'select_branch');
});
