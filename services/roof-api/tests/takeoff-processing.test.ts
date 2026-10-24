import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {takeoffFixture} from './helpers/takeoff-fixture.js';
import {takeoffCommand} from '../src/takeoffs/service.js';
import {createApp} from '../src/http/app.js';
import {processingFixture} from './helpers/processing-fixture.js';
import {processingCommand,processingRead,claimProcessingTask,executeProcessingLease,runProcessingTask,runNextProcessingTask,processingManifest} from '../src/takeoffs/processing.js';
import {takeoffRead,takeoffManifest} from '../src/takeoffs/service.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
import {setTimeout as delay} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import type {RequestContext} from '../src/auth/context.js';
const code=(v:string)=>(e:any)=>e.code===v;
function barrier(){let release!:()=>void,entered!:()=>void;const ready=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);return {ready,release,afterCompute:async()=>{entered();await gate;}};}
test('protected durable takeoff processing status route exists',async()=>{
 const db=await setupDatabase();let app;try{const f=await takeoffFixture(db),r=(await takeoffCommand(db.pool,f.ctx,'create',f.input,'takeoff')).result.record;app=createApp({pool:db.pool,authenticate:async()=>f.ctx});const response=await app.inject({url:'/v1/takeoffs/'+r.id+'/processing'});assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().records,[]);}finally{await app?.close();await db.close();}
});
test('durable API pins a real geometry input, isolates worker authority and publishes exactly one review-ready version',async()=>{
 const db=await setupDatabase();let app;try{const f=await processingFixture(db,{geometry:true});let ctx:RequestContext=f.ctx;app=createApp({pool:db.pool,authenticate:async()=>ctx});const body={reason:'Queue exact reviewed-source geometry inputs'};
 const queued=await app.inject({method:'POST',url:'/v1/takeoffs/'+f.takeoff.id.toUpperCase()+'/processing',headers:{'idempotency-key':'enqueue','if-match':'1'},payload:body});assert.equal(queued.statusCode,201,queued.body);const task=queued.json().task;assert.equal(task.state,'queued');assert.equal(task.inputRevision,1);assert.equal(task.sourceSha256,f.file.version.sha256);assert.equal(task.inputSnapshot,undefined);assert.equal(task.leaseId,undefined);
 assert.deepEqual((await app.inject({method:'POST',url:'/v1/takeoffs/'+f.takeoff.id+'/processing',headers:{'idempotency-key':'enqueue','if-match':'1'},payload:body})).json(),queued.json());assert.equal((await app.inject({method:'POST',url:'/v1/takeoff-processing/'+task.id+'/run',payload:{}})).statusCode,403);
 await assert.rejects(takeoffCommand(db.pool,f.ctx,'process',{reason:'Cannot bypass queued task'},'legacy',f.takeoff.id,1),code('PROCESSING_ACTIVE'));
 ctx=f.worker;const ran=await app.inject({method:'POST',url:'/v1/takeoff-processing/'+task.id+'/run',payload:{}});assert.equal(ran.statusCode,200,ran.body);const result=ran.json();assert.equal(result.task.state,'succeeded');assert.equal(result.record.state,'review_ready');assert.equal(result.record.result.lines[0].baseQuantity,'1083.333333');assert.equal(result.record.preparedBy,f.ctx.subject);assert.equal(result.task.attempts,1);assert.ok(Number(result.task.lastDurationMs)>=0);assert.ok(Number(result.task.lastQueueMs)>=0);
 assert.equal((await app.inject({method:'POST',url:'/v1/takeoff-processing/'+task.id+'/run',payload:{result:{lines:[]}}})).statusCode,400);assert.equal((await runProcessingTask(db.pool,f.worker,task.id)).task.state,'succeeded');assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:f.takeoff.id})).records.length,2);
 await assert.rejects(takeoffCommand(db.pool,f.ctx,'review',{resultSha256:result.record.resultSha256,notes:'Self'},'self',f.takeoff.id,2),code('SEPARATE_REVIEWER_REQUIRED'));await takeoffCommand(db.pool,f.reviewer,'review',{resultSha256:result.record.resultSha256,notes:'Independent source and geometry review'},'review',f.takeoff.id,2);
 const history=await processingRead(db.pool,f.ctx,'events',{id:task.id});assert.deepEqual(history.records.map((r:any)=>r.action),['enqueue','claim','succeed']);assert.equal(history.records[1].snapshot.leaseId,undefined);await takeoffManifest(db.pool,f.ctx);await processingManifest(db.pool,f.ctx);await assert.rejects(withScope(db.pool,f.ctx,c=>c.query('DELETE FROM roof_ops.takeoff_task_event')),/permission denied/);
 }finally{await app?.close();await db.close();}
});
test('parallel claims and duplicate completions fence leases and retain one calculation, history and receipt',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Concurrent calculation'},'enqueue')).result.task;
 const claims=await Promise.all([1,2].map(()=>claimProcessingTask(parallel,f.worker,task.id)));assert.equal(claims.filter(r=>r.lease).length,1);const lease=claims.find(r=>r.lease)!.lease!;
 const gate=barrier(),one=executeProcessingLease(parallel,f.worker,lease,{afterCompute:gate.afterCompute});await gate.ready;const two=await executeProcessingLease(parallel,f.worker,lease);gate.release();const first=await one;assert.equal(two.task.state,'succeeded');assert.equal(first.replayed,true);assert.equal((await takeoffRead(db.pool,f.ctx,'versions',{id:f.takeoff.id})).records.length,2);assert.equal((await processingRead(db.pool,f.ctx,'events',{id:task.id})).records.length,3);
 }finally{await parallel.end();await db.close();}
});
test('cancellation and takeoff revision fence computed results before publication',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Cancel race'},'enqueue')).result.task,claim=await claimProcessingTask(db.pool,f.worker,task.id),gate=barrier();const working=executeProcessingLease(db.pool,f.worker,claim.lease!,{afterCompute:gate.afterCompute});await gate.ready;
 const cancelled=await processingCommand(db.pool,f.ctx,'cancel',task.id,2,{reason:'Explicitly stop before publication'},'cancel');assert.equal(cancelled.result.task.state,'cancelled');gate.release();assert.equal((await working).fenced,true);assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).revision,1);
 const {jobId,...revision}=f.input;await takeoffCommand(db.pool,f.ctx,'revise',{...revision,reason:'New generation after cancellation'},'revise',f.takeoff.id,1);const next=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,2,{reason:'Second generation'},'enqueue2')).result.task,lease=(await claimProcessingTask(db.pool,f.worker,next.id)).lease!;
 await takeoffCommand(db.pool,f.ctx,'revise',{...revision,title:'Newer takeoff title',reason:'Input generation supersedes active processing'},'revise2',f.takeoff.id,2);assert.equal((await processingRead(db.pool,f.ctx,'get',{id:next.id})).state,'cancelled');assert.equal((await executeProcessingLease(db.pool,f.worker,lease)).fenced,true);assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).result,null);
 }finally{await db.close();}
});
test('source change, requestor revocation and worker revocation between calculation and finalize never publish',async()=>{
 for(const scenario of ['source','requestor','worker']){const db=await setupDatabase();try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Boundary race '+scenario},'enqueue')).result.task,lease=(await claimProcessingTask(db.pool,f.worker,task.id)).lease!,gate=barrier(),work=executeProcessingLease(db.pool,f.worker,lease,{afterCompute:gate.afterCompute});await gate.ready;
 if(scenario==='source')await uploadDocument(db.pool,f.ctx,{...f.upload,key:'changed-source',documentId:f.file.document.id,expectedRevision:1},f.options);else await db.owner.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[scenario==='worker'?f.workerId:f.humanId,[]]);gate.release();if(scenario==='worker')await assert.rejects(work,code('FORBIDDEN'));else assert.equal((await work).task.state,'failed');assert.equal((await takeoffRead(db.pool,f.reviewer,'get',{id:f.takeoff.id})).revision,1);assert.equal((await takeoffRead(db.pool,f.reviewer,'get',{id:f.takeoff.id})).result,null);
 }finally{await db.close();}}
});
test('actual child worker crash and expired lease recover with a new fenced attempt',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Crash recovery'},'enqueue')).result.task;
 const crash=spawnSync(process.execPath,['dist/tests/helpers/crash-processing-worker.js',f.workerId,task.id],{encoding:'utf8',env:process.env,timeout:10000});assert.equal(crash.status,17,crash.stderr);assert.match(crash.stdout,/LEASE_COMMITTED/);assert.equal((await processingRead(db.pool,f.ctx,'get',{id:task.id})).state,'processing');await delay(1100);
 const lease=(await claimProcessingTask(db.pool,f.worker,task.id)).lease!;const result=await executeProcessingLease(db.pool,f.worker,lease);assert.equal(result.task.attempts,2);assert.equal(result.task.state,'succeeded');assert.deepEqual((await processingRead(db.pool,f.ctx,'events',{id:task.id})).records.map((e:any)=>e.action),['enqueue','claim','reclaim','succeed']);
 }finally{await db.close();}
});
test('bounded real worker timeouts retry explicitly and stop after three attempts without invented quantities',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Bounded recovery'},'enqueue')).result.task;let latest=task;
 for(let n=1;n<=3;n++){const claim=await claimProcessingTask(db.pool,f.worker,task.id);const outcome=await executeProcessingLease(db.pool,f.worker,claim.lease!,{timeoutMs:1});latest=outcome.task;assert.equal(latest.state,'failed');assert.equal(latest.errorCode,'ENGINE_TIMEOUT');assert.equal(latest.attempts,n);assert.equal(latest.retryable,n<3);if(n<3)latest=(await processingCommand(db.pool,f.ctx,'retry',task.id,latest.revision,{reason:'Explicit retry after transient engine timeout'},'retry-'+n)).result.task;}
 await assert.rejects(processingCommand(db.pool,f.ctx,'retry',task.id,latest.revision,{reason:'Fourth attempt'},'fourth'),code('RETRY_NOT_AVAILABLE'));assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).revision,1);assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).result,null);
 }finally{await db.close();}
});
test('quarantined sources and current scope/authority fail closed; ordinary users cannot work and workers cannot enqueue',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db,{clean:false}),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Retain failed source gate'},'enqueue')).result.task;const result=await runNextProcessingTask(db.pool,f.worker);assert.equal(result!.task.errorCode,'DOCUMENT_QUARANTINED');assert.equal(result!.task.state,'failed');assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).result,null);
 for(const ctx of [{...f.ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:f.ctx.grants},{...tenantAOtherEntity,grants:f.ctx.grants}])await assert.rejects(processingRead(db.pool,ctx,'get',{id:task.id}),code('NOT_FOUND'));
 await assert.rejects(claimProcessingTask(db.pool,f.ctx,task.id),code('FORBIDDEN'));await assert.rejects(processingCommand(db.pool,f.worker,'enqueue',f.takeoff.id,1,{reason:'No human authority'},'worker-enqueue'),code('FORBIDDEN'));
 await db.owner.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[f.humanId,[]]);await assert.rejects(processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Retain failed source gate'},'enqueue'),code('FORBIDDEN'));
 }finally{await db.close();}
});


test('lease expiry while source preflight waits on a job lock fences publication and old completion',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});let lock;
 try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Blocked source lock'},'enqueue')).result.task,lease=(await claimProcessingTask(db.pool,f.worker,task.id,1000)).lease!,gate=barrier();
 lock=await parallel.connect();await lock.query('BEGIN');await lock.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);await lock.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[f.job.id]);
 const work=executeProcessingLease(parallel,f.worker,lease,{afterCompute:gate.afterCompute});await gate.ready;gate.release();await delay(1200);await lock.query('COMMIT');lock.release();lock=undefined;
 assert.equal((await work).fenced,true);assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).revision,1);const fresh=(await claimProcessingTask(parallel,f.worker,task.id)).lease!;assert.equal((await executeProcessingLease(parallel,f.worker,lease)).fenced,true);assert.equal((await executeProcessingLease(parallel,f.worker,fresh)).task.state,'succeeded');await processingManifest(db.pool,f.ctx);
 }finally{if(lock){await lock.query('ROLLBACK');lock.release();}await parallel.end();await db.close();}
});

test('worker and requestor revocation serialize behind publication membership locks',async()=>{
 for(const who of ['worker','requestor']){const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});let lock;try{
 const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Serialize revocation'},'enqueue')).result.task,lease=(await claimProcessingTask(db.pool,f.worker,task.id)).lease!,gate=barrier();lock=await parallel.connect();await lock.query('BEGIN');await lock.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);await lock.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[f.job.id]);const work=executeProcessingLease(parallel,f.worker,lease,{afterCompute:gate.afterCompute});await gate.ready;gate.release();
 // Observe the finalizer blocked on the source lock after both membership checks.
 for(let n=0;n<100;n++){if(Number((await db.owner.query("SELECT count(*) AS n FROM pg_locks WHERE NOT granted")).rows[0].n)>0)break;await delay(10);if(n===99)throw Error('Finalizer did not reach source lock');}
 let revoked=false;const revoke=db.owner.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[who==='worker'?f.workerId:f.humanId,[]]).then(()=>{revoked=true;});await delay(100);assert.equal(revoked,false,'Revocation must wait for the checked publication transaction');await lock.query('COMMIT');lock.release();lock=undefined;assert.equal((await work).task.state,'succeeded');await revoke;assert.equal(revoked,true);await assert.rejects(who==='worker'?claimProcessingTask(db.pool,f.worker,task.id):processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Revoked'},'enqueue'),code('FORBIDDEN'));
 }finally{if(lock){await lock.query('ROLLBACK');lock.release();}await parallel.end();await db.close();}}
});

test('bounded concurrent manual and geometry throughput retains measured queue and calculation timings',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});try{const f=await processingFixture(db,{geometry:true}),tasks=[];for(let n=0;n<6;n++){const r=n===0?f.takeoff:(await takeoffCommand(db.pool,f.ctx,'create',{...f.input,title:'Measured task '+n},'measured-'+n)).result.record;tasks.push((await processingCommand(db.pool,f.ctx,'enqueue',r.id,1,{reason:'Bounded synthetic measurement'},'queue-'+n)).result.task);}
 const started=performance.now();for(let n=0;n<tasks.length;n+=2)await Promise.all(tasks.slice(n,n+2).map(t=>runProcessingTask(parallel,f.worker,t.id)));const m=await processingManifest(db.pool,f.ctx);assert.equal(m.tasks.filter(t=>t.state==='succeeded').length,6);assert.equal(m.events.length,18);assert.ok(m.tasks.every(t=>Number(t.last_queue_ms)>=0&&Number(t.last_duration_ms)>0&&t.attempts===1));console.log(JSON.stringify({syntheticProcessingMeasurement:{tasks:6,concurrency:2,elapsedMs:Math.round(performance.now()-started),queueMs:m.tasks.map(t=>Number(t.last_queue_ms)),calculationMs:m.tasks.map(t=>Number(t.last_duration_ms)),externalEffects:0}}));
 }finally{await parallel.end();await db.close();}
});


test('failed task history atomically rolls back quantity publication and its receipt before exact lease retry',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db),task=(await processingCommand(db.pool,f.ctx,'enqueue',f.takeoff.id,1,{reason:'Atomic publication'},'enqueue')).result.task,lease=(await claimProcessingTask(db.pool,f.worker,task.id)).lease!;
 await db.owner.query("CREATE FUNCTION roof_ops.reject_processing_history() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN IF NEW.action=''succeed'' THEN RAISE EXCEPTION ''synthetic history failure''; END IF; RETURN NEW; END'; CREATE TRIGGER reject_processing_history BEFORE INSERT ON roof_ops.takeoff_task_event FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_processing_history()");
 try{await assert.rejects(executeProcessingLease(db.pool,f.worker,lease));assert.equal((await takeoffRead(db.pool,f.ctx,'get',{id:f.takeoff.id})).revision,1);assert.equal((await processingRead(db.pool,f.ctx,'get',{id:task.id})).state,'processing');assert.equal((await takeoffManifest(db.pool,f.ctx)).receipts.length,1);assert.equal((await processingManifest(db.pool,f.ctx)).events.length,2);}finally{await db.owner.query('DROP TRIGGER reject_processing_history ON roof_ops.takeoff_task_event; DROP FUNCTION roof_ops.reject_processing_history()');}
 assert.equal((await executeProcessingLease(db.pool,f.worker,lease)).task.state,'succeeded');assert.equal((await takeoffManifest(db.pool,f.ctx)).receipts.length,2);await processingManifest(db.pool,f.ctx);
 }finally{await db.close();}
});

test('membership lock helper is scoped and grants no runtime identity mutation',async()=>{
 const db=await setupDatabase();try{const f=await processingFixture(db);assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT id FROM roof_ops.lock_processing_member($1)',[f.workerId]))).rowCount,1);assert.equal((await withScope(db.pool,{...tenantBWriter,grants:f.ctx.grants},c=>c.query('SELECT id FROM roof_ops.lock_processing_member($1)',[f.workerId]))).rowCount,0);await assert.rejects(db.pool.query('UPDATE roof_ops.identity_member SET grants=$1 WHERE id=$2',[[],f.workerId]),/permission denied/);assert.equal((await db.pool.query("SELECT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid='roof_ops.lock_processing_member(uuid)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') AS allowed")).rows[0].allowed,false);
 }finally{await db.close();}
});
