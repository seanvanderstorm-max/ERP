import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationCommand} from '../src/claim-collections/service.js';
import {collectionObservationsManifest,scopedCollectionObservationsManifest} from '../src/claim-collections/manifest.js';

const claimData={carrier:'Synthetic carrier',claimReference:'RECOVERY-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const data={title:'Reported endorsement',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'3000000',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'2027-01-01',notes:'Unverified observation.'};
async function fixture(db:any){
 const grants=[...operatingGrants,'claim-collections:read','claim-collections:write'];
 const m=await provisionMembership(db.owner,{issuer:'https://collection-recovery.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants,operator:'test',reason:'Synthetic recovery'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId,branchA2Id],grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'recover-collection-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'recover-collection-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'recover-collection-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'COL-REC',name:'Synthetic job'}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'recover-collection-claim')).result.record;
 const first=await collectionObservationCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data},'recover-collection-create');
 await collectionObservationCommand(db.pool,ctx,'update',{data:{...data,status:'action_needed',fundsStage:'deposit_reported'}},'recover-collection-update',first.result.record.id,1);
 return {ctx,job,claim,record:first.result.record};
}

test('scoped collection manifest validates every version and receipt within a read-only snapshot',async()=>{
 const db=await setupDatabase();try{
  const noGrant={...tenantAWriter,grants:['jobs:read','claims:read']};
  await assert.rejects(collectionObservationsManifest(db.pool,noGrant),{code:'FORBIDDEN'},'even an empty collection requires authorization');
  await assert.rejects(withScope(db.pool,noGrant,c=>scopedCollectionObservationsManifest(c,noGrant)),{code:'FORBIDDEN'},'authorization must precede snapshot checks');
  const f=await fixture(db),manifest=await withScope(db.pool,f.ctx,c=>scopedCollectionObservationsManifest(c,f.ctx),true);
  assert.equal(manifest.records.length,1);assert.equal(manifest.versions.length,2);assert.equal(manifest.commands.length,2);
  await assert.rejects(withScope(db.pool,f.ctx,c=>scopedCollectionObservationsManifest(c,f.ctx)),{code:'COLLECTION_SNAPSHOT_REQUIRED'},'READ COMMITTED callers must not receive a purportedly coherent manifest');
  const writableSnapshot=await withScope(db.pool,f.ctx,c=>scopedCollectionObservationsManifest(c,f.ctx),'repeatable-read');
  assert.equal(writableSnapshot.sha256,manifest.sha256,'repeatable-read snapshots preserve the same scoped manifest');
  const autocommit=await db.pool.connect();
  try{
   await autocommit.query("SET default_transaction_isolation = 'repeatable read'");
   await autocommit.query("SELECT set_config('app.tenant_id',$1,false),set_config('app.entity_id',$2,false)",[f.ctx.tenantId,f.ctx.entityId]);
   await assert.rejects(scopedCollectionObservationsManifest(autocommit,f.ctx),{code:'COLLECTION_SNAPSHOT_REQUIRED'},'a repeatable-read default in autocommit is not one shared snapshot');
  }finally{await autocommit.query('RESET default_transaction_isolation');await autocommit.query('RESET app.tenant_id');await autocommit.query('RESET app.entity_id');autocommit.release();}
  assert.equal((await collectionObservationsManifest(db.pool,{...f.ctx,branchIds:[branchA2Id]})).records.length,0);
  await assert.rejects(collectionObservationsManifest(db.pool,noGrant),{code:'FORBIDDEN'},'nonempty data must not change the denial');
  const grants=['jobs:read','claims:read','claim-collections:read'];
  const member=await provisionMembership(db.owner,{issuer:'https://collection-recovery.invalid',subject:'other-tenant',tenantId:tenantBWriter.tenantId,entityId:tenantBWriter.entityId,branchIds:tenantBWriter.branchIds as string[],grants,operator:'test',reason:'Foreign scope test'});
  assert.equal((await collectionObservationsManifest(db.pool,{...tenantBWriter,subject:member.id,grants})).records.length,0);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:read') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationsManifest(db.pool,f.ctx),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:read') WHERE id=$1",[f.ctx.subject]);
  await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.ctx.subject,branchA2Id]);
  await assert.rejects(collectionObservationsManifest(db.pool,f.ctx),{code:'FORBIDDEN'},'a stale recovery scope must not silently drop a revoked branch');
  await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_append(branch_ids,$2::uuid) WHERE id=$1',[f.ctx.subject,branchA2Id]);
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.claim_collection_observation_command SET response=response || $2::jsonb WHERE record_id=$1 AND key='recover-collection-create'",[f.record.id,JSON.stringify({unexpected:'injected'})]));
  await assert.rejects(collectionObservationsManifest(db.pool,f.ctx),{code:'COLLECTION_OBSERVATION_INTEGRITY'},'extra retained receipt fields must not be exported');
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.claim_collection_observation_command SET response=response - 'unexpected' WHERE record_id=$1 AND key='recover-collection-create'",[f.record.id]));
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.claim_collection_observation_command SET subject='tampered' WHERE record_id=$1 AND key='recover-collection-create'",[f.record.id]));
  await assert.rejects(collectionObservationsManifest(db.pool,f.ctx),{code:'COLLECTION_OBSERVATION_INTEGRITY'});
 }finally{await db.close();}
});

