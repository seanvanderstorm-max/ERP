import {proposalHash} from '../proposals/presentation.js';
import {allocationResults} from './actual-dimensions.js';
import {actualFor,approvedBudget} from './actual-source.js';
import {comparePeriod,plannedAccounts,varianceRows,varianceTotals} from './monthly-variance.js';
import {currentScenarioComparison} from './scenario-report.js';
import {conflict,corrupt,edition,type Env,type V} from './model.js';

export function rollingOutlook(env:Env,throughMonth:string,choice?:V|null){
  const {approval,report}=approvedBudget(env);
  const selected=choice?currentScenarioComparison(env,choice):null,comparison=selected?.result.comparison;
  const scenarioComparison=selected?edition(selected):null;
  if(comparison&&comparison.baseline.sha256!==approval.sha256)return conflict('Choose a scenario based on this approved budget.');
  const missing=report.months.filter((m:V)=>m.month<=throughMonth&&!actualFor(env,m.month)).map((m:V)=>m.month);
  if(missing.length)return conflict('Attach company actuals for these elapsed months first: '+missing.join(', ')+'.');
  const months:V[]=report.months.map((m:V)=>{
    if(m.month>throughMonth){
      if(comparison){
        const modeled=comparison.months.find((model:V)=>model.month===m.month);
        if(!modeled)return corrupt();
        const accounts=varianceRows(plannedAccounts(env,m.rows),modeled.rows);
        const totals=varianceTotals(accounts);
        if(totals.budgetNetIncomeCents!==m.netIncomeCents||totals.actualNetIncomeCents!==modeled.scenarioNetIncomeCents)return corrupt();
        const rows=accounts.map(row=>({account:row.account,label:row.label,classification:row.classification,budgetCents:row.budgetCents,
          amountCents:row.actualCents,actualCents:null,profitImpactCents:row.profitImpactCents}));
        return {month:m.month,basis:'scenario',scenarioComparison,scenarioLabel:comparison.label,rows,
          incomeCents:modeled.scenarioIncomeCents,costOfSalesCents:modeled.scenarioCostOfSalesCents,expenseCents:modeled.scenarioExpenseCents,
          netIncomeCents:modeled.scenarioNetIncomeCents,budgetNetIncomeCents:m.netIncomeCents,profitImpactCents:modeled.differenceCents,plannedCapexCents:modeled.capexCents};
      }
      const rows=varianceRows(plannedAccounts(env,m.rows),[]).map(row=>({account:row.account,label:row.label,classification:row.classification,
        budgetCents:row.budgetCents,amountCents:row.budgetCents,actualCents:null,profitImpactCents:null}));
      return {month:m.month,basis:'budget',rows,incomeCents:m.incomeCents,costOfSalesCents:m.costOfSalesCents,expenseCents:m.expenseCents,
        netIncomeCents:m.netIncomeCents,budgetNetIncomeCents:m.netIncomeCents,profitImpactCents:null,plannedCapexCents:m.capexCents};
    }
    const compare=comparePeriod(env,m.month),observation=actualFor(env,m.month)!;
    const allocations=allocationResults(env,m.month).map(a=>({edition:edition(a),account:a.data.account,reference:a.data.reference,
      allocatedCents:a.result.allocatedCents,unallocatedCents:a.result.unallocatedCents,dimensions:a.result.allocations}));
    return {month:m.month,basis:'actual',rows:compare.rows.map(r=>({...r,amountCents:r.actualCents})),actuals:compare.actuals,seal:compare.seal,
      allocations,incomeCents:observation.result.incomeCents,costOfSalesCents:observation.result.costOfSalesCents,expenseCents:observation.result.expenseCents,
      netIncomeCents:compare.actualNetIncomeCents,budgetNetIncomeCents:compare.budgetNetIncomeCents,profitImpactCents:compare.netIncomeVarianceCents,plannedCapexCents:m.capexCents};
  });
  if(months.length!==12||new Set(months.map(m=>m.month)).size!==12)return corrupt();
  const sum=(key:string)=>months.reduce((n,m)=>n+BigInt(m[key]),0n);
  const net=sum('netIncomeCents'),baseline=sum('budgetNetIncomeCents');
  const outlook={throughMonth,baseline:approval,scenarioComparison,scenarioLabel:comparison?.label??null,months,netIncomeCents:String(net),baselineNetIncomeCents:String(baseline),
    profitImpactCents:String(net-baseline),incomeCents:String(sum('incomeCents')),costOfSalesCents:String(sum('costOfSalesCents')),expenseCents:String(sum('expenseCents'))};
  return {...outlook,reportSha256:proposalHash(outlook)};
}
export function requireCurrentOutlook(env:Env,event:V){
  if(rollingOutlook(env,event.data.throughMonth,event.data.scenarioComparison).reportSha256!==event.result.reportSha256)
    return conflict('The actuals, allocations or planning assumptions have changed. Prepare an updated outlook.');
}
