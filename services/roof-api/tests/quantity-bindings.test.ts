import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {contractFixture,acceptance,newJob} from './helpers/contract-fixture.js';
import {contractCommand} from '../src/contracts/service.js';
import {takeoffInput} from './helpers/takeoff-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {estimateCommand} from '../src/estimates/service.js';
import {createApp} from '../src/http/app.js';
import {bindingFixture} from './helpers/binding-fixture.js';
import {convertTakeoffQuantity,bindingValues} from '../src/estimates/quantity-conversion.js';
import {estimateRead,estimateManifest,previewEstimate} from '../src/estimates/service.js';
import {takeoffCommand} from '../src/takeoffs/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
import {crmCommand} from '../src/crm/service.js';
import {inspectionCommand} from '../src/inspections/service.js';
const code=(value:string)=>(e:any)=>e.code===value;
test('explicit estimating takeoff source selection route exists',async()=>{
 const db=await setupDatabase();let app;try{const f=await completedEstimateSource(db),r=(await estimateCommand(db.pool,f.ctx,'create',{title:'Binding estimate',inspectionId:f.inspection.id,sourceRevision:f.inspection.revision,commercial:f.commercial},'binding-estimate')).result.record;app=createApp({pool:db.pool,authenticate:async()=>f.ctx});const response=await app.inject({url:'/v1/estimates/'+r.id+'/takeoff-sources'});assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().records,[]);}finally{await app?.close();await db.close();}
});
test('binding unit conversions and explicit waste selection use exact six-place arithmetic',()=>{
 for(const alias of ['square','squares'])assert.deepEqual(convertTakeoffQuantity('sqft','1000',alias),{unit:'squares',quantity:'10'});
 for(const alias of ['sqft','sq_ft'])assert.deepEqual(convertTakeoffQuantity('sqft','1000',alias),{unit:'sq_ft',quantity:'1000'});
 assert.deepEqual(convertTakeoffQuantity('ft','1.125','in'),{unit:'in',quantity:'13.5'});assert.deepEqual(convertTakeoffQuantity('count','3','each'),{unit:'each',quantity:'3'});
 assert.deepEqual(convertTakeoffQuantity('sqft','0.00005','squares'),{unit:'squares',quantity:'0.000001'});
 for(const run of [()=>convertTakeoffQuantity('sqft','10','ft'),()=>convertTakeoffQuantity('ft','10','count'),()=>convertTakeoffQuantity('count','2.5','each'),()=>convertTakeoffQuantity('sqft','0.000001','squares'),()=>convertTakeoffQuantity('ft','1000000','in')])assert.throws(run);
 const q={canonicalUnit:'sqft',baseQuantity:'1000',quantityWithWaste:'1100'};assert.deepEqual(bindingValues(q,'base','squares','10'),{unit:'squares',quantity:'10',wastePercent:'10'});assert.deepEqual(bindingValues(q,'with_waste','square','0'),{unit:'squares',quantity:'11',wastePercent:'0'});assert.throws(()=>bindingValues(q,'with_waste','squares','10'));assert.throws(()=>bindingValues(q,'base','squares','1.123'));
});
test('explicit draft binding freezes provenance, preserves other commercials, deduplicates and prevents double waste',async()=>{
 const db=await setupDatabase();let app;try{const f=await bindingFixture(db);app=createApp({pool:db.pool,authenticate:async()=>f.ctx});const endpoint='/v1/estimates/'+f.estimate.id;
 const choices=await app.inject({url:endpoint+'/takeoff-sources'});assert.equal(choices.statusCode,200,choices.body);assert.equal(choices.json().records[0].jobId,f.job.id);
 const send=(payload:any,key:string,rev:number)=>app!.inject({method:'POST',url:endpoint+'/bind-takeoff',headers:{'idempotency-key':key,'if-match':String(rev)},payload});
 const first=await send(f.input,'bind',1);assert.equal(first.statusCode,200,first.body);const r=first.json().record,l=r.commercial.assemblies[0].lines[0],other=r.commercial.assemblies[0].lines[1];assert.equal(l.quantity,'10');assert.equal(l.unit,'squares');assert.equal(l.wastePercent,'10');assert.equal(l.quantityBasis,'takeoff_reviewed');assert.equal(l.takeoffBinding.fieldVerified,false);assert.equal(l.takeoffBinding.source.sha256,f.file.version.sha256);assert.equal(l.takeoffBinding.association.leadId,f.lead.id);assert.deepEqual(other,f.commercial.assemblies[0].lines[1]);assert.deepEqual(l.priceProvenance,f.commercial.assemblies[0].lines[0].priceProvenance);assert.equal(r.totals.costCents,f.estimate.totals.costCents);
 assert.deepEqual((await send(f.input,'bind',1)).json(),first.json());assert.equal((await send({...f.input,targetUnit:'sqft'},'bind',1)).statusCode,409);assert.equal((await send(f.input,'stale',1)).statusCode,409);
 const included=await send({...f.input,selection:'with_waste',wastePercent:'0'},'included',2);assert.equal(included.statusCode,200,included.body);const i=included.json().record;assert.equal(i.commercial.assemblies[0].lines[0].quantity,'11');assert.equal(i.totals.costCents,r.totals.costCents);assert.equal((await send({...f.input,selection:'with_waste'},'double-waste',3)).statusCode,400);
 const manifest=await estimateManifest(db.pool,f.ctx);assert.equal(manifest.versions.length,3);
 const approved=(await estimateCommand(db.pool,f.ctx,'submit',{reason:'Reviewed binding'},'submit',r.id,3)).result.record;await estimateCommand(db.pool,f.reviewer,'approve',{notes:'Exact binding provenance reviewed',acknowledgeLoss:false},'approve',r.id,approved.revision);
 await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'frozen',r.id,5),code('ESTIMATE_FROZEN'));
 }finally{await app?.close();await db.close();}
});
test('ordinary creation, updates, preview and source rebase cannot forge or silently drop bindings',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db),r=(await estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'bind',f.estimate.id,1)).result.record;
 const change=(patch:any)=>({...r.commercial,assemblies:r.commercial.assemblies.map((a:any)=>({...a,lines:a.lines.map((l:any)=>l.key==='roof'?{...l,...patch}:l)}))});
 let n=0;for(const commercial of [change({quantity:'99'}),change({wastePercent:'20'}),change({unit:'ft'}),change({takeoffBinding:null}),{...r.commercial,assemblies:[]}])await assert.rejects(estimateCommand(db.pool,f.ctx,'update',{title:r.title,commercial},'forge-'+n++,r.id,2),e=>['INVALID_QUANTITY_BINDING','BINDING_COMMAND_REQUIRED'].includes((e as any).code));
 await assert.rejects(previewEstimate(db.pool,f.ctx,r.id,2,{commercial:change({quantity:'99'})}));
 await assert.rejects(estimateCommand(db.pool,f.ctx,'create',{title:'Forge',inspectionId:f.inspection.id,sourceRevision:3,commercial:r.commercial},'forge-create'),code('BINDING_COMMAND_REQUIRED'));
 const noop=(await estimateCommand(db.pool,f.reviewer,'update',{title:'Title only',commercial:r.commercial},'title',r.id,2)).result.record;assert.equal(noop.preparedBy,r.preparedBy);
 const detached=(await estimateCommand(db.pool,f.ctx,'unbind_takeoff',{lineKey:'roof',reason:'Explicitly retain as manual estimating assumption'},'detach',r.id,3)).result.record;const l=detached.commercial.assemblies[0].lines[0];assert.equal(l.takeoffBinding,undefined);assert.equal(l.quantityBasis,'estimated');assert.equal(l.quantity,'10');assert.equal(l.wastePercent,'10');assert.equal(detached.totals.costCents,r.totals.costCents);assert.equal((await estimateRead(db.pool,f.ctx,'versions',{id:r.id})).records[1].snapshot.commercial.assemblies[0].lines[0].takeoffBinding.versionId,r.commercial.assemblies[0].lines[0].takeoffBinding.versionId);
 }finally{await db.close();}
});
test('changed takeoff/source blocks review while approved historic estimates remain unchanged and explicitly refreshable',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db),r=(await estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'bind',f.estimate.id,1)).result.record;await estimateCommand(db.pool,f.ctx,'submit',{reason:'Ready'},'submit',r.id,2);const approved=(await estimateCommand(db.pool,f.reviewer,'approve',{notes:'Reviewed',acknowledgeLoss:false},'approve',r.id,3)).result.record;
 const {jobId,...rev}=f.takeoffCase;await takeoffCommand(db.pool,f.ctx,'revise',{...rev,input:{...rev.input,scale:'2'},reason:'Changed source geometry'},'takeoff-revise',f.takeoff.id,3);const p=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'New quantities'},'takeoff-recompute',f.takeoff.id,4)).result.record;await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:p.resultSha256,notes:'Reviewed new geometry'},'takeoff-review2',f.takeoff.id,5);
 const retained=await estimateRead(db.pool,f.ctx,'get',{id:r.id});assert.equal(retained.state,'approved');assert.equal(retained.totals.costCents,approved.totals.costCents);assert.equal(retained.bindingIssues[0].code,'TAKEOFF_SOURCE_CONFLICT');await estimateCommand(db.pool,f.ctx,'revise',{reason:'Explicitly reopen for new takeoff source'},'revise-estimate',r.id,4);await assert.rejects(estimateCommand(db.pool,f.ctx,'submit',{reason:'Stale'},'stale-submit',r.id,5),code('TAKEOFF_SOURCE_CONFLICT'));
 const rebound=(await estimateCommand(db.pool,f.ctx,'bind_takeoff',{...f.input,takeoffRevision:6,selection:'with_waste',wastePercent:'0'},'rebind',r.id,5)).result.record;assert.equal(rebound.commercial.assemblies[0].lines[0].quantity,'44');
 await uploadDocument(db.pool,f.ctx,{...f.upload,key:'new-document',documentId:f.file.document.id,expectedRevision:1},f.options);await assert.rejects(estimateCommand(db.pool,f.ctx,'submit',{reason:'Stale document'},'stale-doc',r.id,6),code('SOURCE_CONFLICT'));assert.equal((await estimateRead(db.pool,f.ctx,'versions',{id:r.id})).records[3].snapshot.totals.costCents,approved.totals.costCents);await estimateManifest(db.pool,f.ctx);
 }finally{await db.close();}
});
test('scope, action authority, job revision and incompatible lineage fail closed; concurrent binding retains one change',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db);
 for(const ctx of [{...f.ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:f.ctx.grants},{...tenantAOtherEntity,grants:f.ctx.grants}])await assert.rejects(estimateCommand(db.pool,ctx,'bind_takeoff',f.input,'cross',f.estimate.id,1),code('NOT_FOUND'));
 await assert.rejects(estimateCommand(db.pool,{...f.ctx,grants:f.ctx.grants.filter(g=>g!=='estimates:bind-takeoff')},'bind_takeoff',f.input,'no-grant',f.estimate.id,1),code('FORBIDDEN'));
 await editRecord(db.pool,f.ctx,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{name:'New job revision'}});await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'stale-job',f.estimate.id,1),code('JOB_REVISION_CONFLICT'));
 const wrongProperty=(await createRecord(db.pool,f.ctx,{kind:'properties',key:'wrong-property',payload:{customerId:f.customer.id,addressLine1:'Different site',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const otherLead=(await crmCommand(db.pool,f.ctx,'create',{title:'Other property lead',source:'Synthetic',branchId:f.inspection.branchId,customerId:f.customer.id,propertyId:wrongProperty.id,ownerId:f.member.id,stageCode:'qualified',qualificationNote:'Different canonical property'},'other-lead')).result.record;
 const inspection=(await inspectionCommand(db.pool,f.ctx,'create',{title:'Other property inspection',leadId:otherLead.id,inspectorId:f.member.id,scheduledAt:'2026-10-20T15:00:00Z',timeZone:'America/Chicago'},'other-inspection')).result.record;
 await inspectionCommand(db.pool,f.ctx,'update',{observedDate:'2026-10-18',findings:f.findings,answers:f.answers},'other-findings',inspection.id,1);await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Other property'},'other-complete',inspection.id,2);
 const other=(await estimateCommand(db.pool,f.ctx,'create',{title:'Other property estimate',inspectionId:inspection.id,sourceRevision:3,commercial:f.commercial},'other-estimate')).result.record;
 await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',{...f.input,jobRevision:2},'wrong-property',other.id,1),code('TAKEOFF_LINEAGE_MISMATCH'));assert.deepEqual((await estimateRead(db.pool,f.ctx,'takeoff-sources',{id:other.id})).records,[]);
 const racing=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});try{const outcomes=await Promise.allSettled(['race-a','race-b'].map(key=>estimateCommand(racing,f.ctx,'bind_takeoff',{...f.input,jobRevision:2},key,f.estimate.id,1)));assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);}finally{await racing.end();}assert.equal((await estimateRead(db.pool,f.ctx,'versions',{id:f.estimate.id})).records.length,2);
 const limited={...f.ctx,grants:f.ctx.grants.filter(g=>g!=='takeoffs:read')};assert.equal((await estimateRead(db.pool,limited,'get',{id:f.estimate.id})).bindingIssues[0].code,'BINDING_READ_ACCESS_REQUIRED');await assert.rejects(estimateCommand(db.pool,limited,'submit',{reason:'Missing read'},'no-read-submit',f.estimate.id,2),code('FORBIDDEN'));
 }finally{await db.close();}
});
test('failed binding history rolls back quantity changes and receipt, then exact retry succeeds',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db);await db.owner.query("CREATE FUNCTION roof_ops.reject_binding_history() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN IF NEW.action=''bind_takeoff'' THEN RAISE EXCEPTION ''synthetic binding history failure''; END IF; RETURN NEW; END'; CREATE TRIGGER reject_binding_history BEFORE INSERT ON roof_ops.estimate_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_binding_history()");
 try{await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'rollback-bind',f.estimate.id,1));const r=await estimateRead(db.pool,f.ctx,'get',{id:f.estimate.id});assert.equal(r.revision,1);assert.equal(r.commercial.assemblies[0].lines[0].takeoffBinding,undefined);assert.equal((await estimateManifest(db.pool,f.ctx)).receipts.length,1);}finally{await db.owner.query('DROP TRIGGER reject_binding_history ON roof_ops.estimate_version; DROP FUNCTION roof_ops.reject_binding_history()');}
 assert.equal((await estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'rollback-bind',f.estimate.id,1)).replayed,false);
 const limited={...f.ctx,grants:f.ctx.grants.filter(g=>g!=='documents:read')};await assert.rejects(estimateCommand(db.pool,limited,'bind_takeoff',f.input,'rollback-bind',f.estimate.id,1),code('FORBIDDEN'));
 await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.takeoff_version SET snapshot_sha256=repeat('0',64) WHERE takeoff_id=$1 AND number=3",[f.takeoff.id]));await assert.rejects(estimateManifest(db.pool,f.ctx),code('ESTIMATE_BINDING_INTEGRITY'));
 }finally{await db.close();}
});
test('unreviewed or quarantined revised takeoff cannot bind; stale sources block an already submitted estimate approval',async()=>{
 const db=await setupDatabase();try{const f=await bindingFixture(db),bound=(await estimateCommand(db.pool,f.ctx,'bind_takeoff',f.input,'bind',f.estimate.id,1)).result.record;await estimateCommand(db.pool,f.ctx,'submit',{reason:'Ready'},'submit',bound.id,2);
 const quarantine=(await uploadDocument(db.pool,f.ctx,{...f.upload,key:'quarantined',documentId:f.file.document.id,expectedRevision:1})).result;
 await assert.rejects(estimateCommand(db.pool,f.reviewer,'approve',{notes:'Now stale',acknowledgeLoss:false},'stale-approve',bound.id,3),code('SOURCE_CONFLICT'));assert.equal((await estimateRead(db.pool,f.ctx,'get',{id:bound.id})).state,'in_review');
 const {jobId,...input}=f.takeoffCase;await takeoffCommand(db.pool,f.ctx,'revise',{...input,sourceVersionId:quarantine.version.id,reason:'Select quarantined new source'},'new-takeoff',f.takeoff.id,3);
 await estimateCommand(db.pool,f.ctx,'revise',{reason:'New takeoff intake'},'revise',bound.id,3);
 const draft=await estimateRead(db.pool,f.ctx,'get',{id:bound.id});await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',{...f.input,takeoffRevision:4},'not-reviewed',bound.id,draft.revision),code('REVIEW_REQUIRED'));
 }finally{await db.close();}
});
test('a converted job can bind only to its contract lead even when another lead shares the exact property',async()=>{
 const db=await setupDatabase();try{const f=await contractFixture(db),contract=(await f.record()).result.record;await contractCommand(db.pool,f.reviewer,'accept',acceptance(contract),'accept',contract.id,1,f.contractOptions);const conversion=await contractCommand(db.pool,f.ctx,'convert',newJob('BIND-CONVERTED'),'convert',contract.id,2,f.contractOptions),job=conversion.result.job;
 const file=(await uploadDocument(db.pool,f.ctx,{jobId:job.id,key:'converted-plan',filename:'converted-plan.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.7\nSynthetic converted job plan\n%%EOF\n')},{scanner:{name:'synthetic-test',scan:async()=> 'clean'}})).result;
 const takeoff=(await takeoffCommand(db.pool,f.ctx,'create',{title:'Converted takeoff',jobId:job.id,documentId:file.document.id,sourceVersionId:file.version.id,input:takeoffInput(),reason:'Converted job scope'},'takeoff')).result.record,p=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Calculate'},'process',takeoff.id,1)).result.record;await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:p.resultSha256,notes:'Reviewed converted scope'},'review',takeoff.id,2);
 const same=(await estimateCommand(db.pool,f.ctx,'create',{title:'Same lead draft',inspectionId:f.inspection.id,sourceRevision:f.inspection.revision,commercial:f.commercial},'same-estimate')).result.record;
 const input={lineKey:f.commercial.assemblies[0]!.lines[0]!.key,takeoffId:takeoff.id,takeoffRevision:3,jobId:job.id,jobRevision:job.revision,quantityKey:'roof-1',selection:'base',targetUnit:'squares',wastePercent:'0',reason:'Exact converted job association'};assert.equal((await estimateCommand(db.pool,f.ctx,'bind_takeoff',input,'same-bind',same.id,1)).result.record.state,'draft');
 const lead=(await crmCommand(db.pool,f.ctx,'create',{title:'Another scope at same property',source:'Synthetic',duplicateOfId:f.lead.id,branchId:f.lead.branchId,customerId:f.customer.id,propertyId:f.property.id,ownerId:f.member.id,stageCode:'qualified',qualificationNote:'Distinct lead'},'other-lead')).result.record;
 const i=(await inspectionCommand(db.pool,f.ctx,'create',{title:'Other lead inspection',leadId:lead.id,inspectorId:f.member.id,scheduledAt:'2026-10-20T15:00:00Z',timeZone:'America/Chicago'},'other-inspection')).result.record;const answers=Object.fromEntries(i.checklistSnapshot.items.map((x:any)=>[x.key,{state:'observed',note:'Other lead'}]));await inspectionCommand(db.pool,f.ctx,'update',{observedDate:'2026-10-18',findings:f.inspection.findings,answers},'other-findings',i.id,1);await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Other lead reviewed'},'other-complete',i.id,2);
 const other=(await estimateCommand(db.pool,f.ctx,'create',{title:'Other lead estimate',inspectionId:i.id,sourceRevision:3,commercial:f.commercial},'other-estimate')).result.record;await assert.rejects(estimateCommand(db.pool,f.ctx,'bind_takeoff',input,'wrong-lead',other.id,1),code('TAKEOFF_LINEAGE_MISMATCH'));assert.deepEqual((await estimateRead(db.pool,f.ctx,'takeoff-sources',{id:other.id})).records,[]);
 }finally{await db.close();}
});
