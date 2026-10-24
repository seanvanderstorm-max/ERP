import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {estimateCommand} from '../src/estimates/service.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
import {proposalCommand,proposalRead,proposalManifest} from '../src/proposals/service.js';
import {emptyContent} from '../src/proposals/presentation.js';
import {editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
test('proposal preparation captures an approved estimate and freezes reviewed customer presentation',async()=>{
 const db=await setupDatabase();let app;
 try{
  const f=await completedEstimateSource(db);let principal={...f.ctx,grants:[...operatingGrants]};
  app=createApp({pool:db.pool,authenticate:async()=>principal});
  const send=(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown,rev?:number,key:string=randomUUID())=>app!.inject({method,url,headers:{'idempotency-key':key,...(rev?{'if-match':String(rev)}:{})},...(payload?{payload}:{})});
  const e=(await estimateCommand(db.pool,f.ctx,'create',{title:'Proposal source',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial},'proposal-estimate')).result.record;
  assert.equal((await send('POST','/v1/proposals',{title:'Roof proposal',estimateId:e.id,sourceRevision:1})).statusCode,422);
  await estimateCommand(db.pool,f.ctx,'submit',{reason:'Source ready'},'proposal-estimate-submit',e.id,1);
  await estimateCommand(db.pool,{...f.ctx,subject:'estimate-reviewer'},'approve',{notes:'Source approved',acknowledgeLoss:false},'proposal-estimate-approve',e.id,2);
  const created=await send('POST','/v1/proposals',{title:'Roof proposal',estimateId:e.id,sourceRevision:3},undefined,'proposal-create');assert.equal(created.statusCode,201,created.body);
  const id=created.json().record.id;assert.deepEqual((await send('POST','/v1/proposals',{title:'Roof proposal',estimateId:e.id,sourceRevision:3},undefined,'proposal-create')).json(),created.json());
  assert.equal((await send('POST',`/v1/proposals/${id}/submit`,{reason:'Missing terms'},1)).statusCode,422);
  const content={templateId:'scope_first',templateVersion:1,companyName:'Synthetic Roof Company',includedScope:'Replace the reviewed roof scope',exclusions:'Gutters excluded',alternativesNote:'No alternatives included',paymentTerms:'Synthetic explicit payment terms',issueDate:'2026-10-17',validUntil:'2026-11-17',pricingPresentation:'itemized'};
  const saved=await send('PATCH',`/v1/proposals/${id}`,{title:'Roof proposal',content},1);assert.equal(saved.statusCode,200,saved.body);
  const preview=(await send('GET',`/v1/proposals/${id}/preview`)).json();assert.equal(preview.presentation.totals.totalCents,'148844');assert.ok(!JSON.stringify(preview).includes('unitCost'));assert.equal(preview.sha256,saved.json().record.presentationSha256);
  assert.equal((await send('POST',`/v1/proposals/${id}/submit`,{reason:'Reviewed scope and terms'},2)).statusCode,200);
  const prepare={notes:'Reviewed exact presentation',presentationSha256:preview.sha256};assert.equal((await send('POST',`/v1/proposals/${id}/prepare`,prepare,3)).statusCode,403);
  principal={...principal,subject:'proposal-reviewer'};
  const prepared=await send('POST',`/v1/proposals/${id}/prepare`,prepare,3,'proposal-prepare');assert.equal(prepared.statusCode,200,prepared.body);assert.equal(prepared.json().record.state,'prepared');
  assert.deepEqual((await send('POST',`/v1/proposals/${id}/prepare`,prepare,3,'proposal-prepare')).json(),prepared.json());
  assert.equal((await send('PATCH',`/v1/proposals/${id}`,{title:'Changed',content},4)).statusCode,409);
  const versions=(await send('GET',`/v1/proposals/${id}/versions`)).json();assert.equal(versions.records.length,4);assert.equal(versions.records[3].snapshot.presentationSha256,preview.sha256);
  principal={...principal,grants:[]};assert.equal((await send('GET',`/v1/proposals/${id}/preview`)).statusCode,403);
 }finally{await app?.close();await db.close();}
});

const terms=()=>({...emptyContent(),companyName:'Synthetic roofing',includedScope:'Full approved estimate scope',exclusions:'None',alternativesNote:'None',paymentTerms:'Explicit synthetic terms',issueDate:'2026-10-17',validUntil:'2026-11-17'});
async function approved(db:Awaited<ReturnType<typeof setupDatabase>>){const f=await completedEstimateSource(db),ctx={...f.ctx,grants:[...operatingGrants]};const e=(await estimateCommand(db.pool,ctx,'create',{title:'Approved proposal source',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial},'source-create')).result.record;await estimateCommand(db.pool,ctx,'submit',{reason:'Ready'},'source-submit',e.id,1);await estimateCommand(db.pool,{...ctx,subject:'source-reviewer'},'approve',{notes:'Approved',acknowledgeLoss:false},'source-approve',e.id,2);return {...f,ctx,estimate:e};}
test('proposal sources refresh explicitly, preparation acknowledges exact preview, revisions retain prior terms and access',async()=>{
 const db=await setupDatabase();try{
  const f=await approved(db),ctx=f.ctx,b={...ctx,subject:'reviewer-b'},input={title:'Pinned customer proposal',estimateId:f.estimate.id,sourceRevision:3};
  const r=(await proposalCommand(db.pool,ctx,'create',input,'p-create')).result.record,id=r.id;
  const saved=(await proposalCommand(db.pool,ctx,'update',{title:r.title,content:terms()},'p-update',id,1)).result.record;
  await editRecord(db.pool,ctx,{kind:'customers',id:f.customer.id,expectedRevision:1,payload:{displayName:'Changed customer name'}});
  assert.notEqual((await proposalRead(db.pool,ctx,'get',{id})).currentCustomerRevision,saved.sourceSnapshot.customerRevision);
  assert.equal((await proposalRead(db.pool,ctx,'preview',{id})).presentation.customer.displayName,r.sourceSnapshot.customer.displayName);
  await assert.rejects(proposalCommand(db.pool,ctx,'submit',{reason:'Stale customer'},'p-deny',id,2),e=>(e as ApiError).code==='SOURCE_CONFLICT');
  const rebased=(await proposalCommand(db.pool,b,'rebase',{sourceRevision:3,reason:'Review renamed customer'},'p-rebase',id,2)).result.record;assert.equal(rebased.sourceSnapshot.customer.displayName,'Changed customer name');assert.equal(rebased.preparedBy,b.subject);
  await proposalCommand(db.pool,ctx,'submit',{reason:'Ready'},'p-submit',id,3);
  await assert.rejects(proposalCommand(db.pool,ctx,'prepare',{notes:'Wrong preview',presentationSha256:'0'.repeat(64)},'p-wrong',id,4),e=>(e as ApiError).code==='PREVIEW_CONFLICT');
  const prepared=(await proposalCommand(db.pool,ctx,'prepare',{notes:'Reviewed exact new name',presentationSha256:rebased.presentationSha256},'p-prepare',id,4)).result.record;
  const revised=(await proposalCommand(db.pool,ctx,'revise',{reason:'Additional terms review'},'p-revise',id,5)).result.record;assert.equal(revised.preparedBy,b.subject);
  await proposalCommand(db.pool,ctx,'update',{title:revised.title,content:revised.content},'p-noop',id,6);assert.equal((await proposalRead(db.pool,ctx,'get',{id})).preparedBy,b.subject);
  await estimateCommand(db.pool,ctx,'revise',{reason:'Source repricing'},'s-revise',f.estimate.id,3);
  await assert.rejects(proposalCommand(db.pool,ctx,'submit',{reason:'Changed source'},'p-stale-estimate',id,7),e=>(e as ApiError).code==='ESTIMATE_NOT_APPROVED');
  await estimateCommand(db.pool,ctx,'submit',{reason:'New source review'},'s-submit',f.estimate.id,4);await estimateCommand(db.pool,b,'approve',{notes:'New source approved',acknowledgeLoss:false},'s-approve',f.estimate.id,5);
  const refresh=(await proposalCommand(db.pool,ctx,'rebase',{sourceRevision:6,reason:'Reviewed new approval'},'p-new-source',id,7)).result.record;assert.equal(refresh.sourceRevision,6);
  const history=await proposalRead(db.pool,ctx,'versions',{id,afterVersion:4,limit:2});assert.equal(history.records[0].snapshot.state,'prepared');assert.equal(history.records[0].snapshot.presentationSha256,prepared.presentationSha256);assert.equal(history.nextVersion,6);
  await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.proposal_version')),/permission denied/);
  for(const denied of [{...ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:ctx.grants},{...tenantAOtherEntity,grants:ctx.grants}]){assert.equal((await proposalRead(db.pool,denied,'list')).records.length,0);await assert.rejects(proposalRead(db.pool,denied,'versions',{id}),e=>(e as ApiError).status===404);}
  await assert.rejects(proposalCommand(db.pool,{...ctx,branchIds:[branchA2Id]},'create',input,'p-create'),e=>(e as ApiError).status===404);
  await assert.rejects(proposalCommand(db.pool,{...ctx,grants:ctx.grants.filter(g=>g!=='proposals:create')},'create',input,'p-create'),e=>(e as ApiError).status===403);
  assert.equal((await proposalManifest(db.pool,ctx)).versions.length,8);
 }finally{await db.close();}
});
test('proposal commands serialize retries and stale edits, roll back failed versions and detect corrupt history/receipts',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});try{
  const f=await approved(db),ctx=f.ctx,input={title:'Concurrent proposal',estimateId:f.estimate.id,sourceRevision:3};
  const both=await Promise.all([proposalCommand(pool,ctx,'create',input,'p-concurrent'),proposalCommand(pool,ctx,'create',input,'p-concurrent')]);assert.equal(both.filter(x=>x.replayed).length,1);assert.deepEqual(both[0].result,both[1].result);const id=both[0].result.record.id;
  await assert.rejects(proposalCommand(pool,ctx,'create',{...input,title:'Different'},'p-concurrent'),e=>(e as ApiError).code==='IDEMPOTENCY_CONFLICT');
  const edit={title:input.title,content:terms()},writes=await Promise.allSettled([proposalCommand(pool,ctx,'update',edit,'p-a',id,1),proposalCommand(pool,ctx,'update',edit,'p-b',id,1)]);assert.equal(writes.filter(x=>x.status==='fulfilled').length,1);assert.equal((writes.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  for(const content of [{...terms(),templateVersion:2},{...terms(),validUntil:'2026-02-30'},{...terms(),validUntil:'2026-01-01'},{...terms(),price:'0'}])await assert.rejects(proposalCommand(pool,ctx,'update',{title:input.title,content},randomUUID(),id,2),e=>(e as ApiError).status===400);
  await db.owner.query("CREATE FUNCTION roof_ops.test_proposal_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic proposal version failure'; END$$");await db.owner.query('CREATE TRIGGER test_proposal_version BEFORE INSERT ON roof_ops.proposal_version FOR EACH ROW EXECUTE FUNCTION roof_ops.test_proposal_failure()');
  try{await assert.rejects(proposalCommand(pool,ctx,'update',edit,'p-rollback',id,2),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER test_proposal_version ON roof_ops.proposal_version');await db.owner.query('DROP FUNCTION roof_ops.test_proposal_failure()');}
  assert.equal((await proposalRead(pool,ctx,'get',{id})).revision,2);assert.equal((await proposalCommand(pool,ctx,'update',edit,'p-rollback',id,2)).replayed,false);
  const manifest=await proposalManifest(pool,ctx),receipt=manifest.receipts.find(x=>x.response.record.revision===1)!;
  await withScope(db.owner,ctx,c=>c.query("UPDATE roof_ops.proposal_receipt SET response=jsonb_set(response,'{versionId}','\"missing\"') WHERE key=$1",[receipt.key]));await assert.rejects(proposalManifest(pool,ctx),e=>(e as ApiError).code==='PROPOSAL_INTEGRITY');
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.proposal_receipt SET response=$2 WHERE key=$1',[receipt.key,receipt.response]));
  await withScope(db.owner,ctx,c=>c.query('DELETE FROM roof_ops.proposal_version WHERE proposal_id=$1 AND number=1',[id]));await assert.rejects(proposalManifest(pool,ctx),e=>(e as ApiError).code==='PROPOSAL_INTEGRITY');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM roof_ops.proposal')).rows[0].n,0);
 }finally{await pool.end();await db.close();}
});
test('unchanged source refresh and workflow edits preserve the actual proposal preparer',async()=>{
 const db=await setupDatabase();try{
  const f=await approved(db),a=f.ctx,b={...a,subject:'workflow-reviewer'};
  const r=(await proposalCommand(db.pool,a,'create',{title:'Prepared by A',estimateId:f.estimate.id,sourceRevision:3},'unchanged-create')).result.record;
  await proposalCommand(db.pool,a,'update',{title:r.title,content:terms()},'unchanged-terms',r.id,1);
  const refreshed=(await proposalCommand(db.pool,b,'rebase',{sourceRevision:3,reason:'Checked unchanged sources'},'unchanged-refresh',r.id,2)).result.record;
  assert.equal(refreshed.preparedBy,a.subject);
  await proposalCommand(db.pool,b,'submit',{reason:'Submit unchanged terms'},'unchanged-submit',r.id,3);
  const review={notes:'Exact preview reviewed',presentationSha256:refreshed.presentationSha256};
  await assert.rejects(proposalCommand(db.pool,a,'prepare',review,'unchanged-self-denied',r.id,4),e=>(e as ApiError).code==='SEPARATE_REVIEWER_REQUIRED');
  const prepared=(await proposalCommand(db.pool,b,'prepare',review,'unchanged-separate',r.id,4)).result.record;assert.equal(prepared.state,'prepared');
  const revised=(await proposalCommand(db.pool,b,'revise',{reason:'Workflow-only revision'},'unchanged-revise',r.id,5)).result.record;assert.equal(revised.preparedBy,a.subject);
 }finally{await db.close();}
});

