import {tenantAWriter,branchAId} from './principals.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';
import {createRecord} from '../../src/commands/receipt.js';
import {claimCommand} from '../../src/claims/service.js';
import {supplementCommand} from '../../src/supplements/service.js';
import {evidenceCommand} from '../../src/supplement-evidence/service.js';
const claimData={carrier:'Queue Evidence Carrier',claimReference:'EQ-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const suppData={title:'Queue Evidence Supplement',reference:'',description:'',requestedCents:'12300',responseCents:null,status:'draft',observedDate:'',notes:''};
const data={title:'Queue Evidence Item',category:'Photos',status:'needed',dueDate:'2028-01-01',notes:''};
async function member(db:any,base:any,branches:string[],subject:string){const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://evidence-queue-test.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Evidence queue test'});return {...base,subject:m.id,branchIds:branches,grants};}
async function make(db:any,ctx:any,branchId:string,key:string){
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:key+'-c',payload:{displayName:'Evidence queue customer '+key}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'-p',payload:{customerId:customer.id,addressLine1:'1 Example Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:key+'-j',payload:{customerId:customer.id,propertyId:property.id,branchId,number:'EQ-'+key,name:'Evidence queue job '+key}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},key+'-claim')).result.record;
 const supplement=(await supplementCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:1,data:suppData},key+'-supp')).result.record;
 return {job,claim,supplement};
}
async function item(db:any,ctx:any,source:any,key:string,d:any=data){return (await evidenceCommand(db.pool,ctx,'create',{supplementId:source.supplement.id,supplementRevision:source.supplement.revision,data:d},key)).result.record;}
export async function assignedEvidenceFixture(db:any){
 const user=await member(db,tenantAWriter,[branchAId],'owner-test'),other=await member(db,tenantAWriter,[branchAId],'peer-test');
 const source=await make(db,user,branchAId,'mine'),record=await item(db,user,source,'pending',{...data,title:'Overdue roof evidence',dueDate:'2025-01-01'});
 return {user,other,source,record};
}