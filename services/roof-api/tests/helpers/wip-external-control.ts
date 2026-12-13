import {randomUUID} from 'node:crypto';
import {positionFixture} from './wip-position.js';
import {wipSaved,type V} from './wip-workpaper.js';
export function recordControl(s:V,patch:V={}){
  return {action:'record_external_control',expectedRevision:s.revision,expectedSha256:s.sha256,positionRevision:s.position.revision,positionSha256:s.position.sha256,sourceSystem:'QuickBooks US',
    accountReference:'Tarrant / WIP control 1210-2210',reportReference:'October job contract position detail',throughDate:s.cutoff,reportDate:'2025-11-02',currency:'USD',signConvention:'overbilling_positive',
    externalCents:'301537',evidence:{kind:'external_reference',reference:'Original October control report for school job',sha256:'a'.repeat(64)},reason:'Checked the signed amount and direction on the external USD job-level control.',...patch};
}
export const controlDecision=(s:V,e:V,decision='accept')=>({action:'review_external_control',expectedRevision:s.revision,expectedSha256:s.sha256,targetId:e.id,targetSha256:e.sha256,decision,reason:'Controller verified the source, cutoff, job and stated sign on the report.'});
export async function externalControlFixture(){
  const f=await positionFixture();try{
    const acceptedPosition=await f.decidePosition(await f.preparePosition()),C=f.P+'/control',control=async(who='writer')=>(await f.get(C,who)).json();
    const prepare=async(patch:V={})=>wipSaved(await f.post(C,recordControl(await control(),patch)));
    const review=async(p:V,decision='accept')=>wipSaved(await f.post(C,controlDecision(await control(),p,decision),randomUUID(),'reviewer'));
    return {...f,C,acceptedPosition,control,prepareControl:prepare,reviewControl:review};
  }catch(e){await f.close();throw e;}
}
