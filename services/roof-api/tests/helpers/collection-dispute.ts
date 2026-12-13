import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionMembership} from '../../scripts/provision-identity.js';
import {createRecord} from '../../src/commands/receipt.js';
import {createApp} from '../../src/http/app.js';
import {manualClaimFixture} from './manual-claim-fixture.js';
import {fileHead} from './depreciation-file.js';

export const sourceEvidence={kind:'external_reference',reference:'Issued invoice and payer statement on file',sha256:null};
export const payerObservation={action:'record',source:{kind:'external',sourceSystem:'QuickBooks',accountReference:'TX operating books',invoiceReference:'INV-46',invoiceDate:'2020-02-01',invoiceCents:'20000'},
  balanceAsOf:'2020-02-14',portions:[{payerRole:'carrier',payerName:'Payer A',assignedCents:'10000',outstandingCents:'8000'},
    {payerRole:'homeowner',payerName:'Payer B',assignedCents:'8000',outstandingCents:'8000'}],sourceReference:'Issued invoice and customer/carrier payment agreement',evidence:sourceEvidence};
export const reviewInvoice=(s:Record<string,any>,action='verify')=>({action,...fileHead(s),reason:'Checked original invoice and named payer statements'});
export function savedCollectionEvent(r:{statusCode:number;body:string;json():any}){assert.equal(r.statusCode,201,r.body);return r.json().event as Record<string,any>;}
export async function collectionDisputeFixture(){
  const f=await manualClaimFixture({collections:true,collectionReviewer:true,multiBranchWriters:true});
  try{
    // This job has no claim, conversion, invoice in RoofUs or receipt.
    const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,
      name:'Independent unpaid roof',number:'UNINSURED-1'}})).result.record;
    const actors:Record<string,typeof f.writer>={admin:f.writer,adminReviewer:f.reviewer};
    for(const [name,grants] of [['writer',['jobs:read','billing:read','cash:read','claim-collections:read','claim-collections:write','documents:read']],
      ['reviewer',['jobs:read','billing:read','cash:read','claim-collections:read','claim-collections:write','documents:read']],['reader',['jobs:read','billing:read','claim-collections:read']],
      ['offsite',['jobs:read','billing:read','claim-collections:read','claim-collections:write']]] as const){
      const branchIds=name==='offsite'?f.writer.branchIds.filter(b=>b!==job.branchId):[job.branchId as string];
      const member=await provisionMembership(f.db.owner,{issuer:'https://uninsured-collections.example.test',subject:name,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
        branchIds,grants:[...grants],operator:'fixture',reason:'Verify the direct job collection workflow without an insurance claim'});
      actors[name]={...f.writer,subject:member.id,branchIds,grants:[...grants]};
    }
    const app=createApp({pool:f.db.pool,authenticate:async token=>actors[token??'writer']!}),D='/v1/jobs/'+job.id+'/collection-disputes';
    const get=(suffix:string,actor='writer')=>app.inject({url:D+suffix,headers:{authorization:actor}});
    const post=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>app.inject({method:'POST',url:D+suffix,payload,headers:{authorization:actor,'idempotency-key':key}});
    const record=savedCollectionEvent(await post('/invoices',payerObservation)),verified=savedCollectionEvent(await post('/invoices/'+record.id,reviewInvoice(record),randomUUID(),'reviewer'));
    const opening={action:'open',invoiceSourceId:record.id,invoiceSha256:verified.sha256,payerIndex:0,amountCents:'5000',disputedDate:'2020-02-12',
      reason:'Payer contests the ridge work.',evidence:sourceEvidence};
    return {...f,job,app,D,actors,record,verified,opening,get,post,close:async()=>{await app.close();await f.close();}};
  }catch(e){await f.close();throw e;}
}
