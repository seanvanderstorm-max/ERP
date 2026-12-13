import {proposalHash} from '../proposals/presentation.js';
import {balanceClass,verifiedChart} from './chart.js';
import {classifications} from './cash-class.js';
import {pairs} from './pairs.js';
import {classificationEvidence} from './split-movements.js';
import {conflict,latest,type Env} from './model.js';
export function preparedBasis(env:Env){
  latest(env,'compare_income');latest(env,'compare_balance_sheets');
  const {rows}=verifiedChart(env),buckets=classifications(env),{records,remaining}=pairs(env);
  const balanceRows=rows.filter(r=>balanceClass(r.classification));
  const {classifications:control,splits}=classificationEvidence(env,buckets);
  const cashCodes=[...buckets].filter(([,b])=>b==='cash').map(([code])=>code).sort();
  for(const r of balanceRows){
    if(!buckets.has(r.code)&&(r.priorCents!=='0'||r.currentCents!=='0'))return conflict('Classify the balance sheet account '+r.code+' before review.');
    if(buckets.get(r.code)==='noncash'&&remaining.get(r.code)!==0n)return conflict('Explain both sides of the remaining noncash movement for '+r.code+'.');
    if(buckets.get(r.code)==='mixed'&&splits.filter(s=>s.code===r.code).reduce((n,s)=>n+BigInt(s.cashEffectCents),0n)!==remaining.get(r.code))
      return conflict('Update the documented split for '+r.code+' after the change in noncash exchanges.');
  }
  if(!cashCodes.length&&!(env.book.priorClose.documentedZero&&env.book.currentClose.documentedZero))
    return conflict('Identify the cash accounts included in each monthly close.');
  const basis={periods:env.book.periods,currency:'USD',accountingBasis:'accrual',rows,
    cashCodes,classifications:control,splits,
    noncashPairs:records,earnings:{priorCents:env.book.priorClose.netIncomeCents,currentCents:env.book.currentClose.netIncomeCents},
    sources:{prior:env.book.priorClose.seal,current:env.book.currentClose.seal},
    evidence:{prior:env.book.priorClose.evidenceSha256,current:env.book.currentClose.evidenceSha256}};
  return {...basis,basisSha256:proposalHash(basis)};
}
