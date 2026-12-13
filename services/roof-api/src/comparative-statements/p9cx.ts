import {movementRow} from './cash-class.js';
import {pairs} from './pairs.js';
import {bad,cents,note,rule} from './model.js';
export const actions=[rule('P9CX',(env,d)=>{
  const from=movementRow(env,d.fromCode),to=movementRow(env,d.toCode),amountCents=cents(d.amountCents);
  if(BigInt(amountCents)===0n)return bad('Enter a positive noncash amount.');
  const data={fromCode:from.code,toCode:to.code,amountCents,reason:note(d.reason)};
  const {remaining}=pairs(env,data);
  return {data,result:{fundingRemainingCents:String(remaining.get(from.code)),receivingRemainingCents:String(remaining.get(to.code))}};
})];
