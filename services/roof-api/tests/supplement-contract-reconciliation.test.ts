import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {claimCommand} from '../src/claims/service.js';
import {supplementCommand} from '../src/supplements/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';

test('a reviewed reconciliation pins source evidence, survives retry and source changes, and leaves contract and billing intact',async()=>{
 const db=await setupDatabase();
 try{
  const f=await billingFixture(db),w=f.writer,reviewer=f.reviewer;
  const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer:token==='limited'?{...w,grants:w.grants.filter(g=>g!=='contracts:read')}:w});
  try{
   const cd={carrier:'Synthetic insurer',claimReference:'TEST CLAIM',lossDate:'2025-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
   const sd={title:'Roof deck additional work',reference:'TEST',description:'Requested scope change',requestedCents:'400000',responseCents:null as null|string,status:'submitted',observedDate:'2025-01-01',notes:''};
   const create=async(job:any,key:string)=>{
    const claim=(await claimCommand(db.pool,w,'create',{jobId:job.id,jobRevision:job.revision,data:cd},key+'-claim')).result.record;
    const supplement=(await supplementCommand(db.pool,w,'create',{claimId:claim.id,claimRevision:claim.revision,data:sd},key+'-supp')).result.record;
    return {claim,supplement};
   };
   const {claim,supplement}=await create(f.job,'contract');
   const route=(id:string)=>'/v1/supplements/'+id+'/contract-reconciliation';
   const url=route(supplement.id);
   const get=async(path=url,token='writer')=>{
    const r=await app.inject({url:path,headers:{authorization:token}});assert.equal(r.statusCode,200,r.body);return r.json();
   };
   const post=(path:string,token:string,key:string,payload:object)=>app.inject({method:'POST',url:path,headers:{authorization:token,'idempotency-key':key},payload});
   const original=await get();
   assert.equal(original.revision,0);assert.equal(original.basis.contract.legalAccepted,false);assert.equal(original.basis.unansweredCents,null);
   assert.equal(original.canPrepare,true);assert.equal(original.basis.supplement.requestedCents,'400000');
   const sums=async()=>withScope(db.owner,w,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.billing_record) billing,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.contract_version) contracts`)).rows[0]);
   const before=await sums();
   const prepare=(state:any,disposition='awaiting_carrier')=>({action:'prepare',expectedRevision:state.revision,basisSha256:state.basisSha256,disposition,
    notes:'Review of carrier and customer evidence.',customerEvidence:{reference:'Customer correspondence, unsigned',amountCents:'200000'}});
   const review=(state:any,decision='confirm')=>({action:'review',expectedRevision:state.revision,basisSha256:state.basisSha256,decision,notes:'Reviewed the two evidence sources separately.'});
   const p=prepare(original),res=await post(url,'writer','reconcile-1',p);
   assert.equal(res.statusCode,201,res.body);
   assert.equal((await post(url,'writer','reconcile-1',p)).statusCode,200);
   assert.equal((await post(url,'writer','reconcile-1',{...p,notes:'different'})).statusCode,409);
   const prepared=await get();
   assert.equal(prepared.canReview,false);assert.equal((await get(url,'reviewer')).canReview,true);
   assert.equal((await post(url,'writer','self',review(prepared))).statusCode,403);
   await supplementCommand(db.pool,w,'update',{data:{...sd,responseCents:'150000',status:'response_received'}},'carrier-response',supplement.id,1);
   const changed=await get();assert.equal(changed.stale,true);assert.equal(changed.basis.unansweredCents,'250000');
   assert.equal(changed.latest.basis.supplement.responseCents,null);
   assert.equal((await post(url,'reviewer','stale-review',review(prepared))).statusCode,409);
   assert.equal((await post(url,'writer','new-prep',prepare(changed,'requires_customer_change'))).statusCode,201);
   const current=await get(),decision=review(current,'return');
   const races=await Promise.all(['review-left','review-right'].map(key=>post(url,'reviewer',key,decision)));
   assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);
   const returned=await get();assert.equal(returned.canPrepare,true);assert.equal(returned.latest.decision,'return');
   assert.equal((await post(url,'writer','reprepare',prepare(returned,'requires_customer_change'))).statusCode,201);
   const confirm=review(await get());assert.equal((await post(url,'reviewer','confirm',confirm)).statusCode,201);
   const firstPage=await get(url+'/history?limit=2');assert.deepEqual(firstPage.items.map((v:any)=>v.revision),[5,4]);assert.equal(firstPage.nextBeforeRevision,4);
   const second=await get(url+'/history?beforeRevision=4&limit=3');assert.deepEqual(second.items.map((v:any)=>v.revision),[3,2,1]);assert.equal(second.nextBeforeRevision,null);
   assert.equal(second.items[2].basis.supplement.responseCents,null);
   await claimCommand(db.pool,w,'update',{data:{...cd,notes:'Carrier contact changed'}},'claim-new',claim.id,1);
   const newClaim=await get();assert.equal(newClaim.stale,true);assert.equal(newClaim.basis.claim.revision,2);assert.equal(newClaim.basis.supplementClaimRevision,1);
   assert.equal(newClaim.basis.contract.totalCents,original.basis.contract.totalCents);
   assert.deepEqual(await sums(),before);
   const manual=(await createRecord(db.pool,w,{kind:'jobs',key:'manual-recon',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'MANUAL-RECON',name:'Manual roof job'}})).result.record;
   const absent=route((await create(manual,'manual')).supplement.id),unlinked=await get(absent);
   assert.equal(unlinked.basis.contract,null);assert.equal((await post(absent,'writer','invalid-unlinked',prepare(unlinked))).statusCode,400);
   assert.equal((await post(absent,'writer','needs-contract',prepare(unlinked,'needs_contract_evidence'))).statusCode,201);
   assert.equal((await app.inject({url,headers:{authorization:'limited'}})).statusCode,403);
   await withScope(db.owner,w,c=>c.query(`UPDATE roof_ops.delivery SET access_revoked_at=clock_timestamp()
     WHERE id=(SELECT delivery_id FROM roof_ops.contract WHERE id=$1)`,[original.basis.contract.id]));
   for(const path of [url,url+'/history']){
    const blocked=await app.inject({url:path});assert.ok(blocked.statusCode>=400,blocked.body);
    assert.equal(blocked.body.includes(original.basis.contract.sha256),false);
   }
   await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'contracts:accept') WHERE id=$1",[reviewer.subject]);
   assert.equal((await post(url,'reviewer','confirm',confirm)).statusCode,403);
   await assert.rejects(withScope(db.pool,w,c=>c.query('DELETE FROM roof_ops.supplement_contract_reconciliation')),{code:'42501'});
  }finally{await app.close();}
 }finally{await db.close();}
});
