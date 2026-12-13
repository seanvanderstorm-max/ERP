import {cashMovements,cashOpening,flowSummary,sumField} from './cash-bridge.js';
import {bad,conflict,note,rule,wording} from './model.js';
export const actions=[rule('P9DD',(env,d)=>{
  const {basis}=cashOpening(env,d.opening),flow=flowSummary(env,d.opening,'financing');
  if(typeof d.signedCapitalCents!=='string'||! /^(?:0|-?[1-9]\d{0,18})$/.test(d.signedCapitalCents))
    return bad('Enter net cash contributed or distributed as signed whole cents.');
  const capital=BigInt(d.signedCapitalCents),priorEarnings=BigInt(basis.earnings.priorCents);
  const equityRows=cashMovements(basis).filter(r=>r.bucket==='equity');
  if(sumField(equityRows,'cashEffectCents')!==priorEarnings+capital)
    return conflict('Document cash capital and any noncash equity transactions before classifying financing cash.');
  const capitalReference=wording(d.capitalReference,500,'capital movement evidence');
  return {data:{opening:flow.open,signedCapitalCents:String(capital),capitalReference,reason:note(d.reason)},
    result:{...flow,equityRows,capitalReference,capitalMovementCents:String(capital),priorEarningsTransferCents:String(priorEarnings),
      netFlowCents:String(BigInt(flow.movementCents)+capital)}};
})];
