import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {inspectionFixture} from './helpers/inspection-fixture.js';
import {inspectionCommand} from '../src/inspections/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
import {tenantBWriter,tenantAOtherEntity,branchA2Id} from './helpers/principals.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {estimateCommand,estimateRead,estimateManifest} from '../src/estimates/service.js';
import {completedEstimateSource,costLine,assembly} from './helpers/estimate-data.js';

test('versioned estimates freeze source and commercials, require separate review, explicit alternatives and rebase',async()=>{
 const db=await setupDatabase(),f=await inspectionFixture(db);let principal={...f.ctx,grants:[...operatingGrants]};
 const app=createApp({pool:db.pool,authenticate:async h=>{if(h!=='Bearer estimate')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;}}),base='/v1/estimates';
 const send=(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown,revision?:number,key:string=randomUUID())=>app.inject({method,url,headers:{authorization:'Bearer estimate','idempotency-key':key,...(revision?{'if-match':`"${revision}"`}:{})},...(payload?{payload}:{})});
 try{
  assert.equal((await app.inject({method:'GET',url:base})).statusCode,401);
  const input={title:'Synthetic roof estimate',inspectionId:f.inspection.id,sourceRevision:1};assert.equal((await send('POST',base,input)).statusCode,422);
  await inspectionCommand(db.pool,f.ctx,'update',{observedDate:'2026-10-17',findings:f.findings,answers:f.answers},'estimate-findings',f.inspection.id,1);
  await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Ready for estimate fixture'},'estimate-inspection-review',f.inspection.id,2);input.sourceRevision=3;
  const created=await send('POST',base,input,undefined,'estimate-create');assert.equal(created.statusCode,201,created.body);const record=created.json().record,id=record.id;
  assert.equal(record.propertyId,f.property.id);assert.equal(record.sourceSnapshot.revision,3);assert.deepEqual((await send('POST',base,input,undefined,'estimate-create')).json(),created.json());
  assert.equal((await send('POST',base+'/'+id+'/submit',{reason:'Submit'},1)).statusCode,422);
  const line={key:'roof',label:'Roof scope',category:'material',quantity:'10',unit:'squares',quantityBasis:'estimated',measurementIndex:null,sourceNote:'Explicit roof scope assumption',wastePercent:'10',unitCost:'100',priceProvenance:{kind:'manual',reference:'Synthetic price assumption',asOf:'2026-10-17'},pricing:{mode:'markup',markupPercent:'25',unitPrice:null},taxClass:'non_taxable',notes:''};
  const commercial={assemblies:[{key:'main',label:'Roof assembly',notes:'Fixture',lines:[line]}],discount:'25',taxPolicy:{status:'not_applicable',ratePercent:null,reason:'Synthetic no-tax fixture; not a business tax policy'}};
  const preview=await send('POST',base+'/'+id+'/preview',{commercial},1);assert.equal(preview.statusCode,200,preview.body);assert.equal(preview.json().totals.totalCents,'135000');assert.equal((await send('GET',base+'/'+id+'/versions')).json().records.length,1);
  const edit={title:record.title,commercial};const edited=await send('PATCH',base+'/'+id,edit,1,'estimate-edit');assert.equal(edited.statusCode,200,edited.body);assert.deepEqual(edited.json().record.totals,preview.json().totals);
  assert.deepEqual((await send('PATCH',base+'/'+id,edit,1,'estimate-edit')).json(),edited.json());assert.equal((await send('PATCH',base+'/'+id,edit,1)).statusCode,409);
  assert.equal((await send('POST',base+'/'+id+'/submit',{reason:'Scope and pricing ready'},2)).statusCode,200);
  assert.equal((await send('PATCH',base+'/'+id,edit,3)).statusCode,409);
  assert.equal((await send('POST',base+'/'+id+'/approve',{notes:'Self review',acknowledgeLoss:false},3)).statusCode,403);
  principal={...principal,subject:'independent-estimate-reviewer'};
  const approved=await send('POST',base+'/'+id+'/approve',{notes:'Independently reviewed fixture',acknowledgeLoss:false},3,'estimate-approval');assert.equal(approved.statusCode,200,approved.body);assert.equal(approved.json().record.state,'approved');
  assert.deepEqual((await send('POST',base+'/'+id+'/approve',{notes:'Independently reviewed fixture',acknowledgeLoss:false},3,'estimate-approval')).json(),approved.json());
  principal={...f.ctx,grants:[...operatingGrants]};
  const alt=await send('POST',base+'/'+id+'/alternatives',{title:'Metal roof alternative',reason:'Internal alternative scope'},4,'estimate-alt');assert.equal(alt.statusCode,201,alt.body);assert.equal(alt.json().record.parentRevision,4);assert.equal(alt.json().record.state,'draft');assert.equal(alt.json().record.approvedBy,null);
  assert.equal((await send('POST',base+'/'+id+'/revise',{reason:'New field evidence'},4)).statusCode,200);
  await inspectionCommand(db.pool,f.ctx,'reopen',{reason:'Additional findings'},'estimate-source-reopen',f.inspection.id,3);
  await inspectionCommand(db.pool,f.ctx,'update',{findings:{...f.findings,observations:'Updated inspection observations'}},'estimate-source-update',f.inspection.id,4);
  await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'New inspection evidence reviewed'},'estimate-source-review',f.inspection.id,5);
  const oldSource=(await send('GET',base+'/'+id)).json();assert.equal(oldSource.sourceRevision,3);assert.equal(oldSource.sourceSnapshot.findings.observations,f.findings.observations);assert.equal(oldSource.currentSourceRevision,6);
  assert.equal((await send('POST',base+'/'+id+'/submit',{reason:'Stale source'},5)).statusCode,409);
  const rebased=await send('POST',base+'/'+id+'/rebase',{sourceRevision:6,assemblies:commercial.assemblies,reason:'Reviewed changed field observations'},5);assert.equal(rebased.statusCode,200,rebased.body);assert.equal(rebased.json().record.sourceSnapshot.findings.observations,'Updated inspection observations');
  const versions=(await send('GET',base+'/'+id+'/versions')).json().records;assert.equal(versions.length,6);assert.equal(versions[3].snapshot.state,'approved');assert.equal(versions[3].snapshot.sourceRevision,3);assert.equal(versions[5].snapshot.sourceRevision,6);
  await assert.rejects(withScope(db.pool,f.ctx,c=>c.query('DELETE FROM roof_ops.estimate_version')),/permission denied/);
  principal={...f.ctx,branchIds:[branchA2Id],grants:[...operatingGrants]};assert.equal((await send('GET',base)).json().records.length,0);assert.equal((await send('GET',base+'/'+id+'/versions')).statusCode,404);assert.equal((await send('POST',base,input,undefined,'estimate-create')).statusCode,404);
  for(const scope of [tenantBWriter,tenantAOtherEntity]){principal={...scope,grants:[...operatingGrants]};assert.equal((await send('GET',base+'/'+id)).statusCode,404);}
  principal={...f.ctx,grants:['estimates:read','inspections:read'] as any};assert.equal((await send('POST',base,input)).statusCode,403);
  principal={...f.ctx,grants:[]};assert.equal((await send('GET',base)).statusCode,403);
 }finally{await app.close();await db.close();}
});

test('concurrent estimate commands, loss review, atomic version rollback and integrity checks',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
 try{
  const f=await completedEstimateSource(db),input={title:'Concurrent estimate',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial};
  const captures=await Promise.all([estimateCommand(pool,f.ctx,'create',input,'concurrent-estimate'),estimateCommand(pool,f.ctx,'create',input,'concurrent-estimate')]);assert.equal(captures.filter(r=>r.replayed).length,1);assert.deepEqual(captures[0].result,captures[1].result);const id=captures[0].result.record.id;
  const edits=await Promise.allSettled([estimateCommand(pool,f.ctx,'update',{title:'Writer A',commercial:f.commercial},'estimate-writer-a',id,1),estimateCommand(pool,f.ctx,'update',{title:'Writer B',commercial:f.commercial},'estimate-writer-b',id,1)]);assert.equal(edits.filter(r=>r.status==='fulfilled').length,1);assert.equal((edits.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  await db.owner.query("CREATE FUNCTION roof_ops.test_estimate_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic estimate version failure'; END$$");await db.owner.query('CREATE TRIGGER test_estimate_version BEFORE INSERT ON roof_ops.estimate_version FOR EACH ROW EXECUTE FUNCTION roof_ops.test_estimate_failure()');
  const edit={title:'Atomic estimate edit',commercial:f.commercial};
  try{await assert.rejects(estimateCommand(pool,f.ctx,'update',edit,'estimate-rollback',id,2),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER test_estimate_version ON roof_ops.estimate_version');await db.owner.query('DROP FUNCTION roof_ops.test_estimate_failure()');}
  assert.equal((await estimateRead(pool,f.ctx,'get',{id})).revision,2);assert.equal((await estimateCommand(pool,f.ctx,'update',edit,'estimate-rollback',id,2)).replayed,false);
  const loss={...f.commercial,assemblies:assembly([costLine('loss',{unitCost:'100',pricing:{mode:'manual',markupPercent:null,unitPrice:'50'}})])};
  await estimateCommand(pool,f.ctx,'update',{title:'Explicit loss fixture',commercial:loss},'estimate-loss-edit',id,3);await estimateCommand(pool,f.ctx,'submit',{reason:'Review loss'},'estimate-loss-submit',id,4);
  const reviewer={...f.ctx,subject:'independent-loss-reviewer'};await assert.rejects(estimateCommand(pool,reviewer,'approve',{notes:'Loss reviewed',acknowledgeLoss:false},'estimate-loss-denied',id,5),e=>(e as ApiError).code==='LOSS_REVIEW_REQUIRED');
  assert.equal((await estimateCommand(pool,reviewer,'approve',{notes:'Loss explicitly accepted for fixture',acknowledgeLoss:true},'estimate-loss-approve',id,5)).result.record.state,'approved');
  assert.equal((await estimateRead(pool,f.ctx,'versions',{id,limit:2})).nextVersion,2);assert.equal((await estimateRead(pool,f.ctx,'versions',{id,afterVersion:2})).records.length,4);
  const manifest=await estimateManifest(pool,f.ctx);assert.equal(manifest.versions.length,6);
  const firstReceipt=manifest.receipts.find(r=>r.response.record.revision===1)!;
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.estimate_receipt SET response=jsonb_set(response,'{versionId}','\"missing\"') WHERE subject=$1 AND key=$2",[firstReceipt.subject,firstReceipt.key]));
  await assert.rejects(estimateManifest(pool,f.ctx),e=>(e as ApiError).code==='ESTIMATE_INTEGRITY');
  await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.estimate_receipt SET response=$3 WHERE subject=$1 AND key=$2',[firstReceipt.subject,firstReceipt.key,firstReceipt.response]));
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.estimate_version SET snapshot=jsonb_set(snapshot,'{title}','\"tampered\"') WHERE estimate_id=$1 AND number=1",[id]));
  await assert.rejects(estimateManifest(pool,f.ctx),e=>(e as ApiError).code==='ESTIMATE_INTEGRITY');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM roof_ops.estimate')).rows[0].n,0);
 }finally{await pool.end();await db.close();}
});

test('workflow/title-only changes preserve the commercial preparer and missing historical versions fail integrity',async()=>{
 const db=await setupDatabase();
 try{
  const f=await completedEstimateSource(db),a=f.ctx,b={...f.ctx,subject:'workflow-only-editor'},input={title:'Prepared by A',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial};
  const r=(await estimateCommand(db.pool,a,'create',input,'preparer-create')).result.record;
  await estimateCommand(db.pool,a,'submit',{reason:'A prepared'},'preparer-submit',r.id,1);
  const revised=await estimateCommand(db.pool,b,'revise',{reason:'Workflow-only withdrawal'},'preparer-revise',r.id,2);assert.equal(revised.result.record.preparedBy,a.subject);
  const renamed=await estimateCommand(db.pool,b,'update',{title:'Renamed by B',commercial:f.commercial},'preparer-title',r.id,3);assert.equal(renamed.result.record.preparedBy,a.subject);
  await estimateCommand(db.pool,b,'submit',{reason:'Resubmit unchanged commercials'},'preparer-resubmit',r.id,4);
  await assert.rejects(estimateCommand(db.pool,a,'approve',{notes:'Cannot approve own inputs',acknowledgeLoss:false},'preparer-deny',r.id,5),e=>(e as ApiError).code==='SEPARATE_REVIEWER_REQUIRED');
  await estimateCommand(db.pool,b,'approve',{notes:'Separate commercial reviewer',acknowledgeLoss:false},'preparer-approve',r.id,5);
  await withScope(db.owner,a,c=>c.query('DELETE FROM roof_ops.estimate_version WHERE estimate_id=$1 AND number=1',[r.id]));
  await assert.rejects(estimateManifest(db.pool,a),e=>(e as ApiError).code==='ESTIMATE_INTEGRITY');
 }finally{await db.close();}
});
