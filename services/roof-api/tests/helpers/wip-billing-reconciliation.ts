import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {measurementFixture} from './wip-measurement.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const billingLinePath='/wip-workpaper/billing-sources';
export function billingLine(overrides:V={}){
  return {action:'record_billing_line',expectedRevision:0,expectedSha256:null,sourceSystem:'QuickBooks US',accountReference:'Tarrant actual general ledger',documentKey:'QBO-INV-875',reference:'INV-875',
    lineReference:'01',kind:'invoice',billingDate:'2025-10-02',description:'Earned roof construction invoiced including customer retainage.',grossCents:'3800000',retainedCents:'380000',taxCents:'0',reverses:null,
    evidence:{kind:'external_reference',reference:'Posted invoice archive',sha256:'5'.repeat(64)},reason:null,...overrides};
}
export const originalPin=(e:V)=>({sourceId:e.sourceId,revision:e.revision,sha256:e.sha256});
export async function billingWorkpaperFixture(){
  const f=await measurementFixture();try{
    const B='/wip-workpaper/billings/'+f.cutoff,S=billingLinePath,state=async(who='writer')=>(await f.get(B,who)).json();
    const review=(p:V,who='reviewer')=>f.post(S+'/'+p.sourceId,{action:'review_billing_line',...fileHead(p),decision:'verify',reason:'Independent controller verified posted line and account detail.'},randomUUID(),who);
    const record=async(d:V,prior?:V)=>{const p=wipSaved(await f.post(prior?S+'/'+prior.sourceId:S,d));return wipSaved(await review(p));};
    const save=(s:V)=>({action:'save_billing_reconciliation',expectedRevision:s.revision,expectedSha256:s.sha256,previewSha256:s.preview.sha256,sourceReference:'October reviewed invoice and credit register',
      evidence:{kind:'external_reference',reference:'Posted billings through cutoff',sha256:'8'.repeat(64)},reason:s.revision?'Reconciled the new or changed billing entries.':null});
    return {...f,billingPath:B,S,billingState:state,reviewBill:review,recordBill:record,saveBills:save};
  }catch(e){await f.close();throw e;}
}
