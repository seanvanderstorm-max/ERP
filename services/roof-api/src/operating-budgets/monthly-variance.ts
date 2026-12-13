import {actualFor,approvedBudget,profitClass} from './actual-source.js';
import {conflict,corrupt,edition,type Env,type V} from './model.js';

const zero=()=>({budget:0n,actual:0n});
export function plannedAccounts(env:Env,rows:V[]){
  const labels=new Map<string,string>(env.book.accounts.map((a:V)=>[a.code,a.label]));
  return rows.map(row=>({...row,label:labels.get(row.code)??row.code}));
}
export function varianceRows(plans:V[],actuals:V[]){
  const accounts=new Map<string,{account:string;label:string;classification:string;budget:bigint;actual:bigint}>();
  function add(row:V,side:'budget'|'actual'){
    if(!profitClass(row.classification))return;
    const code=row.code;
    const item=accounts.get(code)??{account:code,label:row.label??code,classification:row.classification,...zero()};
    if(item.classification!==row.classification)return corrupt();
    item[side]+=BigInt(row.amountCents);accounts.set(code,item);
  }
  for(const plan of plans)add(plan,'budget');
  for(const actual of actuals)add(actual,'actual');
  return [...accounts.values()].sort((a,b)=>a.account.localeCompare(b.account)).map(r=>{
    const delta=r.actual-r.budget,impact=r.classification==='income'?delta:-delta;
    return {account:r.account,label:r.label,classification:r.classification,budgetCents:String(r.budget),actualCents:String(r.actual),
      varianceCents:String(delta),profitImpactCents:String(impact),effect:impact>0n?'favorable':impact<0n?'unfavorable':'on_budget'};
  });
}
export function varianceTotals(rows:V[]){
  const net=(key:string)=>rows.reduce((s,r)=>s+BigInt(r[key])*(r.classification==='income'?1n:-1n),0n);
  const plan=net('budgetCents'),actual=net('actualCents');
  return {budgetNetIncomeCents:String(plan),actualNetIncomeCents:String(actual),netIncomeVarianceCents:String(actual-plan)};
}
export function comparePeriod(env:Env,period:string){
  const {approval,report}=approvedBudget(env);
  const budget=report.months.find((m:V)=>m.month===period),actual=actualFor(env,period);
  if(!budget)return corrupt();
  if(!actual)return conflict('Attach the sealed company actuals for '+period+' before comparing it.');
  const rows=varianceRows(plannedAccounts(env,budget.rows),actual.result.rows),totals=varianceTotals(rows);
  if(totals.actualNetIncomeCents!==actual.result.netIncomeCents||totals.budgetNetIncomeCents!==budget.netIncomeCents)return corrupt();
  return {month:period,approval,actuals:edition(actual),seal:actual.data.seal,rows,...totals};
}
