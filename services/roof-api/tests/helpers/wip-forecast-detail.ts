import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {adjustmentFixture} from './wip-cost-adjustments.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const commitmentPath='/wip-workpaper/commitments';
export function observedCommitment(overrides:V={}){
  return {action:'record_commitment',expectedRevision:0,expectedSha256:null,sourceSystem:'Builder ledger US',accountReference:'Commercial division',vendorName:'TX sheet metal',
    reference:'PO-782',lineReference:'1',kind:'purchase_order',category:'materials',commitmentDate:'2025-10-01',asOfDate:'2025-10-15',
    committedCents:'500000',remainingCents:'300000',description:'Coping still on order',evidence:{kind:'external_reference',reference:'Vendor order confirmation',sha256:'c'.repeat(64)},reason:null,...overrides};
}
export async function forecastFixture(){
  const f=await adjustmentFixture();try{
    const F='/wip-workpaper/forecasts/'+f.cutoff,C=commitmentPath,state=async()=>(await f.get(F)).json();
    const review=(pending:V,who='reviewer')=>f.post(C+'/'+pending.sourceId,{action:'review_commitment',...fileHead(pending),decision:'verify',reason:'Verified the supplier confirmation and outstanding balance.'},randomUUID(),who);
    const observe=async(cmd:V,previous?:V)=>{const pending=wipSaved(await f.post(previous?C+'/'+previous.sourceId:C,cmd));return wipSaved(await review(pending));};
    const prepare=(s:V,changes:Record<string,V>={})=>({action:'prepare_forecast',expectedRevision:s.revision,expectedSha256:s.sha256,basisSha256:s.basis.sha256,
      categories:s.basis.categories.map((d:V)=>({category:d.category,eligibleCommitmentCents:d.commitmentCents,remainingEstimateCents:'0',eligibleRemainingEstimateCents:'0',basis:'The supervisor verified the remaining scope for this category.',...changes[d.category]})),
      reason:s.revision?'Reviewed the updated forecast inputs.':null});
    return {...f,F,C,forecastState:state,reviewCommitment:review,observe,prepare};
  }catch(e){await f.close();throw e;}
}
