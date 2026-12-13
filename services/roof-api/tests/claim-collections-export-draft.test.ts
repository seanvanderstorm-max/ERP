import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationCommand} from '../src/claim-collections/service.js';
import {prepareCollectionExportDraft} from '../src/claim-collections/export-draft.js';
import {proposalHash} from '../src/proposals/presentation.js';

const claimData={carrier:'Synthetic carrier',claimReference:'PRIVATE-CARRIER-REFERENCE',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const data={title:'Reported endorsement',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'3000000',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'2027-01-01',notes:'Unverified observation.'};

test('draft projection requires current opt-in scope and preserves only verified scoped observations',async()=>{
 const db=await setupDatabase();try{
  const grants=[...operatingGrants,'claim-collections:read','claim-collections:write','claim-collections:export'];
  const member=await provisionMembership(db.owner,{issuer:'https://collection-export.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants,operator:'test',reason:'Synthetic draft export'});
  const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId,branchA2Id],grants};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'export-customer',payload:{displayName:'Synthetic customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'export-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'export-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'COL-EXPORT',name:'Synthetic job'}})).result.record;
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'export-claim')).result.record;
  const first=await collectionObservationCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data},'PRIVATE-COMMAND-KEY');
  await collectionObservationCommand(db.pool,ctx,'update',{data:{...data,status:'action_needed'}},'export-update',first.result.record.id,1);
  const out=await prepareCollectionExportDraft(db.pool,ctx),{sha256,...content}=out;
  assert.equal(sha256,proposalHash(content));assert.equal(out.description,'staff_reported_unverified');assert.equal(out.financialEffect,'none');assert.equal(out.backup,false);
  assert.equal(out.records.length,1);assert.equal(out.records[0]?.revision,2);assert.equal(out.versions.length,2);
  assert.equal(out.records[0]?.claimId,claim.id);assert.equal(out.versions[0]?.data.status,'waiting');assert.equal(out.versions[1]?.data.status,'action_needed');
  assert.equal(JSON.stringify(out).includes('PRIVATE-CARRIER-REFERENCE'),false,'full claim snapshot is not included');
  assert.equal(JSON.stringify(out).includes('PRIVATE-COMMAND-KEY'),false,'command keys and receipts are not included');
  await assert.rejects(prepareCollectionExportDraft(db.pool,{...ctx,grants:grants.filter(g=>g!=='claim-collections:export')}),{code:'FORBIDDEN'});
  await assert.rejects(prepareCollectionExportDraft(db.pool,{...ctx,grants:grants.filter(g=>g!=='claim-collections:read')}),{code:'FORBIDDEN'});
  assert.equal((await prepareCollectionExportDraft(db.pool,{...ctx,branchIds:[branchA2Id]})).records.length,0);
  const foreign=await provisionMembership(db.owner,{issuer:'https://collection-export.invalid',subject:'foreign',tenantId:tenantBWriter.tenantId,entityId:tenantBWriter.entityId,branchIds:tenantBWriter.branchIds as string[],grants:['jobs:read','claims:read','claim-collections:read','claim-collections:export'],operator:'test',reason:'Foreign scoped draft export'});
  assert.equal((await prepareCollectionExportDraft(db.pool,{...tenantBWriter,subject:foreign.id,grants:['jobs:read','claims:read','claim-collections:read','claim-collections:export']})).records.length,0);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:export') WHERE id=$1",[member.id]);
  await assert.rejects(prepareCollectionExportDraft(db.pool,ctx),{code:'FORBIDDEN'},'current grant revocation must win');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:export') WHERE id=$1",[member.id]);
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));
  await assert.rejects(prepareCollectionExportDraft(db.pool,ctx),{code:'FORBIDDEN'},'disabled scope cannot be exported');
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));
  await withScope(db.owner,ctx,c=>c.query("UPDATE roof_ops.claim_collection_observation_command SET response=response || $2::jsonb WHERE record_id=$1 AND key='PRIVATE-COMMAND-KEY'",[first.result.record.id,JSON.stringify({unexpected:'injected'})]));
  await assert.rejects(prepareCollectionExportDraft(db.pool,ctx),{code:'COLLECTION_OBSERVATION_INTEGRITY'},'tampered history must not be exported');
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.close();}
});
