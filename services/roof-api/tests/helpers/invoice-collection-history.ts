import type {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../scripts/provision-identity.js';
import {billingFixture} from './billing-fixture.js';
export async function invoiceHistoryFixture(db:{pool:Pool;owner:Pool}){
 const f=await billingFixture(db),basis=await f.prepareBilling();
 async function invoice(reference:string){
   const r=(await f.createBilling('invoice',f.invoiceData(basis,reference,'12000','600'),reference)).result.record;
   const version=(await f.acceptBilling(r.id)).result.versionId;return {id:r.id,version};
 }
 const a=await invoice('INV-HISTORY-01'),b=await invoice('INV-HISTORY-02');
 const add=async(label:string)=>{
  const m=await provisionMembership(db.owner,{issuer:'https://workflow.invalid',subject:label,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
       branchIds:[...f.writer.branchIds],grants:[...operatingGrants,...optionalOperatingGrants],operator:'fixture',reason:'Synthetic collection history'});
  return {...f.writer,subject:m.id,grants:[...operatingGrants,...optionalOperatingGrants]};
 };
 const writer=await add('collection clerk'),reviewer=await add('collection reviewer');
 const app=createApp({pool:db.pool,authenticate:async key=>key==='reviewer'?reviewer:writer});
 const post=async(path:string,payload:object,actor='writer')=>{
   const response=await app.inject({method:'POST',url:'/v1/jobs/'+f.job.id+'/'+path,headers:{authorization:actor,'idempotency-key':randomUUID()},payload});
   if(response.statusCode!==201)throw Error(response.body);return response.json().event;
 };
 try{
  const event=await post('collection-disputes/invoices',{action:'record',source:{kind:'roofus',invoiceId:a.id,invoiceVersionId:a.version},balanceAsOf:f.day,
    portions:[{payerRole:'homeowner',payerName:'Homeowner',assignedCents:'12600',outstandingCents:'12600'}],sourceReference:'Controller reviewed customer statement',evidence:{kind:'external_reference',reference:'Account statement',sha256:null}});
  const verified=await post('collection-disputes/invoices/'+event.id,{action:'verify',expectedRevision:event.revision,expectedSha256:event.sha256,reason:'Checked accepted invoice and balance'},'reviewer');
  return {f,a,b,writer,reviewer,event,verified};
 }finally{await app.close();}
}
