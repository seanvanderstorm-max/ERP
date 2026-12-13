import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {approvedBranchPolicy,assignmentPath,assignPolicy,workpaperMapping} from './wip-assignment.js';
import {workpaperFixture,wipSaved,type V} from './wip-workpaper.js';

export const changePath='/wip-workpaper/signed-changes',bridgePath='/wip-workpaper/price-bridges/';
export async function assignedWorkpaper(day='2025-10-31'){
  const f=await workpaperFixture({signedDate:'2020-01-01'});
  try{
    const {policy,review}=await approvedBranchPolicy(f),{obligations}=await workpaperMapping(f);
    const assignment=wipSaved(await f.post(assignmentPath+'/'+day,assignPolicy(obligations,policy,review))),B=bridgePath+day;
    const observed=(reference:string,amountCents:string,sha256:string)=>({action:'record_change',expectedRevision:0,expectedSha256:null,baseRevision:f.signed.revision,baseSha256:f.signed.sha256,
      reference,signer:'Customer representative',signedDate:'2025-09-01',effectiveDate:'2025-09-15',amountCents,description:'Signed scope pricing '+reference,
      evidence:{kind:'external_reference',reference:'Controlled source '+reference,sha256},reason:null});
    const verify=(pending:V)=>f.post(changePath+'/'+pending.changeId,{action:'review_change',...fileHead(pending),decision:'verify',reason:'Compared the original signed amount.'},randomUUID(),'reviewer');
    const bridgeCommand=(state:V)=>({action:'save_price_bridge',expectedRevision:state.revision,expectedSha256:state.sha256,assignmentRevision:state.assignment.revision,assignmentSha256:state.assignment.sha256,
      previewSha256:state.preview.sha256,reason:state.revision?'Update the reviewed signed price evidence.':null});
    return {...f,B,cutoff:day,assignment,policy,review,obligations,observed,verify,bridgeCommand};
  }catch(e){await f.close();throw e;}
}
