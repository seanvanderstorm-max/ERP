import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createApp} from '../src/http/app.js';
import {tenantAWriter} from './helpers/principals.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {takeoffFixture,takeoffInput} from './helpers/takeoff-fixture.js';
import {takeoffCommand,takeoffRead,takeoffManifest} from '../src/takeoffs/service.js';
import {calculateTakeoff} from '../src/takeoffs/calculation.js';
import {uploadDocument,retireDocument} from '../src/documents/service.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {setTimeout as delay} from 'node:timers/promises';
const code=(s:string)=>(e:any)=>e.code===s;
test('protected takeoff intake route is available',async()=>{
 const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:async()=>({...tenantAWriter,grants:[...operatingGrants]})});
 try{const r=await app.inject({method:'GET',url:'/v1/takeoffs'});assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().records,[]);}finally{await app.close();await db.close();}
});
test('takeoff arithmetic uses exact dimensions, squared scale, unit conversion, triangle division and single waste rounding',()=>{
 const p=takeoffInput();let r=calculateTakeoff(p);assert.equal(r.lines[0].baseQuantity,'1000');assert.equal(r.lines[0].quantityWithWaste,'1100');assert.equal(r.fieldVerified,false);
 p.scale='2';p.lines[0]!.method='triangle';r=calculateTakeoff(p);assert.equal(r.lines[0].baseQuantity,'2000');
 const line={...p.lines[0],method:'rectangle',unit:'m',length:'3.048',width:'3.048',wastePercent:'0'};
 assert.equal(calculateTakeoff({...p,scale:'1',lines:[line]}).lines[0].baseQuantity,'100');
 assert.equal(calculateTakeoff({...p,scale:'100',lines:[{...line,method:'manual',unit:'square',quantity:'12.5',length:null,width:null}]}).lines[0].baseQuantity,'1250');
 assert.equal(calculateTakeoff({...p,scale:'1',lines:[{...line,unit:'in',length:'12',width:'12',wastePercent:'7.5'}]}).lines[0].quantityWithWaste,'1.075');
 for(const value of ['0','-1','1e2','1.1234567',2])assert.throws(()=>calculateTakeoff({...p,scale:value}));
 assert.throws(()=>calculateTakeoff({...p,lines:[{...line,unit:'sqft'}]}));assert.throws(()=>calculateTakeoff({...p,lines:[line,{...line}]}));assert.throws(()=>calculateTakeoff({...p,lines:[{...line,wastePercent:'100.1'}]}));
});
test('takeoff workflow persists exact sources, independent review, handoff and replay without financial side effects',async()=>{
 const db=await setupDatabase();try{
 const f=await takeoffFixture(db);let ctx=f.ctx;const app=createApp({pool:db.pool,authenticate:async()=>ctx});
 try{const send=(suffix:string,payload:any,rev?:number,key:string=randomUUID())=>app.inject({method:'POST',url:'/v1/takeoffs'+suffix,payload,headers:{'idempotency-key':key,...(rev?{'if-match':String(rev)}:{})}});
 const first=await send('',f.input,undefined,'create');assert.equal(first.statusCode,201,first.body);const r=first.json().record;
 assert.equal((await send('',f.input,undefined,'create')).json().record.id,r.id);assert.equal((await send('',{...f.input,title:'Different'},undefined,'create')).statusCode,409);
 assert.equal((await app.inject({url:'/v1/takeoffs/'+r.id+'/handoff'})).statusCode,409);
 const processed=await send('/'+r.id+'/process',{reason:'Preflight and calculate'},1,'process');assert.equal(processed.statusCode,200,processed.body);const p=processed.json().record;assert.equal(p.result.lines[0].baseQuantity,'1000');
 assert.equal((await send('/'+r.id+'/process',{reason:'Preflight and calculate'},1,'process')).json().record.revision,2);
 assert.equal((await send('/'+r.id+'/review',{resultSha256:p.resultSha256,notes:'Review'},2)).statusCode,403);
 ctx=f.reviewer;assert.equal((await send('/'+r.id+'/review',{resultSha256:'0'.repeat(64),notes:'Review'},2)).statusCode,409);
 const reviewed=await send('/'+r.id+'/review',{resultSha256:p.resultSha256,notes:'Reviewed source, unit, scale and limitations'},2,'review');assert.equal(reviewed.statusCode,200,reviewed.body);
 const h=(await app.inject({url:'/v1/takeoffs/'+r.id+'/handoff'})).json();assert.equal(h.artifact.quantities[0].quantityWithWaste,'1100');assert.equal(h.artifact.financialEffect,'none');assert.equal(h.artifact.fieldVerified,false);
 const m=await takeoffManifest(db.pool,ctx);assert.equal(m.versions.length,3);assert.equal(m.receipts.length,3);await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.takeoff_version')),/permission denied/);
 const revised=await send('/'+r.id+'/revise',{...f.input,jobId:undefined,title:'Explicit revised inputs',input:{...f.input.input,scale:'2'},reason:'New scale declared'},3);assert.equal(revised.statusCode,200,revised.body);assert.equal(revised.json().record.result,null);assert.equal(revised.json().record.reviewedBy,null);
 assert.equal((await takeoffRead(db.pool,ctx,'versions',{id:r.id})).records[2].snapshot.result.lines[0].baseQuantity,'1000');
 const counts=await withScope(db.pool,ctx,async c=>(await c.query('SELECT (SELECT count(*)::int FROM roof_ops.estimate) AS estimates,(SELECT count(*)::int FROM roof_ops.contract) AS contracts,(SELECT count(*)::int FROM roof_ops.job) AS jobs')).rows[0]);assert.deepEqual(counts,{estimates:0,contracts:0,jobs:1});
 }finally{await app.close();}
 }finally{await db.close();}
});
test('quarantined sources fail durably without invented results; retries are bounded and deduplicated',async()=>{
 const db=await setupDatabase();try{const f=await takeoffFixture(db,false),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;
 for(let n=1;n<=3;n++){const p=await takeoffCommand(db.pool,f.ctx,'process',{reason:'Retry scanner gate'},'process-'+n,r.id,n);assert.equal(p.result.record.state,'failed');assert.equal(p.result.record.failure,'DOCUMENT_QUARANTINED');assert.equal(p.result.record.result,null);}
 await assert.rejects(takeoffCommand(db.pool,f.ctx,'process',{reason:'Fourth attempt'},'fourth',r.id,4),code('INVALID_STATE'));assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:r.id})).records.length,4);
 }finally{await db.close();}
});
test('new document versions block review/export; explicit rebase retains original source and calculations',async()=>{
 const db=await setupDatabase();try{const f=await takeoffFixture(db),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;
 const p=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Compute'},'process',r.id,1)).result.record;
 const newer=(await uploadDocument(db.pool,f.ctx,{...f.upload,key:'new-source',documentId:f.file.document.id,expectedRevision:1,bytes:Buffer.from('%PDF-1.7\nChanged source\n%%EOF\n')},f.options)).result;
 await assert.rejects(takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:p.resultSha256,notes:'Stale'},'stale',r.id,2),code('SOURCE_CONFLICT'));
 assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:r.id})).sourceIssue,'SOURCE_CONFLICT');
 const {jobId,...rev}=f.input;await takeoffCommand(db.pool,f.ctx,'revise',{...rev,sourceVersionId:newer.version.id,reason:'Explicitly select new version'},'rebase',r.id,2);
 const computed=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Recompute'},'compute',r.id,3)).result.record;await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:computed.resultSha256,notes:'Rechecked new version'},'review',r.id,4);
 await retireDocument(db.pool,f.ctx,f.job.id,f.file.document.id,2);await assert.rejects(takeoffRead(db.pool,f.ctx,'handoff',{id:r.id}),code('SOURCE_UNAVAILABLE'));
 assert.equal((await takeoffManifest(db.pool,f.ctx)).versions[0].snapshot.sourceSnapshot.sha256,f.file.version.sha256);
 }finally{await db.close();}
});
test('takeoff authorization, branch/entity isolation, stale edits and concurrent processing retain one revision',async()=>{
 const db=await setupDatabase();try{const f=await takeoffFixture(db),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;
 for(const ctx of [{...f.ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:f.ctx.grants},{...tenantAOtherEntity,grants:f.ctx.grants}]){await assert.rejects(takeoffRead(db.pool,ctx,'get',{id:r.id}),code('NOT_FOUND'));assert.deepEqual((await takeoffRead(db.pool,ctx,'list')).records,[]);}
 await assert.rejects(takeoffCommand(db.pool,{...f.ctx,grants:f.ctx.grants.filter(g=>g!=='takeoffs:process')},'process',{reason:'Unauthorized'},'none',r.id,1),code('FORBIDDEN'));
 const outcomes=await Promise.allSettled(['a','b'].map(key=>takeoffCommand(db.pool,f.ctx,'process',{reason:'Race'},key,r.id,1)));assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:r.id})).records.length,2);
 await assert.rejects(takeoffCommand(db.pool,f.ctx,'review',{resultSha256:'0'.repeat(64),notes:'Old'},'old',r.id,1),code('REVISION_CONFLICT'));
 }finally{await db.close();}
});
test('a job archived while takeoff preflight waits on its lock cannot produce quantities',async()=>{
 const db=await setupDatabase(),racing=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2,application_name:'roof_takeoff_archive_race'});let release!:()=>void;
 try{const f=await takeoffFixture(db),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;let locked!:()=>void;const acquired=new Promise<void>(resolve=>locked=resolve),gate=new Promise<void>(resolve=>release=resolve);
 const archive=withScope(db.owner,f.ctx,async c=>{await c.query("UPDATE roof_ops.job SET state='archived',revision=revision+1 WHERE id=$1",[f.job.id]);locked();await gate;});await acquired;
 const processing=takeoffCommand(racing,f.ctx,'process',{reason:'Archive race'},'race',r.id,1);
 let blocked=false;for(let n=0;n<100;n++){const rows=(await racing.query("SELECT pid FROM pg_stat_activity WHERE application_name='roof_takeoff_archive_race' AND cardinality(pg_blocking_pids(pid))>0")).rows;if(rows.length){blocked=true;break;}await delay(20);}
 release();await archive;const result=await processing;assert.equal(blocked,true,'Preflight must actually wait on the archive lock');assert.equal(result.result.record.state,'failed');assert.equal(result.result.record.failure,'JOB_ARCHIVED');assert.equal(result.result.record.result,null);
 }finally{release?.();await racing.end();await db.close();}
});
test('title-only/no-op revisions preserve the actual preparer; failed history writes roll back every command change',async()=>{
 const db=await setupDatabase();try{const f=await takeoffFixture(db),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;const {jobId,...revision}=f.input;
 const revised=(await takeoffCommand(db.pool,f.reviewer,'revise',{...revision,title:'Title only',reason:'No quantity change'},'title',r.id,1)).result.record;assert.equal(revised.preparedBy,f.ctx.subject);
 const p=(await takeoffCommand(db.pool,f.reviewer,'process',{reason:'Compute'},'process',r.id,2)).result.record;await assert.rejects(takeoffCommand(db.pool,f.ctx,'review',{resultSha256:p.resultSha256,notes:'Still self review'},'self',r.id,3),code('SEPARATE_REVIEWER_REQUIRED'));
 await db.owner.query("CREATE FUNCTION roof_ops.reject_takeoff_history() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''synthetic history failure''; END'; CREATE TRIGGER reject_takeoff_history BEFORE INSERT ON roof_ops.takeoff_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_takeoff_history()");
 try{await assert.rejects(takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:p.resultSha256,notes:'Valid review but failed persistence'},'rollback',r.id,3));assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:r.id})).revision,3);assert.equal((await takeoffManifest(db.pool,f.ctx)).receipts.length,3);}finally{await db.owner.query('DROP TRIGGER reject_takeoff_history ON roof_ops.takeoff_version; DROP FUNCTION roof_ops.reject_takeoff_history()');}
 const reviewed=await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:p.resultSha256,notes:'Valid review but failed persistence'},'rollback',r.id,3);assert.equal(reviewed.result.record.state,'reviewed');
 await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.takeoff_version SET snapshot_sha256=repeat('0',64) WHERE takeoff_id=$1 AND number=1",[r.id]));await assert.rejects(takeoffManifest(db.pool,f.ctx),code('TAKEOFF_INTEGRITY'));
 }finally{await db.close();}
});
