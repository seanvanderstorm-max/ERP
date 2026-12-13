import {conflict,type Env,type V} from './model.js';
export const moneyColumns=['incomeCents','costOfSalesCents','grossProfitCents','expenseCents','netIncomeCents','capexCents'] as const;
const column:Record<string,string>={income:'incomeCents',cost_of_sales:'costOfSalesCents',expense:'expenseCents',asset:'capexCents'};
export function summarize(months:V[]){
  const totals=Object.fromEntries(moneyColumns.map(key=>[key,String(months.reduce((sum,row)=>sum+BigInt(row[key]),0n))]));
  return {...totals,grossMarginBps:grossMargin(BigInt(totals.grossProfitCents!),BigInt(totals.incomeCents!))};
}
export function grossMargin(gross:bigint,revenue:bigint){
  if(revenue===0n)return null;
  const magnitude=gross<0n?-gross:gross;
  const rounded=(magnitude*20000n+revenue)/(2n*revenue);
  return String(gross<0n?-rounded:rounded);
}
export function calculateBudget(env:Env){
  const {book}=env;
  for(const pool of book.pools)if(!pool.allocations.length)return conflict('Complete the allocation for overhead pool '+pool.line+'.');
  const accounts=new Map<string,V>(book.accounts.map((a:V)=>[a.code,a])),pools=new Map<string,V>(book.pools.map((p:V)=>[p.line,p]));
  const months=book.months.map((month:string,i:number)=>{
    const totals:Record<string,bigint>={incomeCents:0n,costOfSalesCents:0n,expenseCents:0n,capexCents:0n};
    const grouped=new Map<string,V>();
    for(const line of book.lines){
      const account=accounts.get(line.account)!,classification=account.classification as string;
      const amount=line.monthlyCents[i],pool=pools.get(line.code);
      const parts:V[]=pool?pool.allocations.map((a:V)=>({branch:a.branch,department:a.department,amountCents:a.monthlyCents[i]})):[{branch:line.branch,department:line.department,amountCents:amount}];
      if(parts.reduce((sum,p)=>sum+BigInt(p.amountCents),0n)!==BigInt(amount))return conflict('The overhead allocation differs from its source line.');
      totals[column[classification]!]=totals[column[classification]!]!+BigInt(amount);
      for(const part of parts){
        const key=JSON.stringify([line.account,part.branch,part.department]),prior=grouped.get(key);
        const source={line:line.code,amountCents:part.amountCents};
        if(prior){prior.amountCents=String(BigInt(prior.amountCents)+BigInt(part.amountCents));prior.sources.push(source);}
        else grouped.set(key,{code:line.account,classification,branch:part.branch,department:part.department,amountCents:part.amountCents,sources:[source]});
      }
    }
    const rows=[...grouped.values()].sort((a,b)=>a.code.localeCompare(b.code)||String(a.branch??'').localeCompare(String(b.branch??''))||String(a.department??'').localeCompare(String(b.department??'')));
    const income=totals.incomeCents!,cogs=totals.costOfSalesCents!,expense=totals.expenseCents!;
    return {month,...Object.fromEntries(Object.entries(totals).map(([key,v])=>[key,String(v)])),
      grossProfitCents:String(income-cogs),grossMarginBps:grossMargin(income-cogs,income),netIncomeCents:String(income-cogs-expense),rows};
  });
  return {currency:'USD',basis:'management_budget',periodStart:book.periodStart,periodEnd:book.periodEnd,months,totals:summarize(months),lines:book.lines};
}
