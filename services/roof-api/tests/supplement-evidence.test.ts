import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {claimCommand} from '../src/claims/service.js';
import {supplementCommand} from '../src/supplements/service.js';
import {evidenceCommand,evidenceRead,evidenceData} from '../src/supplement-evidence/service.js';
import {supplementEvidenceManifest} from '../src/supplement-evidence/manifest.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {createApp} from '../src/http/app.js';
const claimData={carrier:'Example carrier',claimReference:'SYNTHETIC-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const supplementData={title:'Flashing',reference:'SUP-1',description:'Additional flashing',requestedCents:'12000',responseCents:null,status:'draft',observedDate:'',notes:''};
const data={title:'Photographs',category:'Site',status:'needed',dueDate:'2028-01-01',notes:'Gather after inspection.'};
async function fixture(db:any){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://evidence-test.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants,operator:'test',reason:'Evidence test'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId,branchA2Id],grants},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'evidence-customer',payload:{displayName:'Synthetic evidence customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'evidence-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'evidence-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'EVI-TEST',name:'Synthetic evidence job'}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'evidence-claim')).result.record;
 const supplement=(await supplementCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data:supplementData},'evidence-supplement')).result.record;
 return {ctx,job,claim,supplement,input:{supplementId:supplement.id,supplementRevision:supplement.revision,data}};
}
test('strict manual evidence input accepts explicit future date and rejects invalid fields',()=>{
 assert.equal(evidenceData(data).dueDate,'2028-01-01');assert.equal(evidenceData({...data,dueDate:''}).dueDate,'');
 for(const value of [{...data,title:'  '},{...data,status:'approved'},{...data,dueDate:'2026-02-30'},{...data,category:'x'.repeat(121)},{...data,attachment:'no'}])assert.throws(()=>evidenceData(value),{code:'INVALID_REQUEST'});
});
test('pinned source, stale indication, versions, replay, scope, concurrency and archived job',async()=>{const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:3});try{const f=await fixture(db);
 const first=await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create'),r=first.result.record;assert.equal(first.result.sourceStale,false);assert.equal(r.source.supplementRevision,1);assert.equal(r.source.supplementSnapshot.id,f.supplement.id);assert.deepEqual((await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create')).result,first.result);
 await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',{...f.input,data:{...data,title:'Different'}},'evidence-create'),{code:'IDEMPOTENCY_CONFLICT'});
 await supplementCommand(db.pool,f.ctx,'update',{data:{...supplementData,status:'prepared'}},'supplement-update',f.supplement.id,1);
 assert.equal((await evidenceRead(db.pool,f.ctx,'get',{id:r.id}) as any).sourceStale,true);assert.equal((await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create')).result.sourceStale,true);await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',f.input,'stale'),{code:'REVISION_CONFLICT'});
 const changed={...data,status:'obtained'},updated=await evidenceCommand(db.pool,f.ctx,'update',{data:changed},'evidence-update',r.id,1);assert.equal(updated.result.sourceStale,true);assert.deepEqual(updated.result.record.source,r.source);
 const history:any=await evidenceRead(db.pool,f.ctx,'versions',{id:r.id,limit:1});assert.equal(history.versions[0].snapshot.data.status,'needed');assert.equal(history.nextVersion,1);assert.equal((await evidenceRead(db.pool,f.ctx,'versions',{id:r.id,afterVersion:1}) as any).versions[0].snapshot.data.status,'obtained');assert.equal((await evidenceRead(db.pool,f.ctx,'list',{supplementId:f.supplement.id}) as any).items[0].sourceStale,true);
 const results=await Promise.allSettled(['one','two'].map(key=>evidenceCommand(workers,f.ctx,'update',{data:{...changed,notes:key}},key,r.id,2)));assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&(x as PromiseRejectedResult).reason.code==='REVISION_CONFLICT').length,1);
 await assert.rejects(evidenceRead(db.pool,{...f.ctx,branchIds:[branchA2Id]},'get',{id:r.id}),{code:'NOT_FOUND'});await assert.rejects(evidenceRead(db.pool,{...f.ctx,tenantId:tenantBWriter.tenantId,entityId:tenantBWriter.entityId,branchIds:tenantBWriter.branchIds},'get',{id:r.id}),{code:'FORBIDDEN'});
 await editRecord(db.pool,f.ctx,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{state:'archived'}});await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',{...f.input,supplementRevision:2},'archived'),{code:'JOB_ARCHIVED'});assert.equal((await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create')).replayed,true);
 }finally{await workers.end();await db.close();}});
test('current membership, inactive branch, forced RLS and HTTP boundaries fail closed',async()=>{const db=await setupDatabase();let app:any;try{const f=await fixture(db),r=(await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create')).result.record;
 const foreign=(await withScope(db.pool,tenantBWriter,c=>c.query('SELECT count(*)::int n FROM roof_ops.supplement_evidence'))).rows[0].n;assert.equal(foreign,0);
 const tables=['supplement_evidence','supplement_evidence_version','supplement_evidence_command'];const role=(await db.pool.query(`SELECT r.rolsuper,r.rolbypassrls,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS protected,has_table_privilege(current_user,'roof_ops.supplement_evidence_version','UPDATE,DELETE') AS version_mutation,has_table_privilege(current_user,'roof_ops.supplement_evidence_command','UPDATE,DELETE') AS command_mutation FROM pg_roles r WHERE r.rolname=current_user`,[tables])).rows[0];assert.equal(role.rolsuper,false);assert.equal(role.rolbypassrls,false);assert.equal(role.protected,3);assert.equal(role.version_mutation,false);assert.equal(role.command_mutation,false);
 app=createApp({pool:db.pool,authenticate:async()=>f.ctx});assert.equal((await app.inject('/ready')).statusCode,200);const listed=await app.inject({method:'GET',url:'/v1/supplement-evidence?supplementId='+f.supplement.id,headers:{authorization:'Bearer x'}});assert.equal(listed.statusCode,200);assert.equal(listed.json().items.length,1);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[f.ctx.subject]);await assert.rejects(evidenceRead(db.pool,f.ctx,'get',{id:r.id}),{code:'FORBIDDEN'});await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create'),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'supplements:read') WHERE id=$1",[f.ctx.subject]);await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(evidenceRead(db.pool,f.ctx,'get',{id:r.id}),{code:'NOT_FOUND'});assert.equal((await supplementEvidenceManifest(db.pool,f.ctx)).records.length,1);
 }finally{await app?.close();await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});
test('coherent restore verifies immutable evidence history and detects altered receipts',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create')).result.record;await evidenceCommand(db.pool,f.ctx,'update',{data:{...data,status:'gathering'}},'evidence-update',r.id,1);
 const request:any={kind:'jobs',key:'evidence-restore-job',payload:{branchId:branchAId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'EVI-RESTORE',name:'Restore'}};await createRecord(db.pool,f.ctx,request);const result:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.ctx,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.evidenceMatch,true);assert.equal(result.evidenceRecords,1);assert.equal(result.evidenceVersions,2);
 await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.supplement_evidence_command SET subject='tampered' WHERE record_id=$1 AND key='evidence-create'",[r.id]));await assert.rejects(supplementEvidenceManifest(db.pool,f.ctx),{code:'EVIDENCE_INTEGRITY'});
 }finally{await db.close();}});
test('history read holds stable item root while concurrent edit waits',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{const f=await fixture(db),first=await evidenceCommand(db.pool,f.ctx,'create',f.input,'evidence-create'),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.supplement_evidence_version WHERE record_id=$1 AND number>$2')){pending=evidenceCommand(worker,f.ctx,'update',{data:{...data,notes:'concurrent'}},'race',first.result.record.id,1);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);}
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const history:any=await evidenceRead(wrapped as any,f.ctx,'versions',{id:first.result.record.id});assert.equal(history.versions.length,1);assert.ok(pending);assert.equal((await pending).result.record.revision,2);
 }finally{await worker.end();await db.close();}});
test('evidence creation pins the source while a concurrent supplement update waits',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const f=await fixture(db),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(!pending&&typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2')){pending=supplementCommand(worker,f.ctx,'update',{data:{...supplementData,status:'prepared'}},'race-supplement',f.supplement.id,1);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true,'source update must wait for capture');}
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const created=await evidenceCommand(wrapped as any,f.ctx,'create',f.input,'race-evidence');assert.equal(created.result.record.source.supplementRevision,1);assert.ok(pending);await pending;assert.equal((await evidenceRead(db.pool,f.ctx,'get',{id:created.result.record.id}) as any).sourceStale,true);await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',f.input,'after-race'),{code:'REVISION_CONFLICT'});
 }finally{await worker.end();await db.close();}});
test('membership revocation waits for evidence capture and prevents subsequent writes',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const f=await fixture(db),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(!pending&&typeof args[0]==='string'&&args[0].startsWith('INSERT INTO roof_ops.supplement_evidence(')){pending=worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:write') WHERE id=$1",[f.ctx.subject]);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true,'membership revocation must wait for in-flight capture');}
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 await evidenceCommand(wrapped as any,f.ctx,'create',f.input,'revocation-evidence');assert.ok(pending);await pending;await assert.rejects(evidenceCommand(db.pool,f.ctx,'create',f.input,'after-revocation'),{code:'FORBIDDEN'});
 }finally{await worker.end();await db.close();}});
