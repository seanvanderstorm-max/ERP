import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {approvedBranchPolicy,assignmentPath,assignPolicy,obligationsPath} from './wip-assignment.js';
import {assignedWorkpaper} from './wip-price.js';
import {wipSaved,type V} from './wip-workpaper.js';
export async function customerAcceptanceFixture(){
  const f=await assignedWorkpaper();try{
    const facts=f.obligations.facts,obligations=wipSaved(await f.post(obligationsPath,{action:'assign_obligations',...fileHead(f.obligations),factsRevision:facts.revision,factsSha256:facts.sha256,reason:'Map separately accepted construction phases.',
      obligations:[{code:'MAIN',title:'Main roof',description:'Roof membrane.',workCodes:['ROOF']},{code:'FLASH',title:'Flashing',description:'Sheet metal and flashing.',workCodes:['FLASH']}]}));
    const policy=await approvedBranchPolicy(f,{name:'Customer signature required',method:'point_in_time_acceptance'});
    const assignment=wipSaved(await f.post(assignmentPath+'/'+f.cutoff,{...assignPolicy(obligations,policy.policy,policy.review),...fileHead(f.assignment),reason:'Use the approved acceptance policy.'}));
    const price=wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json()))),A='/wip-workpaper/acceptances/'+f.cutoff,state=async()=>(await f.get(A)).json();
    const observation=(s:V,code:string,allocatedCents:string|null=null)=>({action:'record_acceptance',expectedRevision:s.revision,expectedSha256:s.sha256,assignmentRevision:s.assignment.revision,
      assignmentSha256:s.assignment.sha256,obligationCode:code,mode:'observed',signer:'Customer school representative',acceptedDate:'2025-10-09',reference:'Customer signed acceptance '+code,
      reason:'Compared the signed owner acceptance with the actual mapped work.',evidence:{kind:'external_reference',reference:'Original signed '+code,sha256:'9'.repeat(64)},
      allocatedCents,priceRevision:allocatedCents===null?null:s.price.revision,priceSha256:allocatedCents===null?null:s.price.sha256,allocationBasis:allocatedCents===null?null:'Customer pricing schedule identifies this obligation.'});
    const decision=(s:V,p:V,mode='verify')=>({action:'review_acceptance',expectedRevision:s.revision,expectedSha256:s.sha256,targetId:p.id,targetSha256:p.sha256,decision:mode,reason:'Independently compared customer proof to the promised work.'});
    const review=async(p:V,mode='verify')=>wipSaved(await f.post(A,decision(await state(),p,mode),randomUUID(),'reviewer'));
    return {...f,A,state,observation,decision,review,acceptanceAssignment:assignment,acceptancePrice:price,acceptanceMap:obligations,acceptancePolicy:policy};
  }catch(e){await f.close();throw e;}
}
