import {classificationFixture} from './wip-cost-classification.js';
import {wipSaved,type V} from './wip-workpaper.js';

export async function adjustmentFixture(){
  const f=await classificationFixture();
  try{
    const classification=wipSaved(await f.post(f.K,f.command(f.decisions,(await f.get(f.K)).json())));
    const Q=f.K+'/adjustments',state=async()=>(await f.get(Q)).json();
    const common=(s:V,action='adjust_cost')=>({action,expectedRevision:s.revision,expectedSha256:s.sha256,
      classificationRevision:classification.revision,classificationSha256:classification.sha256,adjustmentDate:f.cutoff,
      reason:'Reconciled the original vendor document with the reviewed cost policy.',
      evidence:{kind:'external_reference',reference:'Controller cost reconciliation',sha256:'e'.repeat(64)}});
    const row=(s:V,ref:string)=>s.items.find((r:V)=>r.source.reference===ref);
    const move=(s:V,ref:string,kind:string,amountCents:string,from:string,to:string|null)=>{
      const r=row(s,ref),rule=r.applicableRules[0]?.code??null;
      return {...common(s),key:r.key,kind,amountCents,fromDisposition:from,fromRuleCode:rule,toDisposition:to,toRuleCode:to?rule:null};
    };
    return {...f,classification,Q,state,common,move};
  }catch(e){await f.close();throw e;}
}
