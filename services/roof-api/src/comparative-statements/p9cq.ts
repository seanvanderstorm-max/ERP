import {cents,conflict,integer,latest,note,rule} from './model.js';
export const actions=[rule('P9CQ',(env,d)=>{
  latest(env,'calculate_variances');
  const amountCents=cents(d.amountCents),basisPoints=integer(d.basisPoints,0,1000000);
  if(BigInt(amountCents)===0n&&basisPoints===0)return conflict('Set at least one positive threshold.');
  const threshold={amountCents,basisPoints};
  return {data:{...threshold,reason:note(d.reason)},result:{set:{threshold}}};
})];
