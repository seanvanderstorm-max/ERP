import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';

test('versioned commercial schedule ties to converted price, retains accepted revisions and enforces live reviewer authority',async()=>{
 const db=await setupDatabase();
 try{
  const f=await billingFixture(db),ctx=f.writer,grants=[...operatingGrants,...['read','write','submit','review'].map(g=>'commercial-schedules:'+g)];
  const people=[];
  for(const sub of ['sov-preparer','sov-reviewer']){
   const m=await provisionMembership(db.owner,{issuer:'https://sov.invalid',subject:sub,tenantId:ctx.tenantId,entityId:ctx.entityId,
    branchIds:[...ctx.branchIds],grants,operator:'fixture',reason:'Separate synthetic review'});
   people.push({...ctx,subject:m.id,grants});
  }
  const [writer,reviewer]=people;
  const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer!:token==='limited'?f.writer:token==='otherbranch'?{...writer!,branchIds:[]}:writer!});
  try{
   const contract=await withScope(db.owner,ctx,async c=>(await c.query('SELECT * FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0]);
   const url='/v1/contracts/'+contract.id+'/commercial-schedule';
   const get=async(suffix='',token='writer')=>{const r=await app.inject({url:url+suffix,headers:{authorization:token}});assert.equal(r.statusCode,200,r.body);return r.json();};
   const post=(token:string,key:string,payload:object)=>app.inject({method:'POST',url,headers:{authorization:token,'idempotency-key':key},payload});
   const prepare=(v:any)=>({action:'prepare',expectedRevision:v.revision,expectedSha256:v.latest?.sha256??null,basisSha256:v.basisSha256,notes:'Roof scope schedule',
    contractAmountBasis:'total_with_tax',throughDate:'2026-11-17',lines:[{key:'tear',description:'Tear-off',scheduledCents:'1'},{key:'install',description:'Install',scheduledCents:(BigInt(v.basis.totalCents)-1n).toString()}]});
   const command=(action:string,v:any)=>({action,expectedRevision:v.revision,expectedSha256:v.latest.sha256,basisSha256:v.basisSha256,notes:'Current schedule checked'});
   const n=async()=>withScope(db.owner,ctx,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.billing_version) billing,(SELECT count(*) FROM roof_ops.contract_version) contract,(SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar')).rows[0]);
   const before=await n(),initial=await get(),draft=prepare(initial);
   assert.equal(initial.revision,0);assert.equal(initial.effective,null);
   assert.equal((await app.inject({url,headers:{authorization:'limited'}})).statusCode,403);
   assert.equal((await app.inject({url,headers:{authorization:'otherbranch'}})).statusCode,404);
   assert.equal((await post('writer','short',{...draft,lines:draft.lines.slice(1)})).statusCode,400);
   assert.equal((await post('writer','short',{...draft,lines:[draft.lines[0],{...draft.lines[1],key:'TEAR'}]})).statusCode,400);
   const created=await post('writer','draft',draft);assert.equal(created.statusCode,201,created.body);
   assert.equal((await post('writer','draft',draft)).statusCode,200);assert.equal((await post('writer','draft',{...draft,notes:'New'})).statusCode,409);
   const submit=command('submit',await get());
   const race=await Promise.all(['s1','s2'].map(k=>post('writer',k,submit)));assert.deepEqual(race.map(x=>x.statusCode).sort(),[201,409]);
   const toReview=await get();assert.equal(toReview.canReview,false);assert.equal((await get('','reviewer')).canReview,true);
   assert.equal((await post('writer','self',command('accept',toReview))).statusCode,403);
   assert.equal((await post('reviewer','accept',command('accept',toReview))).statusCode,201);
   const accepted=await get();assert.equal(accepted.effective.revision,3);
   assert.equal((await post('writer','revise',prepare(accepted))).statusCode,201);
   const corrected=await get();assert.equal(corrected.effective.sha256,accepted.effective.sha256);
   assert.equal((await post('writer','submit2',command('submit',corrected))).statusCode,201);
   assert.equal((await post('reviewer','return',command('return',await get()))).statusCode,201);
   assert.equal((await get()).effective.revision,3);
   const history=await get('/history?limit=2');assert.deepEqual(history.items.map((x:any)=>x.revision),[6,5]);
   assert.deepEqual((await get('/history?beforeRevision=5&limit=2')).items.map((x:any)=>x.revision),[4,3]);
   assert.deepEqual(await n(),before);
   await db.owner.query('UPDATE roof_ops.identity_member SET grants=array_remove(grants,$2) WHERE id=$1',[writer!.subject,'commercial-schedules:read']);
   assert.equal((await app.inject({url:url+'/history',headers:{authorization:'writer'}})).statusCode,403);
   assert.equal((await post('writer','draft',draft)).statusCode,403);
   await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.delivery SET access_revoked_at=clock_timestamp() WHERE id=$1',[contract.delivery_id]));
   assert.equal((await app.inject({url:url+'/history',headers:{authorization:'reviewer'}})).statusCode,409);
  }finally{await app.close();}
 }finally{await db.close();}
});
