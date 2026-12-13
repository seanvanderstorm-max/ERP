import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedProperties,bulkImportReviewedJobs} from '../src/bulk-import/service.js';
import {reviewReceiptOverlaps} from '../src/bulk-import/receipt-overlap.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branches:string[],subject:string){const grants=[...operatingGrants];const m=await provisionMembership(db.owner,{issuer:'https://review-overlap.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Synthetic receipt review'});return {...base,subject:m.id,branchIds:branches,grants};}
const status=(out:any)=>out.results.map((x:any)=>x.status);
async function receipt(db:any,ctx:any,kind:string,key:string,response:unknown){await withScope(db.owner,ctx,c=>c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,'__roofus_bulk_import_v1__',kind,key,'1'.repeat(64),JSON.stringify(response)]));}
const map=(sourceId:string,destinationId:string)=>({accepted:1,mappings:[{sourceId,destinationId}]});

test('review observes mapped, reviewed and planned visible receipts and preserves exact IDs without writes',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a');
 const customer=(await bulkImportMapped(db.pool,a,{kind:'customers',fileSha256:'a'.repeat(64),chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'Synthetic'}}]})).mappings![0]!.destinationId;
 await bulkImport(db.pool,a,{kind:'customers',fileSha256:'b'.repeat(64),chunkIndex:0,rows:[{displayName:'Count only'}]});
 const propertyInput={customerId:customer,addressLine1:'1 Main',city:'Austin',stateCode:'TX',postalCode:'00123'};
 const prop=(await bulkImportReviewedProperties(db.pool,a,{fileSha256:'c'.repeat(64),rows:[{sourceId:'reviewed-property',record:propertyInput}]})).mappings[0]!.destinationId;
 await receipt(db,a,'bulk-import-v1:properties','other:0',map('mapped-property',prop));
 await receipt(db,a,'bulk-planned-properties-chunk-v1','third:0',map('planned-property',prop));
 const jobRecord={branchId:branchAId,customerId:customer,propertyId:prop,number:'SYN-1',name:'Synthetic roof',state:'draft'};
 const job=(await bulkImportReviewedJobs(db.pool,a,{fileSha256:'d'.repeat(64),rows:[{sourceId:'reviewed-job',record:jobRecord}]})).mappings[0]!.destinationId;
 await receipt(db,a,'bulk-import-v1:jobs','other:0',map('mapped-job',job));
 await receipt(db,a,'bulk-planned-jobs-chunk-v1','third:0',map('planned-job',job));
 const before=await withScope(db.pool,a,async c=>(await c.query('SELECT count(*)::int n FROM roof_ops.command_receipt')).rows[0].n);
 const customers=await reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:[' 001 ','001','count-only']});assert.deepEqual(status(customers),['possible_match','no_visible_match','no_visible_match']);assert.deepEqual(Object.keys(customers.results[0]!).sort(),['sourceId','status']);
 assert.deepEqual(customers.scope,{subject:a.subject,tenantId:a.tenantId,entityId:a.entityId,branchIds:a.branchIds,grants:a.grants});
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'properties',sourceIds:['mapped-property','reviewed-property','planned-property','missing']})),['possible_match','possible_match','possible_match','no_visible_match']);
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['mapped-job','reviewed-job','planned-job','missing']})),['possible_match','possible_match','possible_match','no_visible_match']);
 assert.equal(await withScope(db.pool,a,async c=>(await c.query('SELECT count(*)::int n FROM roof_ops.command_receipt')).rows[0].n),before);
 }finally{await db.close();}});

test('review excludes inaccessible, archived, disabled, missing and other-tenant records without distinguishing them',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a'),restricted=await member(db,tenantAWriter,[branchAId],'r'),other=await member(db,tenantBWriter,tenantBWriter.branchIds as string[],'b');
 const c=(await createRecord(db.pool,a,{kind:'customers',key:'customer',payload:{displayName:'Synthetic'}})).result.record;
 const p=(await createRecord(db.pool,a,{kind:'properties',key:'property',payload:{customerId:c.id,addressLine1:'1 Main',city:'Austin',stateCode:'TX',postalCode:'00123'}})).result.record;
 const j=(await createRecord(db.pool,a,{kind:'jobs',key:'job',payload:{branchId:branchA2Id,customerId:c.id,propertyId:p.id,number:'J1',name:'Synthetic',state:'draft'}})).result.record;
 await receipt(db,a,'bulk-planned-jobs-chunk-v1','job:0',map('hidden',j.id));await receipt(db,other,'bulk-planned-jobs-chunk-v1','job:0',map('other',j.id));
 await receipt(db,a,'bulk-planned-jobs-chunk-v1','missing:0',map('deleted','00000000-0000-4000-8000-000000000099'));
 await receipt(db,a,'bulk-import-v1:customers','cust:0',map('disabled-customer',c.id));await receipt(db,a,'bulk-reviewed-properties-v1','prop',map('disabled-parent',p.id));
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,restricted,{kind:'jobs',sourceIds:['hidden','other','missing','deleted']})),['no_visible_match','no_visible_match','no_visible_match','no_visible_match']);
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']})),['possible_match']);
 await withScope(db.owner,a,cx=>cx.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[j.id]));assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']})),['no_visible_match']);
 await withScope(db.owner,a,cx=>cx.query("UPDATE roof_ops.job SET state='draft' WHERE id=$1",[j.id]));await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[c.id]));assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']})),['no_visible_match']);
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:['disabled-customer']})),['no_visible_match']);assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'properties',sourceIds:['disabled-parent']})),['no_visible_match']);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[a.subject]);await assert.rejects(reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']}),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'properties:read') WHERE id=$1",[a.subject]);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[a.subject,branchA2Id]);await assert.rejects(reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']}),{code:'FORBIDDEN'});await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_append(branch_ids,$2::uuid) WHERE id=$1',[a.subject,branchA2Id]);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:create') WHERE id=$1",[a.subject]);await assert.rejects(reviewReceiptOverlaps(db.pool,a,{kind:'jobs',sourceIds:['hidden']}),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('HTTP shape and authorization are strict, and malformed receipt history fails closed',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'a');app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 const input={kind:'customers',sourceIds:['ok']},url='/v1/bulk/review-receipt-overlaps',headers={authorization:'Bearer test'};
 assert.equal((await app.inject({method:'POST',url,payload:input})).statusCode,401);
 for(const payload of [{...input,extra:true},{...input,sourceIds:[]},{...input,sourceIds:['x','x']},{...input,sourceIds:[' ']},{...input,sourceIds:['x'.repeat(513)]},{...input,sourceIds:Array.from({length:501},(_,i)=>String(i))}])assert.equal((await app.inject({method:'POST',url,headers,payload})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:url+'?extra=1',headers,payload:input})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url,headers,payload:input})).statusCode,200);
 await receipt(db,a,'bulk-import-v1:customers','malformed:0',{accepted:1,mappings:[{sourceId:'ok',destinationId:'bad'}]});
 assert.equal((await app.inject({method:'POST',url,headers,payload:input})).statusCode,503);
 }finally{await app?.close();await db.close();}});

test('500 candidate IDs preserve exact scoped matches; 501 IDs and oversized HTTP bodies are rejected',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'large-review');
 await withScope(db.owner,a,async c=>{
  await c.query(`INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name)
   SELECT $1,$2,('f0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Synthetic' FROM generate_series(1,500) n`,[a.tenantId,a.entityId]);
  await c.query(`INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response)
   SELECT $1,$2,'__roofus_bulk_import_v1__','bulk-import-v1:customers',((n-1)/100)::text,$3,
   jsonb_build_object('accepted',count(*),'mappings',jsonb_agg(jsonb_build_object('sourceId','source-'||lpad(n::text,3,'0'),'destinationId','f0000000-0000-4000-8000-'||lpad(n::text,12,'0')) ORDER BY n))
   FROM generate_series(1,500) n GROUP BY (n-1)/100`,[a.tenantId,a.entityId,'1'.repeat(64)]);
 });
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 const sourceIds=Array.from({length:500},(_,i)=>'source-'+String(i+1).padStart(3,'0'));
 const headers={authorization:'Bearer test'},url='/v1/bulk/review-receipt-overlaps';
 const res=await app.inject({method:'POST',url,headers,payload:{kind:'customers',sourceIds}});
 assert.equal(res.statusCode,200);const body=res.json();
 assert.deepEqual(body.results.map((x:any)=>x.sourceId),sourceIds);
 assert.equal(body.results.filter((x:any)=>x.status==='possible_match').length,500);
 assert.deepEqual(body.scope,{subject:a.subject,tenantId:a.tenantId,entityId:a.entityId,branchIds:a.branchIds,grants:a.grants});
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3',[a.tenantId,a.entityId,'f0000000-0000-4000-8000-000000000500']));
 const afterDisable=await app.inject({method:'POST',url,headers,payload:{kind:'customers',sourceIds}});
 assert.equal(afterDisable.statusCode,200);const restricted=afterDisable.json();
 assert.equal(restricted.results.filter((x:any)=>x.status==='possible_match').length,499);
 assert.equal(restricted.results[499].status,'no_visible_match');
 assert.equal((await app.inject({method:'POST',url,headers,payload:{kind:'customers',sourceIds:[...sourceIds,'one-more']}})).statusCode,400);
 const huge=Array.from({length:100},(_,i)=>String(i).padStart(3,'0')+'\u0001'.repeat(500));
 assert.ok(Buffer.byteLength(JSON.stringify({kind:'customers',sourceIds:huge}),'utf8')>256*1024);
 assert.equal((await app.inject({method:'POST',url,headers,payload:{kind:'customers',sourceIds:huge}})).statusCode,413);
 }finally{await app?.close();await db.close();}});

test('history over 5,000 receipts and 8 MiB is exhausted, and malformed late receipts fail closed',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');
 const target=(await createRecord(db.pool,a,{kind:'customers',key:'last-target',payload:{displayName:'Synthetic'}})).result.record;
 await withScope(db.owner,a,c=>c.query(`INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response)
 SELECT $1,$2,'__roofus_bulk_import_v1__','bulk-import-v1:customers',lpad(n::text,6,'0'),$3,jsonb_build_object('accepted',1,'padding',repeat('x',1800)) FROM generate_series(1,5001) n`,[a.tenantId,a.entityId,'1'.repeat(64)]));
 await receipt(db,a,'bulk-import-v1:customers','zz-match',map('late-match',target.id));
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:['unknown','late-match']})),['no_visible_match','possible_match']);
 await receipt(db,a,'bulk-import-v1:customers','zzz-malformed',{accepted:1,mappings:[{sourceId:'broken',destinationId:'bad'}]});
 await assert.rejects(reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:['late-match']}),{code:'SERVICE_UNAVAILABLE',message:'Import history could not be reviewed'});
 }finally{await db.close();}});

test('all pages share one receipt snapshot despite concurrent insertions',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');
 const target=(await createRecord(db.pool,a,{kind:'customers',key:'snapshot-target',payload:{displayName:'Synthetic'}})).result.record;
 await withScope(db.owner,a,c=>c.query(`INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response)
 SELECT $1,$2,'__roofus_bulk_import_v1__','bulk-import-v1:customers',lpad(n::text,6,'0'),$3,'{"accepted":1}'::jsonb FROM generate_series(1,21) n`,[a.tenantId,a.entityId,'1'.repeat(64)]));
 const pool=db.pool as any,original=pool.connect.bind(pool);let inserted=false;
 pool.connect=async()=>{const client=await original(),query=client.query.bind(client);client.query=async(...args:any[])=>{
  const out=await query(...args);
  if(!inserted&&typeof args[0]==='string'&&args[0].includes('SELECT kind,key,CASE')){inserted=true;client.query=query;await receipt(db,a,'bulk-import-v1:customers','zz-concurrent',map('new-after-snapshot',target.id));}
  return out;
 };return client;};
 try{assert.deepEqual(status(await reviewReceiptOverlaps(pool,a,{kind:'customers',sourceIds:['new-after-snapshot']})),['no_visible_match']);}
 finally{pool.connect=original;}
 assert.equal(inserted,true);
 assert.deepEqual(status(await reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:['new-after-snapshot']})),['possible_match']);
 }finally{await db.close();}});

test('oversized individual receipts fail closed',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');
 await receipt(db,a,'bulk-import-v1:customers','oversize',{accepted:1,padding:'x'.repeat(512*1024)});
 await assert.rejects(reviewReceiptOverlaps(db.pool,a,{kind:'customers',sourceIds:['unknown']}),{code:'SERVICE_UNAVAILABLE',message:'Import history could not be reviewed'});
 }finally{await db.close();}});

test('statement timeout fails closed rather than returning an incomplete result',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),pool=db.pool as any,original=pool.connect.bind(pool);let attempted=false;
 pool.connect=async()=>{const client=await original(),query=client.query.bind(client);client.query=async(...args:any[])=>{
  if(!attempted&&typeof args[0]==='string'&&args[0].includes('SELECT kind,key,CASE')){attempted=true;client.query=query;await query('SELECT pg_sleep(5.5)');}
  return query(...args);
 };return client;};
 try{await assert.rejects(reviewReceiptOverlaps(pool,a,{kind:'customers',sourceIds:['unknown']}),{code:'SERVICE_UNAVAILABLE'});}
 finally{pool.connect=original;}
 assert.equal(attempted,true);
 }finally{await db.close();}});
