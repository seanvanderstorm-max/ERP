import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationCommand,collectionObservationRead} from '../src/claim-collections/service.js';

test('collection reads and replay reject tampered retained receipt shape',async()=>{
 const db=await setupDatabase();try{
  const grants=[...operatingGrants,...optionalOperatingGrants];
  const member=await provisionMembership(db.owner,{issuer:'https://receipt-shape.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'test',reason:'Synthetic receipt shape'});
  const ctx={...tenantAWriter,subject:member.id,grants};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'receipt-c',payload:{displayName:'Synthetic'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'receipt-p',payload:{customerId:customer.id,addressLine1:'1 Test',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'receipt-j',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'RECEIPT-SHAPE',name:'Synthetic'}})).result.record;
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic',claimReference:'SYN',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}},'receipt-claim')).result.record;
  const data={title:'Reported check',category:'held_funds',status:'waiting',partyRole:'payer',partyName:'Synthetic',amountCents:'100',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'',notes:''};
  const input={claimId:claim.id,claimRevision:claim.revision,data},first=await collectionObservationCommand(db.pool,ctx,'create',input,'receipt-shape');
  const original={record:first.result.record,versionId:first.result.versionId},recordId=first.result.record.id;
  for(const altered of [{...original,extra:'must-not-be-returned'},{record:original.record,versionId:'not-a-uuid'},{record:original.record}]){
   await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.claim_collection_observation_command SET response=$3 WHERE subject=$1 AND key=$2',[ctx.subject,'receipt-shape',altered]));
   await assert.rejects(collectionObservationCommand(db.pool,ctx,'create',input,'receipt-shape'),{code:'COLLECTION_OBSERVATION_INTEGRITY'});
   await assert.rejects(collectionObservationRead(db.pool,ctx,'get',{id:recordId}),{code:'COLLECTION_OBSERVATION_INTEGRITY'});
  }
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.claim_collection_observation_command SET response=$3 WHERE subject=$1 AND key=$2',[ctx.subject,'receipt-shape',original]));
  assert.deepEqual((await collectionObservationCommand(db.pool,ctx,'create',input,'receipt-shape')).result,first.result);
 }finally{await db.close();}
});
