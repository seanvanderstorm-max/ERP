import {randomUUID} from 'node:crypto';
import {proposedPolicy} from './wip-policy.js';
import {wipSaved,type V} from './wip-workpaper.js';
import type {workpaperFixture} from './wip-workpaper.js';
type Fixture=Awaited<ReturnType<typeof workpaperFixture>>;
export const assignmentPath='/wip-workpaper/assignments',obligationsPath='/wip-workpaper/obligations';
export async function approvedBranchPolicy(f:Fixture,changes:V={},branch=f.job.branchId){
  const path='/v1/branches/'+branch+'/wip-policies',send=(url:string,payload:V,who='writer')=>f.app.inject({method:'POST',url,headers:{authorization:who,'idempotency-key':randomUUID()},payload});
  const policy=wipSaved(await send(path,{...proposedPolicy,effectiveDate:'2000-01-01',reviewDate:'2099-12-31',...changes}));
  const review=wipSaved(await send(path+'/'+policy.policyId+'/reviews',{action:'review_policy',policyRevision:policy.revision,policySha256:policy.sha256,decision:'approve',reason:'Controller compared the rules to signed project requirements.'},'reviewer'));
  return {policy,review};
}
export async function workpaperMapping(f:Fixture){
  const facts=wipSaved(await f.post(f.W,f.cite));
  const item={code:'ROOFING',title:'Roof system',description:'All supported roofing work',workCodes:['ROOF','FLASH']};
  const input={action:'assign_obligations',expectedRevision:0,expectedSha256:null,factsRevision:facts.revision,factsSha256:facts.sha256,obligations:[item],reason:null};
  const obligations=wipSaved(await f.post(obligationsPath,input));return {facts,item,input,obligations};
}
export const assignPolicy=(o:V,p:V,r:V)=>({action:'assign_policy',expectedRevision:0,expectedSha256:null,obligationsRevision:o.revision,obligationsSha256:o.sha256,
  policyId:p.policyId,policyRevision:p.revision,policySha256:p.sha256,reviewSha256:r.sha256,reason:null});
