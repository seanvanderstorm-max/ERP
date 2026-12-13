import {proposalHash} from '../proposals/presentation.js';
import {currentCenters} from './adjusted-view.js';
import {conflict,edition,note,requireEvent,rule,type V} from './model.js';
function totals(items:V[]){
  const amounts=new Map<string,bigint>();
  for(const r of items)amounts.set(r.account,(amounts.get(r.account)??0n)+BigInt(r.amountCents));
  return amounts;
}
export const actions=[rule('P9EO',(env,d)=>{
  const rollup=requireEvent(env,d.rollup,'rollup_adjusted_dimensions'),{snapshot,report}=currentCenters(env,rollup.data.centers),view=snapshot.result;
  const each=(units:V[])=>totals(units.flatMap(u=>u.rows));
  const checks=[totals(view.rows),each(view.centers),each(rollup.result.branches),each(rollup.result.departments)];
  const accounts=(report.accounts as V[]).map(a=>{
    const before=BigInt(a.amountCents),values=checks.map(table=>table.get(a.code)??0n);
    if(values.some(value=>value!==before))return conflict('The adjusted and original totals disagree for '+a.code+'.');
    return {account:a.code,label:a.label,classification:a.classification,originalCents:a.amountCents,adjustedCents:String(values[0]),
      centerCents:String(values[1]),branchCents:String(values[2]),departmentCents:String(values[3]),differenceCents:'0'};
  });
  for(const [key,value] of Object.entries(view.company))if(report.company[key]!==value)return conflict('The adjusted company result disagrees with its source statement.');
  const result={analysis:view.analysis,analysisLabel:view.analysisLabel,company:view.company,sealedCompany:report.company,accounts,
    differenceCents:'0',sourceSha256:report.statementSha256,workflowSha256:view.workflowSha256,viewSha256:view.viewSha256,rollupSha256:rollup.result.rollupSha256};
  return {data:{rollup:edition(rollup),reason:note(d.reason)},result:{...result,reconciliationSha256:proposalHash(result)}};
})];
