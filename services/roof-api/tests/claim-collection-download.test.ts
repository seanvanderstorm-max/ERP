import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationCommand} from '../src/claim-collections/service.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';

test('single-claim download verifies and minimizes the exact bytes captured, then rechecks authority',async()=>{
 const db=await setupDatabase();
 const grants=[...operatingGrants,...optionalOperatingGrants];
 const member=async(ctx:typeof tenantAWriter,subject:string)=>provisionMembership(db.owner,{
  issuer:'https://download-test.invalid',subject,operator:'test',reason:'Synthetic claim download',grants,
  tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:[...ctx.branchIds]});
 const current={...tenantAWriter,subject:(await member(tenantAWriter,'exporter')).id,grants};
 const other={...tenantBWriter,subject:(await member(tenantBWriter,'foreign')).id,grants};
 let checks=0,revokeBeforeDelivery=false;
 const app=createApp({pool:db.pool,authenticate:async token=>{
  if(token==='foreign')return other;
  if(token==='unauthorized')return {...current,grants:grants.filter(g=>g!=='claim-collections:export')};
  if(token==='revoked'&&++checks===2&&revokeBeforeDelivery)
   await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:export') WHERE id=$1",[current.subject]);
  return current;
 }});
 const path=(id:string)=>'/v1/claims/'+id+'/collection-observation-export';
 const download=(id:string,authorization='exporter')=>app.inject({method:'POST',url:path(id),headers:{authorization},payload:{}});
 const claimData={carrier:'SYNTHETIC-PRIVATE-CARRIER',claimReference:'SYNTHETIC-PRIVATE-CLAIM',lossDate:'2025-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
 const data={title:'Reported payment',category:'other',status:'waiting',partyRole:'payer',partyName:'Synthetic payer',amountCents:'100',fundsStage:'deposit_reported',observedDate:'2025-01-03',followUpDate:'',notes:'Unverified'};
 const ledger=()=>withScope(db.owner,current,async c=>(await c.query('SELECT * FROM roof_ops.claim_collection_export_audit ORDER BY captured_at')).rows);
 try {
  assert.equal((await app.inject('/ready')).statusCode,200);
  const customer=(await createRecord(db.pool,current,{kind:'customers',key:'download-customer',payload:{displayName:'Synthetic customer'}})).result.record;
  const property=(await createRecord(db.pool,current,{kind:'properties',key:'download-property',payload:{customerId:customer.id,addressLine1:'1 Sample',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,current,{kind:'jobs',key:'download-job',payload:{customerId:customer.id,propertyId:property.id,branchId:current.branchIds[0],number:'DL-1',name:'Synthetic job'}})).result.record;
  const newClaim=async(key:string)=>(await claimCommand(db.pool,current,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},key)).result.record;
  const claim=await newClaim('download-claim-a'),unrelated=await newClaim('download-claim-b');
  const early=await download(claim.id);
  assert.equal(early.statusCode,200,early.body);assert.equal(early.headers['x-export-record-count'],'0');
  assert.equal(early.body.trim().split('\n').length,1,'empty claims have metadata only');
  const first=(await collectionObservationCommand(db.pool,current,'create',{claimId:claim.id,claimRevision:claim.revision,data},'PRIVATE-DOWNLOAD-KEY')).result.record;
  await collectionObservationCommand(db.pool,current,'update',{data:{...data,notes:'Confirmed wording change'}},'download-update',first.id,1);
  await collectionObservationCommand(db.pool,current,'create',{claimId:unrelated.id,claimRevision:unrelated.revision,data:{...data,notes:'NEVER-OTHER-CLAIM'}},'download-other');
  const result=await download(claim.id);
  assert.equal(result.statusCode,200,result.body);assert.equal(result.headers['x-export-record-count'],'1');
  assert.equal(result.headers['content-type'],'application/x-ndjson');
  assert.equal(result.headers['x-content-sha256'],createHash('sha256').update(result.rawPayload).digest('hex'));
  const rows=result.body.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(rows.map(r=>r.type),['metadata','observation','version','version']);
  assert.equal(rows[0].claimId,claim.id);assert.equal(rows[1].data.notes,'Confirmed wording change');
  assert.equal(rows[1].claimRevision,claim.revision);
  assert.equal(rows[1].claimVersionId,first.source.claimVersionId);
  assert.deepEqual(rows.slice(2).map(r=>r.number),[1,2]);
  for(const privateText of ['SYNTHETIC-PRIVATE','PRIVATE-DOWNLOAD-KEY','NEVER-OTHER-CLAIM',current.subject,current.tenantId,current.entityId,job.id,'snapshot','createdBy'])assert.equal(result.body.includes(privateText),false);
  const captures=await ledger();
  assert.equal(captures.length,2);assert.equal(captures[1].export_id,result.headers['x-export-id']);
  assert.equal(captures[1].sha256,result.headers['x-content-sha256']);assert.equal(captures[1].record_count,1);
  assert.equal(captures[1].version_count,2);assert.equal(captures[1].bytes,result.rawPayload.byteLength);
  assert.equal((await download(claim.id,'foreign')).statusCode,404);
  assert.equal((await download(claim.id,'unauthorized')).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:path(claim.id),payload:{claimId:unrelated.id}})).statusCode,400);
  assert.equal((await ledger()).length,2);
  revokeBeforeDelivery=true;
  const revoked=await download(claim.id,'revoked');
  assert.equal(revoked.statusCode,403,revoked.body);assert.equal(revoked.headers['x-export-id'],undefined);
  assert.equal((await ledger()).length,3,'captured before revocation but no bytes delivered');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:export') WHERE id=$1",[current.subject]);
  await withScope(db.owner,current,c=>c.query("UPDATE roof_ops.claim_collection_observation_command SET response=response || '{\"unexpected\":true}'::jsonb WHERE record_id=$1",[first.id]));
  const invalid=await download(claim.id);assert.equal(invalid.statusCode,503,invalid.body);
  assert.equal(invalid.headers['x-export-id'],undefined);assert.equal((await ledger()).length,3);
  await assert.rejects(withScope(db.pool,current,c=>c.query('SELECT * FROM roof_ops.claim_collection_export_audit')),{code:'42501'});
  await assert.rejects(withScope(db.pool,current,c=>c.query('DELETE FROM roof_ops.claim_collection_export_audit')),{code:'42501'});
 }finally{await app.close();await db.close();}
});
