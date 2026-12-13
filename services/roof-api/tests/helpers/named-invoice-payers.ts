import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../scripts/provision-identity.js';
import type {Pool} from 'pg';
import {createNativeCollectionApplication} from './collection-native-application.js';
import {createApp} from '../../src/http/app.js';
import {reviewInvoice,savedCollectionEvent,sourceEvidence} from './collection-dispute.js';
export async function payerBalanceFixture(db:{pool:Pool;owner:Pool}){
 const previous=process.env.ROOF_AR_SHADOW_POSTING;process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
 const f=await createNativeCollectionApplication(db).finally(()=>{if(previous===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=previous;});
 const app=createApp({pool:db.pool,authenticate:async k=>k==='reviewer'?f.reviewer:f.writer}),path='/v1/jobs/'+f.job.id+'/collection-disputes/invoices';
 try{
 const statement=savedCollectionEvent(await app.inject({method:'POST',url:path,headers:{authorization:'writer','idempotency-key':'reviewed-named-payer-split'},payload:{
 action:'record',source:{kind:'roofus',invoiceId:f.invoice.id,invoiceVersionId:f.source.invoiceVersionId},balanceAsOf:f.cash.day,
 portions:[{payerRole:'carrier',payerName:'Synthetic carrier',assignedCents:'30000',outstandingCents:'21000'},{payerRole:'homeowner',payerName:'Homeowner',assignedCents:'10000',outstandingCents:'10000'}],
 sourceReference:'Accepted claim allocation and customer responsibility on the issued statement',evidence:sourceEvidence}}));
 savedCollectionEvent(await app.inject({method:'POST',url:path+'/'+statement.id,headers:{authorization:'reviewer','idempotency-key':'reviewed-split-verification'},payload:reviewInvoice(statement)}));
 const grants=[...operatingGrants,...optionalOperatingGrants],branchIds=[...f.cash.writer.branchIds];
 const member=await provisionMembership(db.owner,{issuer:'https://workflow.invalid',subject:'payer-report-reader',tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds,grants,operator:'fixture',reason:'Synthetic controller with all company branches'});
 return {...f,statement,writer:{...f.cash.writer,subject:member.id,grants,branchIds}};
 }finally{await app.close();}
}