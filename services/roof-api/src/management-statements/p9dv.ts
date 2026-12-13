import {allocation,centerFor,reference,selectedAccount} from './allocation.js';
import {bad,cents,conflict,exact,note,rule,type V} from './model.js';
export const actions=[rule('P9DV',(env,d)=>{
  const account=selectedAccount(env,d.account),source=reference(d.reference);
  if(!Array.isArray(d.grossRows)||d.grossRows.length<2)return bad('Enter positive and negative activity with supporting references.');
  const used=new Set<string>(),rows=d.grossRows.map((raw:V)=>{
    exact(raw,['center','amountCents','reference']);
    const center=centerFor(env,raw.center).code,amountCents=cents(raw.amountCents,true),ref=reference(raw.reference),key=JSON.stringify([center,ref]);
    if(used.has(key)||amountCents==='0')return bad('Identify each nonzero center entry with distinct source evidence.');
    used.add(key);return {center,amountCents,reference:ref};
  });
  const positive=rows.reduce((n:bigint,r:V)=>n+(BigInt(r.amountCents)>0n?BigInt(r.amountCents):0n),0n);
  const negative=rows.reduce((n:bigint,r:V)=>n+(BigInt(r.amountCents)<0n?BigInt(r.amountCents):0n),0n);
  if(positive===0n||negative===0n)return bad('Enter supported gross activity of both signs.');
  if(positive+negative!==BigInt(account.amountCents))return conflict('Signed gross activity must exactly reproduce the closed company account.');
  return {data:{account:account.code,grossRows:rows,reference:source,reason:note(d.reason)},
    result:{accountAllocation:allocation(env,account,rows,'documented_gross',source),positiveCents:String(positive),negativeCents:String(negative)}};
})];
