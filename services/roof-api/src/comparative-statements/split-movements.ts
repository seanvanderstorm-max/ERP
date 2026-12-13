import {cashImpact} from './cash-class.js';
import {bad,cents,conflict,edition,note,wording,type Env,type V} from './model.js';
const activities=['operating','investing','financing'] as const;
export function availableEffect(env:Env,row:V){
  return env.history.filter(e=>e.action==='record_noncash_pair').reduce((remaining,e)=>
    remaining-(e.data.fromCode===row.code?BigInt(e.data.amountCents):0n)+(e.data.toCode===row.code?BigInt(e.data.amountCents):0n),cashImpact(row));
}
export function allocateActivity(env:Env,row:V,d:V){
  const treatment=d.treatment,bucket=d.bucket,sourceReference=wording(d.sourceReference,500,'the supporting workpaper reference');
  const common={code:row.code,bucket,treatment,sourceReference,reason:note(d.reason)};
  if(treatment==='single_activity'){
    if(!['operating','investing','financing','equity','noncash'].includes(bucket)||activities.some(a=>Object.hasOwn(d,a+'Cents')))
      return bad('Attest one activity without entering a mixed allocation.');
    return {data:common,components:[] as V[]};
  }
  if(treatment!=='documented_split'||bucket!=='mixed'||row.classification==='equity')return bad('Choose a documented split for a nonequity, noncash asset or liability.');
  const components=activities.map(activity=>({bucket:activity,cashEffectCents:cents(d[activity+'Cents'],true),reference:sourceReference}));
  const nonzero=components.filter(c=>c.cashEffectCents!=='0');
  if(nonzero.length<2)return bad('A documented split needs at least two nonzero cash flow activities.');
  if(nonzero.reduce((n,c)=>n+BigInt(c.cashEffectCents),0n)!==availableEffect(env,row))
    return conflict('The signed activities must add up to the account movement remaining after its documented noncash exchanges.');
  return {data:{...common,...Object.fromEntries(components.map(c=>[c.bucket+'Cents',c.cashEffectCents]))},components:nonzero};
}
export function classificationEvidence(env:Env,buckets:Map<string,string>){
  const splits:V[]=[],classifications:V[]=[];
  for(const [code,bucket] of [...buckets].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const e=env.history.findLast(x=>['designate_cash','classify_movement'].includes(x.action)&&x.data.code===code);
    if(!e)return conflict('Review the cash flow classification evidence for '+code+'.');
    if(bucket==='cash'){classifications.push({code,bucket,classificationEdition:edition(e)});continue;}
    if(!['single_activity','documented_split'].includes(e.data.treatment)||!e.data.sourceReference)
      return conflict('Declare the treatment and supporting workpaper for '+code+'.');
    const classificationEdition=edition(e);
    classifications.push({code,bucket,treatment:e.data.treatment,sourceReference:e.data.sourceReference,classificationEdition,
      priorSeal:env.book.priorClose.seal,currentSeal:env.book.currentClose.seal});
    if(bucket==='mixed'){
      for(const row of e.result.components)splits.push({code,...row,classificationEdition});
    }
  }
  return {classifications,splits};
}
