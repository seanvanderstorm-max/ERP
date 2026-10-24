import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,tenantAOtherEntity,branchAId,branchA2Id} from './helpers/principals.js';
import {createRecord} from '../src/commands/receipt.js';
import {crmCommand} from '../src/crm/service.js';
import {operatingGrants,provisionMembership} from '../scripts/provision-identity.js';
import {ApiError} from '../src/domain/errors.js';
import {withScope} from '../src/db/scope.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {inspectionFixture} from './helpers/inspection-fixture.js';
import {inspectionCommand,inspectionRead} from '../src/inspections/service.js';
import {uploadDocument} from '../src/documents/service.js';

test('inspection capture, frozen checklist, findings, review, reopening and scoped command history',async()=>{
 const db=await setupDatabase(),ctx={...tenantAWriter,grants:[...operatingGrants]};let principal=ctx;
 const app=createApp({pool:db.pool,authenticate:async h=>{if(h!=='Bearer inspection')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;}});
 const base='/v1/inspections',auth={authorization:'Bearer inspection'};
 const send=(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown,revision?:number,key:string=randomUUID())=>app.inject({method,url,headers:{...auth,'idempotency-key':key,...(revision?{'if-match':`"${revision}"`}:{})},...(payload?{payload}:{})});
 try{
  assert.equal((await app.inject({method:'GET',url:base})).statusCode,401);
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'inspection-c',payload:{displayName:'Synthetic inspection customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'inspection-p',payload:{customerId:customer.id,addressLine1:'50 Synthetic Roof Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const inspector=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'Inspection team member',tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'test',reason:'Synthetic inspection fixture'});
  const lead=(await crmCommand(db.pool,ctx,'create',{title:'Inspection origin',source:'Referral',customerId:customer.id,propertyId:property.id,branchId:branchAId,ownerId:inspector.id},'inspection-lead')).result.record;
  const input={leadId:lead.id,inspectorId:inspector.id,title:'Roof/site inspection',scheduledAt:'2026-10-20T15:00:00Z',timeZone:'America/Chicago'};
  assert.equal((await send('POST',base,input)).statusCode,422);
  await crmCommand(db.pool,ctx,'update',{stageCode:'qualified',qualificationNote:'Inspection agreed'},'inspection-qualify',lead.id,1);
  assert.equal((await send('POST',base,{...input,timeZone:'invalid/zone'})).statusCode,400);
  const captured=await send('POST',base,input,undefined,'capture');assert.equal(captured.statusCode,201,captured.body);const inspection=captured.json().record;
  assert.equal(inspection.propertyId,property.id);assert.equal(inspection.state,'scheduled');assert.equal(inspection.scheduledAt,'2026-10-20T15:00:00.000Z');
  assert.deepEqual((await send('POST',base,input,undefined,'capture')).json(),captured.json());
  assert.equal((await send('PATCH',base+'/'+inspection.id,{propertyId:randomUUID()},1)).statusCode,400);
  const template=(await send('GET',base+'/checklist')).json();assert.equal(template.revision,1);
  assert.equal((await send('PATCH',base+'/checklist',{label:'Revised checklist',items:[{key:'new_item',label:'New item',required:true}]},1)).statusCode,200);
  assert.equal((await send('GET',base+'/'+inspection.id)).json().checklistSnapshot.revision,1);
  assert.equal((await send('POST',base+'/'+inspection.id+'/complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Reviewed'},1)).statusCode,422);
  const answers=Object.fromEntries(inspection.checklistSnapshot.items.map((i:any)=>[i.key,{state:'observed',note:'Observed from ground'}]));
  const findings={roofCovering:'asphalt_shingle',condition:'fair',observations:'Visible weathering from ground',customerStatements:'Customer reports a leak',accessNotes:'Ladder access not attempted',measurementNotes:'Sample preliminary dimensions',measurements:[{label:'Eave length',value:40,unit:'ft',basis:'estimated',method:''}]};
  assert.equal((await send('PATCH',base+'/'+inspection.id,{findings:{...findings,measurements:[{label:'Area',value:10,unit:'sq_ft',basis:'verified',method:''}]}},1)).statusCode,400);
  const saved=await send('PATCH',base+'/'+inspection.id,{state:'in_progress',observedDate:'2026-10-17',findings,answers},1,'findings');assert.equal(saved.statusCode,200,saved.body);
  assert.equal((await send('PATCH',base+'/'+inspection.id,{title:'Stale'},1)).statusCode,409);
  const reviewed=await send('POST',base+'/'+inspection.id+'/complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Required observations reviewed'},2,'review');assert.equal(reviewed.statusCode,200,reviewed.body);
  assert.deepEqual((await send('POST',base+'/'+inspection.id+'/complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Required observations reviewed'},2,'review')).json(),reviewed.json());
  assert.equal((await send('PATCH',base+'/'+inspection.id,{title:'Overwrite completed evidence'},3)).statusCode,409);
  assert.equal((await send('POST',base+'/'+inspection.id+'/reopen',{reason:''},3)).statusCode,400);
  assert.equal((await send('POST',base+'/'+inspection.id+'/reopen',{reason:'New information to review'},3)).statusCode,200);
  assert.equal((await send('POST',base+'/'+inspection.id+'/cancel',{reason:'Customer rescheduled'},4)).statusCode,200);
  const history=(await send('GET',base+'/'+inspection.id+'/history')).json().records;assert.equal(history.length,5);assert.equal(history[2].afterSnapshot.state,'completed');assert.equal(history[2].afterSnapshot.findings.observations,findings.observations);assert.ok(Array.isArray(history[2].afterSnapshot.media));
  await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.inspection_history')),/permission denied/);
  assert.equal((await send('GET',base+'/inspectors')).json().records.length,1);
  principal={...ctx,branchIds:[branchA2Id]};assert.equal((await send('GET',base)).json().records.length,0);assert.equal((await send('GET',base+'/'+inspection.id+'/history')).statusCode,404);assert.equal((await send('POST',base,input,undefined,'capture')).statusCode,404);
  principal={...tenantBWriter,grants:[...operatingGrants]};assert.equal((await send('GET',base+'/'+inspection.id)).statusCode,404);
  principal={...tenantAOtherEntity,grants:[...operatingGrants]};assert.equal((await send('GET',base+'/'+inspection.id)).statusCode,404);
  principal={...ctx,grants:['inspections:read']};assert.equal((await send('POST',base,input)).statusCode,403);
  principal={...ctx,grants:[]};assert.equal((await send('GET',base)).statusCode,403);
  assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT revision FROM roof_ops.lead WHERE id=$1',[lead.id]))).rows[0].revision,2);
 }finally{await app.close();await db.close();}
});

test('inspection concurrent retries, edits, history rollback and completion/media race are atomic',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
 try{
  const f=await inspectionFixture(db),id=f.inspection.id;
  const replay=await Promise.all([inspectionCommand(pool,f.ctx,'create',f.input,'inspection-fixture-create'),inspectionCommand(pool,f.ctx,'create',f.input,'inspection-fixture-create')]);assert.ok(replay.every(r=>r.replayed));assert.deepEqual(replay[0].result,replay[1].result);
  const races=await Promise.allSettled([inspectionCommand(pool,f.ctx,'update',{title:'Inspector A'},'inspector-a',id,1),inspectionCommand(pool,f.ctx,'update',{title:'Inspector B'},'inspector-b',id,1)]);assert.equal(races.filter(r=>r.status==='fulfilled').length,1);assert.equal((races.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  await db.owner.query("CREATE FUNCTION roof_ops.test_inspection_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic inspection history failure'; END$$");await db.owner.query('CREATE TRIGGER test_inspection_history BEFORE INSERT ON roof_ops.inspection_history FOR EACH ROW EXECUTE FUNCTION roof_ops.test_inspection_failure()');
  try{await assert.rejects(inspectionCommand(pool,f.ctx,'update',{internalNotes:'Atomic evidence'},'inspection-rollback',id,2),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER test_inspection_history ON roof_ops.inspection_history');await db.owner.query('DROP FUNCTION roof_ops.test_inspection_failure()');}
  assert.equal((await inspectionRead(pool,f.ctx,'get',{id})).revision,2);assert.equal((await inspectionCommand(pool,f.ctx,'update',{internalNotes:'Atomic evidence'},'inspection-rollback',id,2)).replayed,false);
  await inspectionCommand(pool,f.ctx,'update',{observedDate:'2026-10-17',answers:f.answers,findings:f.findings},'inspection-race-findings',id,3);
  const outcomes=await Promise.allSettled([inspectionCommand(pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Atomic media review'},'inspection-race-complete',id,4),uploadDocument(pool,f.ctx,{inspectionId:id,key:'inspection-race-media',filename:'race.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.7\nAtomic media\n%%EOF\n')})]);
  assert.equal(outcomes[0]!.status,'fulfilled');const completed=(await inspectionRead(pool,f.ctx,'get',{id}));assert.equal(completed.state,'completed');assert.equal(completed.media.length,outcomes[1]!.status==='fulfilled'?1:0);if(outcomes[1]!.status==='rejected')assert.equal(outcomes[1]!.reason.code,'INSPECTION_CLOSED');
  assert.equal((await inspectionRead(pool,f.ctx,'history',{id,limit:2})).nextRevision,2);assert.equal((await inspectionRead(pool,f.ctx,'history',{id,afterRevision:2})).records.length,3);
  await assert.rejects(inspectionCommand(pool,{...f.ctx,grants:['inspections:read','inspections:update']},'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Denied'},'denied-review',id,5),e=>(e as ApiError).status===403);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM roof_ops.inspection')).rows[0].n,0);
 }finally{await pool.end();await db.close();}
});
