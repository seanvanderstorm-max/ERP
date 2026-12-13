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
import {supplementCommand,supplementRead,supplementData} from '../src/supplements/service.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {createApp} from '../src/http/app.js';
const claimData={carrier:'Example carrier',claimReference:'SYNTHETIC-CLAIM',lossDate:'2026-01-01',adjusterName:'Alex',adjusterContact:'555-0100',status:'reported',notes:'Customer reported damage.'};
const data={title:'Flashing',reference:'SUP-1',description:'Additional flashing',requestedCents:'999999999999999',responseCents:null,status:'draft',observedDate:'',notes:'Observed internally.'};
async function fixture(db:any){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://supplement-test.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants,operator:'test',reason:'Supplement test'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId,branchA2Id],grants},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'supp-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'supp-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'supp-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'SUP-TEST',name:'Synthetic job'}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'claim')).result.record;
 return {ctx,job,claim,input:{claimId:claim.id,claimRevision:claim.revision,data}};
}
test('canonical cent strings, exact payload, date and manual status are required',()=>{
 for(const v of [-1,0,1.2,'-1','1.0','01','', '1000000000000000',{},'1e3'])assert.throws(()=>supplementData({...data,requestedCents:v}),{code:'INVALID_REQUEST'});
 for(const v of [undefined,-1,'01'])assert.throws(()=>supplementData({...data,responseCents:v}),{code:'INVALID_REQUEST'});
 for(const d of [{...data,extra:1},{...data,status:'approved'},{...data,observedDate:'2026-02-30'},{...data,observedDate:'2999-01-01'}])assert.throws(()=>supplementData(d),{code:'INVALID_REQUEST'});
 assert.equal(supplementData({...data,responseCents:'0'}).responseCents,'0');assert.equal(supplementData(data).responseCents,null);
});
test('frozen claim source, stale indication, versions, replay, scope and concurrency',async()=>{const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:3});try{const f=await fixture(db);
 const first=await supplementCommand(db.pool,f.ctx,'create',f.input,'create'),r=first.result.record;assert.equal(first.result.sourceStale,false);assert.equal(r.source.claimRevision,1);assert.equal(r.data.requestedCents,'999999999999999');assert.equal(r.data.responseCents,null);
 assert.deepEqual((await supplementCommand(db.pool,f.ctx,'create',f.input,'create')).result,first.result);
 await assert.rejects(supplementCommand(db.pool,f.ctx,'create',{...f.input,data:{...data,requestedCents:'0'}},'create'),{code:'IDEMPOTENCY_CONFLICT'});
 await claimCommand(db.pool,f.ctx,'update',{data:{...claimData,status:'under_review'}},'claim-update',f.claim.id,1);
 assert.equal((await supplementRead(db.pool,f.ctx,'get',{id:r.id}) as any).sourceStale,true);assert.equal((await supplementCommand(db.pool,f.ctx,'create',f.input,'create')).result.sourceStale,true);
 await assert.rejects(supplementCommand(db.pool,f.ctx,'create',f.input,'stale-source'),{code:'REVISION_CONFLICT'});
 const changed={...data,status:'response_received',responseCents:'0'},updated=await supplementCommand(db.pool,f.ctx,'update',{data:changed},'update',r.id,1);assert.equal(updated.result.sourceStale,true);assert.deepEqual(updated.result.record.source,r.source);
 const history:any=await supplementRead(db.pool,f.ctx,'versions',{id:r.id,limit:1});assert.equal(history.versions[0].snapshot.data.responseCents,null);assert.equal(history.nextVersion,1);assert.equal((await supplementRead(db.pool,f.ctx,'versions',{id:r.id,afterVersion:1}) as any).versions[0].snapshot.data.responseCents,'0');
 assert.equal((await supplementRead(db.pool,f.ctx,'list',{claimId:f.claim.id}) as any).items[0].sourceStale,true);
 const results=await Promise.allSettled(['one','two'].map(key=>supplementCommand(workers,f.ctx,'update',{data:{...changed,notes:key}},key,r.id,2)));assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&(x as PromiseRejectedResult).reason.code==='REVISION_CONFLICT').length,1);
 const narrow={...f.ctx,branchIds:[branchA2Id]};await assert.rejects(supplementRead(db.pool,narrow,'get',{id:r.id}),{code:'NOT_FOUND'});await assert.rejects(supplementRead(db.pool,{...f.ctx,tenantId:tenantBWriter.tenantId,entityId:tenantBWriter.entityId,branchIds:tenantBWriter.branchIds},'get',{id:r.id}),{code:'FORBIDDEN'});
 await editRecord(db.pool,f.ctx,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{state:'archived'}});await assert.rejects(supplementCommand(db.pool,f.ctx,'create',{...f.input,claimRevision:2},'archived'),{code:'JOB_ARCHIVED'});assert.equal((await supplementCommand(db.pool,f.ctx,'create',f.input,'create')).replayed,true);
 }finally{await workers.end();await db.close();}});
test('membership revocation, inactive branch and forced RLS fail closed',async()=>{const db=await setupDatabase();let app:any;try{const f=await fixture(db),r=(await supplementCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;
 const foreign=(await withScope(db.pool,tenantBWriter,c=>c.query('SELECT count(*)::int n FROM roof_ops.insurance_supplement'))).rows[0].n;assert.equal(foreign,0);
 const tables=['insurance_supplement','insurance_supplement_version','insurance_supplement_command'];const role=(await db.pool.query(`SELECT r.rolsuper,r.rolbypassrls,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS protected,has_table_privilege(current_user,'roof_ops.insurance_supplement_version','UPDATE,DELETE') AS version_mutation,has_table_privilege(current_user,'roof_ops.insurance_supplement_command','UPDATE,DELETE') AS command_mutation FROM pg_roles r WHERE r.rolname=current_user`,[tables])).rows[0];assert.equal(role.rolsuper,false);assert.equal(role.rolbypassrls,false);assert.equal(role.protected,3);assert.equal(role.version_mutation,false);assert.equal(role.command_mutation,false);
 app=createApp({pool:db.pool,authenticate:async()=>f.ctx});assert.equal((await app.inject('/ready')).statusCode,200);
 const listed=await app.inject({method:'GET',url:'/v1/supplements?claimId='+f.claim.id,headers:{authorization:'Bearer x'}});assert.equal(listed.statusCode,200);assert.equal(listed.json().items.length,1);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[f.ctx.subject]);await assert.rejects(supplementRead(db.pool,f.ctx,'get',{id:r.id}),{code:'FORBIDDEN'});await assert.rejects(supplementCommand(db.pool,f.ctx,'create',f.input,'create'),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'supplements:read') WHERE id=$1",[f.ctx.subject]);await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(supplementRead(db.pool,f.ctx,'get',{id:r.id}),{code:'NOT_FOUND'});assert.equal((await supplementsManifest(db.pool,f.ctx)).records.length,1);
 }finally{await app?.close();await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});
test('recovery checks full immutable history and catches altered source or receipts',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await supplementCommand(db.pool,f.ctx,'create',f.input,'create')).result.record;await supplementCommand(db.pool,f.ctx,'update',{data:{...data,requestedCents:'101'}},'update',r.id,1);
 const request:any={kind:'jobs',key:'supp-restore-job',payload:{branchId:branchAId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'SUP-RESTORE',name:'Restore'}};await createRecord(db.pool,f.ctx,request);const result:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.ctx,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.supplementsMatch,true);assert.equal(result.supplementRecords,1);assert.equal(result.supplementVersions,2);
 await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.insurance_supplement_command SET subject='tampered' WHERE record_id=$1 AND key='create'",[r.id]));await assert.rejects(supplementsManifest(db.pool,f.ctx),{code:'SUPPLEMENT_INTEGRITY'});
 }finally{await db.close();}});

test('history reads hold a stable root while a concurrent update waits',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const f=await fixture(db),first=await supplementCommand(db.pool,f.ctx,'create',f.input,'create'),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number>$2')){
   pending=supplementCommand(worker,f.ctx,'update',{data:{...data,notes:'concurrent'}},'race',first.result.record.id,1);
   const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true,'concurrent update must wait for the reader');
  }
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const history:any=await supplementRead(wrapped as any,f.ctx,'versions',{id:first.result.record.id});assert.equal(history.versions.length,1);assert.ok(pending);assert.equal((await pending).result.record.revision,2);
 }finally{await worker.end();await db.close();}});
