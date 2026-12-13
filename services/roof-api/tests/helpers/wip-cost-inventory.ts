import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {assignedWorkpaper} from './wip-price.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const costPath='/wip-workpaper/cost-sources',inventoryPath='/wip-workpaper/cost-inventories/';
export function observedCost(overrides:V={}){
  return {action:'record_cost',expectedRevision:0,expectedSha256:null,sourceSystem:'QuickBooks US',accountReference:'Commercial company file',
    vendorName:'North TX Labor',reference:'L-203',lineReference:'1',evidenceKind:'invoice',category:'labor',serviceDate:'2025-09-20',accountingDate:'2025-10-03',
    amountCents:'3200000',description:'Verified installation labor for the main membrane.',evidence:{kind:'external_reference',reference:'Job ledger, L-203 line 1',sha256:'8'.repeat(64)},reason:null,...overrides};
}
export async function inventoryFixture(cutoff='2025-10-31'){
  const f=await assignedWorkpaper(cutoff),W=inventoryPath+cutoff;
  const review=(pending:V,decision='verify')=>f.post(costPath+'/'+pending.sourceId,{action:'review_cost',...fileHead(pending),decision,reason:'Checked dated source, project and signed cents.'},randomUUID(),'reviewer');
  const record=async(input:V)=>{const p=wipSaved(await f.post(costPath,input));return wipSaved(await review(p));};
  const select=(items:V[],state:V)=>({action:'select_costs',expectedRevision:state.revision,expectedSha256:state.sha256,assignmentRevision:state.assignment.revision,
    assignmentSha256:state.assignment.sha256,selections:items.map(g=>({key:g.key,sourceSha256:g.source.sha256})),reason:state.revision?'Reviewed a changed cost source selection.':null});
  return {...f,W,record,reviewCost:review,select};
}
