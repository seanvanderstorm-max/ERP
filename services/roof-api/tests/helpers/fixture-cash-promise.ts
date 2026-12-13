import {withScope} from '../../src/db/scope.js';
import assert from 'node:assert/strict';
import {forecastInvoice} from './fixture-cash-invoice.js';
import type {cashFixture} from './cash-planning-fixture.js';
import {plus} from '../../src/cash-forecasts/model.js';
export async function forecastPromise(f:Awaited<ReturnType<typeof cashFixture>>,businessDay?:string){
 for(const actor of [f.admin,f.reviewer]){
  const grants=[...new Set([...actor.grants,'claim-collections:read','claim-collections:write'])];
  await withScope(f.db.owner,actor,c=>c.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[actor.subject,grants]));actor.grants=grants;
 }
 const inv=await forecastInvoice(f.db,businessDay),root='/v1/jobs/'+inv.jobId;
 const save=async(url:string,input:any,user='admin')=>{const r=await f.post(url,input,user);assert.equal(r.statusCode,201,r.body);return r.json().event;};
 const source={kind:'roofus',invoiceId:inv.invoice.id,invoiceVersionId:inv.versionId};
 const proof={kind:'external_reference',reference:'Signed synthetic payment schedule',sha256:null};
 const base=root+'/collection-disputes/invoices';
 const e=await save(base,{action:'record',source,balanceAsOf:inv.day,portions:[{payerRole:'carrier',payerName:'Synthetic carrier',assignedCents:'40000',outstandingCents:'40000'},
   {payerRole:'homeowner',payerName:'Homeowner',assignedCents:'14000',outstandingCents:'14000'}],sourceReference:'Customer and carrier shares',evidence:proof});
 const v=await save(base+'/'+e.id,{action:'verify',expectedRevision:e.revision,expectedSha256:e.sha256,reason:'Checked issued source'},'reviewer');
 const promise=await save(root+'/collection-promises',{action:'record',invoiceSourceId:e.id,invoiceSha256:v.sha256,payerIndex:0,disputeId:null,promisedBy:'Synthetic carrier',
   promisedCents:'10000',promiseDate:inv.day,expectedDate:plus(inv.day,7),sourceKind:'conversation',sourceReference:'Customer confirmation',evidence:null});
 return {...inv,promise,payerReview:v};}
