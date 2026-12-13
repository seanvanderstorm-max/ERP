import {proposalHash} from '../proposals/presentation.js';
import {managementEdition} from './analysis-edition.js';
import {workflow} from './management-transfers.js';
import {conflict,corrupt,edition,requireEvent,type Env,type V} from './model.js';
const compare=(a:string|null,b:string|null)=>a===b?0:a===null?1:b===null?-1:a<b?-1:1;
export function profit(rows:V[],field='amountCents'){
  const ledger=new Map<string,bigint>([['income',0n],['cost_of_sales',0n],['expense',0n]]);
  for(const row of rows){
    const amount=ledger.get(row.classification);
    if(amount===undefined)return corrupt();
    ledger.set(row.classification,amount+BigInt(row[field]));
  }
  const revenue=ledger.get('income')!,direct=ledger.get('cost_of_sales')!,expense=ledger.get('expense')!,gross=revenue-direct;
  return {revenueCents:String(revenue),costOfSalesCents:String(direct),grossProfitCents:String(gross),expenseCents:String(expense),netIncomeCents:String(gross-expense)};
}
export function unitRows(rows:V[],dimension:string,units:{key:string|null;label:string}[]){
  const groups=new Map<string|null,Map<string,V>>(units.map(u=>[u.key,new Map()]));
  for(const r of rows){
    const group=groups.get(r[dimension]);if(!group)return corrupt();
    const a=group.get(r.account)??{account:r.account,label:r.label,classification:r.classification,originalCents:'0',adjustmentCents:'0',amountCents:'0'};
    for(const k of ['originalCents','adjustmentCents','amountCents'])a[k]=String(BigInt(a[k])+BigInt(r[k]));
    group.set(r.account,a);
  }
  return units.map(u=>{
    const accounts=[...groups.get(u.key)!.values()].sort((a,b)=>compare(a.account,b.account));
    return {...u,rows:accounts,original:profit(accounts,'originalCents'),totals:profit(accounts)};
  });
}
export function adjustedView(env:Env,ref:V){
  const {analysis,report}=managementEdition(env,ref),flow=workflow(env,analysis);
  const centers=new Map<string,V>((report.centers as V[]).map(r=>[r.code,r]));
  const accounts=new Map<string,V>((report.accounts as V[]).map(r=>[r.code,r]));
  const rowsByKey=new Map<string,V>();
  function row(account:string,center:string|null){
    const key=JSON.stringify([account,center]);
    if(!rowsByKey.has(key)){
      const a=accounts.get(account),unit=center===null?null:centers.get(center);
      if(!a||(center!==null&&!unit))return corrupt();
      rowsByKey.set(key,{account,label:a.label,classification:a.classification,center,branchId:unit?.branchId??null,
        department:unit?.department??null,originalCents:'0',adjustmentCents:'0',amountCents:'0'});
    }
    return rowsByKey.get(key)!;
  }
  for(const r of report.rows){
    const target=row(r.account,r.center);
    if(target.branchId!==r.branchId||target.department!==r.department||target.classification!==r.classification)return corrupt();
    target.originalCents=String(BigInt(target.originalCents)+BigInt(r.amountCents));
  }
  for(const d of flow.posted){
    const t=d.result.transfer,source=row(t.account,t.fromCenter),destination=row(t.account,t.toCenter);
    source.adjustmentCents=String(BigInt(source.adjustmentCents)-BigInt(t.transferCents));
    destination.adjustmentCents=String(BigInt(destination.adjustmentCents)+BigInt(t.transferCents));
  }
  const rows=[...rowsByKey.values()].sort((a,b)=>compare(a.account,b.account)||compare(a.center,b.center));
  for(const r of rows)r.amountCents=String(BigInt(r.originalCents)+BigInt(r.adjustmentCents));
  const units=[...(report.centers as V[]).map(c=>({key:c.code as string|null,label:String(c.label)})),{key:null,label:'Unassigned'}];
  const view={analysis:edition(analysis),analysisLabel:analysis.data.label,sourceSha256:report.statementSha256,month:report.month,currency:report.currency,
    workflowSha256:flow.workflowSha256,posted:flow.posted.map(edition),pending:flow.pending.map(edition),rows,centers:unitRows(rows,'center',units),company:profit(rows)};
  return {...view,viewSha256:proposalHash(view)};
}
export function requireCurrentWorkflow(env:Env,analysis:V,expected:string){
  if(workflow(env,analysis).workflowSha256!==expected)return conflict('An adjustment proposal or decision changed. Rebuild the adjusted reports and reconciliation.');
}
export function currentCenters(env:Env,ref:V){
  const result=requireEvent(env,ref,'build_adjusted_centers'),{analysis,report}=managementEdition(env,result.data.analysis);
  requireCurrentWorkflow(env,analysis,result.result.workflowSha256);
  return {snapshot:result,analysis,report};
}
