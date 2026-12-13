import {randomUUID} from 'node:crypto';
import type {RequestContext} from '../../src/auth/context.js';
import {createApp} from '../../src/http/app.js';
import {provisionMembership} from '../../scripts/provision-identity.js';
import {setupDatabase} from './database.js';
import {branchAId,branchA2Id,tenantAWriter} from './principals.js';
import type {V} from './wip-workpaper.js';

export const proposedPolicy={action:'prepare_policy',expectedRevision:0,expectedSha256:null,name:'Commercial cost progress',method:'cost_to_cost',
  effectiveDate:'2025-01-01',reviewDate:'2027-01-01',sourceReference:'Controller handbook, 4.2',reason:null,
  rules:[{code:'LABOR',category:'labor',treatment:'eligible',wording:'Direct installation labor with a verified time record.'},
    {code:'STORE',category:'materials',treatment:'review_required',wording:'Determine whether the delivered materials have been installed.'}]};
export async function policyFixture(){
  const db=await setupDatabase();
  try{
    const actors:Record<string,RequestContext>={};
    for(const [name,extra] of [['writer',['finance:write','finance:review','finance:export']],['reviewer',['finance:review']],['reader',[]],['offsite',['finance:write']]] as const){
      const branchIds=[name==='offsite'?branchA2Id:branchAId],grants=['jobs:read','finance:read',...extra];
      const m=await provisionMembership(db.owner,{issuer:'https://local-policy.example.test',subject:name,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,
        operator:'fixture',reason:'Verify branch-level recognition policy rights before any signed jobs exist'});actors[name]={...tenantAWriter,subject:m.id,branchIds,grants};
    }
    const app=createApp({pool:db.pool,authenticate:async token=>actors[token??'writer']!}),path=(branch:string)=>'/v1/branches/'+branch+'/wip-policies';
    const get=(suffix:string,who='writer',branch=branchAId)=>app.inject({url:path(branch)+suffix,headers:{authorization:who}});
    const post=(suffix:string,payload:V,key:string=randomUUID(),who='writer',branch=branchAId)=>app.inject({method:'POST',url:path(branch)+suffix,payload,headers:{authorization:who,'idempotency-key':key}});
    return {db,actors,app,branch:branchAId,otherBranch:branchA2Id,get,post,close:async()=>{await app.close();await db.close();}};
  }catch(e){await db.close();throw e;}
}
