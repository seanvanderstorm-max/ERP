import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {groupReportingFixture} from '../../dist/tests/helpers/group-reporting-fixture.js';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';
import {base,choose,period,invitation,sourceScope} from './group-reporting-driver.mjs';

export const row=(code,label,debitCents='0',creditCents='0')=>({code,label,debitCents,creditCents});
export const sourceRows=[row('1000','Operating bank','725000'),row('3000','Opening equity','0','725000')];
export async function proofFor(db,ctx,rows=sourceRows){
  const create=async(kind,payload)=>(await createRecord(db.pool,ctx,{kind,key:randomUUID(),payload})).result.record;
  const customer=await create('customers',{displayName:'Synthetic trial balance workpaper'});
  const property=await create('properties',{customerId:customer.id,addressLine1:'1181 Synthetic Way',city:'Fort Worth',stateCode:'TX',postalCode:'76102'});
  const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0],number:'GROUP-'+randomUUID().slice(0,8),name:'March reporting evidence'});
  const bytes=Buffer.from('account,label,debits_cents,credits_cents\n'+rows.map(r=>[r.code,r.label,r.debitCents,r.creditCents].join(',')).join('\n')+'\n');
  const doc=(await uploadDocument(db.pool,ctx,{jobId:job.id,key:randomUUID(),filename:'march-usd-balance.csv',mediaType:'text/csv',bytes},{scanner:receiptScanner})).result;
  return {jobId:job.id,documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256};
}
export const account={code:'1000',label:'Operating bank',classification:'asset',reason:'Group cash asset available for operations.'};
export const calendar={basis:'accrual',periodLabel:'March 2026',reason:'Source and parent both close in USD on March 31.'};
export const balance=evidence=>({legalName:invitation.legalName,sourcePeriodStart:period.periodStart,asOfOn:period.periodEnd,basis:'accrual',
  sourceReference:'March QuickBooks testing TB',evidenceKind:'private_document',evidence,rows:sourceRows,reason:'Trial balance verified against the original dated synthetic CSV.'});

export async function firstSteps(f,through='A'){
  const state={group:await f.saveGroup('create_group',period)};
  if(through==='A')return state;
  state.group=await f.saveGroup('invite_entity',invitation,state.group);
  if(through==='B')return state;
  const inbox=(await f.get(base+'/inbox','source')).json().items;
  const message=inbox.find(i=>i.fromWorkbookId===state.group.workbookId);
  assert.ok(message);
  state.source=await f.saveGroup('accept_group_invitation',{invitation:{id:message.id,sha256:message.sha256},reason:'The invited subsidiary accepts March.'},null,'source');
  if(through==='C')return state;
  state.group=await f.saveGroup('set_reporting_calendar',calendar,state.group);
  if(through==='D')return state;
  state.group=await f.saveGroup('define_group_account',account,state.group);
  return state;
}
export async function onFirst({db,login},through,entity,run,prepare){
  const f=await groupReportingFixture(db);
  try{
    const state=await firstSteps(f,through),extra=prepare?await prepare(f,state):{};
    const team=await login('operator',entity==='source'?{scope:sourceScope}:{});
    await choose(team,state[entity].workbookId);
    return await run({f,state,team,extra,db,login});
  }finally{await f.close();}
}
