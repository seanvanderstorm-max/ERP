import {actualFor,approvedBudget} from './actual-source.js';
import {dimensions} from './dimensions.js';
import {bad,cents,conflict,exact,type Env,type V} from './model.js';

export function distribution(env:Env,value:unknown,actualAmount:bigint){
  if(actualAmount===0n)return bad('There is no company actual amount to allocate.');
  if(!Array.isArray(value)||!value.length)return bad('Enter the supported branch or department allocations.');
  const seen=new Set<string>();let assigned=0n;
  const rows=value.map((r:V)=>{
    exact(r,['branch','department','amountCents'],['amountCents']);
    const {branch,department}=dimensions(env,r);
    if(!branch&&!department)return bad('Choose a registered branch or department for each amount.');
    const key=JSON.stringify([branch,department]);
    if(seen.has(key))return bad('Each branch and department combination may appear once.');
    seen.add(key);const amount=BigInt(cents(r.amountCents,true));
    if(amount===0n||amount*actualAmount<0n)return bad('Use nonzero allocations with the same sign as the company amount.');
    assigned+=amount;
    return {branch,department,amountCents:String(amount)};
  });
  if((actualAmount>=0n&&assigned>actualAmount)||(actualAmount<0n&&assigned<actualAmount))return bad('Allocations exceed the recorded company actual.');
  return {rows,allocatedCents:String(assigned),unallocatedCents:String(actualAmount-assigned)};
}
export function allocationResults(env:Env,period:string){
  const actual=actualFor(env,period);
  if(!actual)return conflict('Attach the monthly company actuals first.');
  const seen=new Set<string>(),current:V[]=[];
  for(const e of [...env.history].reverse()){
    if(e.action!=='attribute_actuals'||e.data.month!==period||seen.has(e.data.account))continue;
    seen.add(e.data.account);
    if(e.result.actuals.sha256===actual.sha256)current.push(e);
  }
  return current.sort((a,b)=>a.data.account.localeCompare(b.data.account));
}
export function budgetByDimension(env:Env,period:string,account:string){
  const rows:V[]=approvedBudget(env).report.months.find((m:V)=>m.month===period).rows;
  const dimensions=new Map<string,V>();
  for(const row of rows.filter(r=>r.code===account)){
    const branch=row.branch||null,department=row.department||null,key=JSON.stringify([branch,department]);
    const prior=dimensions.get(key);
    dimensions.set(key,{branch,department,budgetCents:String(BigInt(prior?.budgetCents??'0')+BigInt(row.amountCents))});
  }
  return [...dimensions.values()];
}
