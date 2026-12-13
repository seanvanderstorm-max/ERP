import {verifiedChart} from './chart.js';
import {code,conflict,note,rule,type V} from './model.js';
export const actions=[rule('P9CU',(env,d)=>{
  const key=code(d.code),row=verifiedChart(env).rows.find(x=>x.code===key);
  if(!row)return conflict('Choose a reporting account in the comparison.');
  const trace=(side:string)=>{
    const close=env.book[side+'Close'],source=close.rows.find((r:V)=>r.code===row[side+'Code']);
    return {present:!!source,amountCents:source?.amountCents??null,accountCode:source?.code??null,
      traceSha256:source?.traceSha256??null,seal:close.seal,trialSha256:close.trialSha256,month:close.month};
  };
  return {data:{code:key,reason:note(d.reason)},result:{code:key,prior:trace('prior'),current:trace('current')}};
})];
