import {randomUUID} from 'node:crypto';
import type {RequestContext} from '../../src/auth/context.js';
import {createRecord} from '../../src/commands/receipt.js';
import {claimCommand} from '../../src/claims/service.js';
import {createApp} from '../../src/http/app.js';
import {calendarDay} from '../../src/supplements/package-submissions.js';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import {branchAId,branchA2Id,tenantAWriter} from './principals.js';
import {setupDatabase} from './database.js';

/** Create the customer, property, job and claim through their ordinary manual-entry commands. */
export async function manualClaimFixture(options:{collections?:boolean;collectionExport?:boolean;multiBranchWriters?:boolean;lossDate?:string;collectionReviewer?:boolean}={}) {
  const db=await setupDatabase();
  try {
    async function member(subject:string,branchIds:string[],grants:string[]):Promise<RequestContext> {
      const m=await provisionMembership(db.owner,{
        issuer:'https://manual-claim.example.test',subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
        branchIds,grants,operator:'fixture',reason:'Verify manual insurance workflow'
      });
      return {...tenantAWriter,subject:m.id,branchIds,grants};
    }
    const collectionRead=options.collections?['claim-collections:read']:[];
    const collectionWrite=options.collections?['claim-collections:write',...(options.collectionExport?['claim-collections:export']:[])]:[];
    const writeBranches=options.multiBranchWriters?[branchAId,branchA2Id]:[branchAId];
    const writer=await member('writer',writeBranches,[...operatingGrants,...collectionRead,...collectionWrite]);
    const reviewer=await member('reviewer',writeBranches,[...operatingGrants,...(options.collectionReviewer?[...collectionRead,...collectionWrite]:[])]);
    const offsite=await member('offsite',[branchA2Id],[...operatingGrants,...collectionRead,...collectionWrite]);
    const reader=await member('reader',[branchAId],['jobs:read','claims:read','supplements:read',...collectionRead]);
    const customer=(await createRecord(db.pool,writer,{kind:'customers',key:randomUUID(),payload:{displayName:'Manual claim customer'}})).result.record;
    const property=(await createRecord(db.pool,writer,{kind:'properties',key:randomUUID(),payload:{
      customerId:customer.id,addressLine1:'1 Fixture Rd',city:'Austin',stateCode:'TX',postalCode:'78701'
    }})).result.record;
    const job=(await createRecord(db.pool,writer,{kind:'jobs',key:randomUUID(),payload:{
      customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'MANUAL-1',name:'Manual claim job'
    }})).result.record;
    const day=calendarDay(new Date().toISOString(),'America/Chicago');
    const data={carrier:'Synthetic carrier',claimReference:'MANUAL-CLAIM-1',lossDate:options.lossDate??day,adjusterName:'',adjusterContact:'',status:'reported',notes:''};
    const claim=(await claimCommand(db.pool,writer,'create',{jobId:job.id,jobRevision:job.revision,data},randomUUID())).result.record;
    const actors:Record<string,RequestContext>={writer,reviewer,reader,offsite};
    const app=createApp({pool:db.pool,authenticate:async token=>actors[token??'writer']??reader});
    const url='/v1/claims/'+claim.id;
    const get=(suffix:string,actor='writer')=>app.inject({url:url+suffix,headers:{authorization:actor}});
    const post=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>app.inject({
      method:'POST',url:url+suffix,payload,headers:{authorization:actor,'idempotency-key':key}
    });
    return {db,app,claim,claimData:data,job,writer,reviewer,day,url,get,post,close:async()=>{await app.close();await db.close();}};
  } catch(e) {await db.close();throw e;}
}
