import {grossMargin} from './budget-report.js';
import {conflict,corrupt,edition,latest,requireEvent,type Env,type V} from './model.js';
import {getScenario,lineDriver,scenarioAmount} from './scenarios.js';

export function compareScenario(env:Env,pin:V){
  const {report,baseline,scenario}=getScenario(env,pin),changes=new Map<string,V>();
  for(const event of env.history){const change=event.result.change;if(change?.scenario.sha256===scenario.sha256)changes.set(change.driver,event);}
  const lines=new Map<string,V>(report.lines.map((line:V)=>[line.code,line])),accounts=new Map<string,V>(env.book.accounts.map((a:V)=>[a.code,a]));
  const months:V[]=report.months.map((m:V,index:number)=>{
    const totals:Record<string,bigint>={income:0n,cost_of_sales:0n,expense:0n,asset:0n};
    const rows=m.rows.map((r:V)=>{
      const sources=r.sources.map((s:V)=>{
        const line=lines.get(s.line);if(!line)return corrupt();
        const driver=lineDriver(line.kind),assumption=driver&&changes.get(driver);
        let value=BigInt(s.amountCents);
        if(assumption){
          if(s.amountCents!==line.monthlyCents[index])return corrupt();
          value=scenarioAmount(line,index,assumption.result.change.changeBps);
        }
        return {line:s.line,baselineCents:s.amountCents,amountCents:String(value)};
      });
      const amount=sources.reduce((sum:bigint,s:V)=>sum+BigInt(s.amountCents),0n);
      if(!(r.classification in totals))return corrupt();
      totals[r.classification]=totals[r.classification]!+amount;
      return {code:r.code,label:accounts.get(r.code)?.label??r.code,classification:r.classification,branch:r.branch,department:r.department,
        baselineCents:r.amountCents,amountCents:String(amount),differenceCents:String(amount-BigInt(r.amountCents)),sources};
    });
    const gross=totals.income!-totals.cost_of_sales!,income=gross-totals.expense!;
    if(String(totals.asset)!==m.capexCents)return corrupt();
    return {month:m.month,baselineNetIncomeCents:m.netIncomeCents,scenarioIncomeCents:String(totals.income),scenarioCostOfSalesCents:String(totals.cost_of_sales),
      scenarioExpenseCents:String(totals.expense),scenarioGrossProfitCents:String(gross),scenarioGrossMarginBps:grossMargin(gross,totals.income!),
      scenarioNetIncomeCents:String(income),differenceCents:String(income-BigInt(m.netIncomeCents)),capexCents:m.capexCents,rows};
  });
  const columns=['baselineNetIncomeCents','scenarioIncomeCents','scenarioCostOfSalesCents','scenarioExpenseCents','scenarioGrossProfitCents','scenarioNetIncomeCents','differenceCents','capexCents'];
  const amounts=Object.fromEntries(columns.map(k=>[k,String(months.reduce((n:bigint,m:V)=>n+BigInt(m[k]),0n))]));
  const totals={...amounts,scenarioGrossMarginBps:grossMargin(BigInt(amounts.scenarioGrossProfitCents!),BigInt(amounts.scenarioIncomeCents!))};
  return {scenario:edition(scenario),label:scenario.data.label,baseline:edition(baseline),assumptions:[...changes.values()].map(e=>({...e.result.change,edition:edition(e)})),months,totals};
}

export function currentScenarioComparison(env:Env,value:V){
  const event=requireEvent(env,value,'compare_scenario'),{baseline,scenario}=getScenario(env,event.data.scenario);
  if(latest(env,'approve_budget').sha256!==baseline.sha256||event.result.comparison.baseline.sha256!==baseline.sha256)return conflict('Choose a scenario from the current approved baseline.');
  const changed=env.history.slice(event.revision).some(e=>
    e.result.change?.scenario?.sha256===scenario.sha256||e.action==='compare_scenario'&&e.data.scenario.sha256===scenario.sha256);
  if(changed)return conflict('This scenario was updated. Recompare it and use its current comparison.');
  return event;
}
