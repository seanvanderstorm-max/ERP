import {inventoryFixture,observedCost} from './wip-cost-inventory.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const classPath='/wip-workpaper/cost-classifications/';
export async function classificationFixture(){
  const f=await inventoryFixture(),K=classPath+f.cutoff;
  try{
    await f.record(observedCost());
    await f.record(observedCost({category:'materials',reference:'MAT-25',amountCents:'120000'}));
    await f.record(observedCost({category:'materials',reference:'MAT-C',amountCents:'-10000',evidenceKind:'credit'}));
    await f.record(observedCost({category:'equipment',reference:'CRANE-99',amountCents:'7300'}));
    const candidates=(await f.get(f.W+'/candidates')).json().items,inventory=wipSaved(await f.post(f.W,f.select(candidates,(await f.get(f.W)).json())));
    const command=(decisions:V[],state:V)=>({action:'classify_costs',expectedRevision:state.revision,expectedSha256:state.sha256,inventoryRevision:state.inventory.revision,
      inventorySha256:state.inventory.sha256,decisions,reason:state.revision?'Reviewed a different documented treatment.':null});
    const decisions=(await f.get(K)).json().rows.map((r:V)=>({key:r.key,disposition:r.source.category==='labor'?'eligible':r.source.category==='materials'?'excluded':'awaiting_evidence',
      ruleCode:r.applicableRules[0]??null,reason:r.source.category==='equipment'?'No equipment-specific policy rule.':'Checked the source against the named cost rule.'}));
    return {...f,K,candidates,inventory,decisions,command};
  }catch(e){await f.close();throw e;}
}
