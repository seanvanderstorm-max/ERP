import {conflict,edition,integer,note,requireEvent,type Env,type V} from './model.js';
import {extendUnits} from './quantities.js';
export function getScenario(env:Env,pin:V){
  const scenario=requireEvent(env,pin,'create_scenario'),baseline=requireEvent(env,scenario.data.baseline,'approve_budget');
  const source=requireEvent(env,baseline.result.set.approvedBaseline.report,'calculate_budget');
  return {scenario,baseline,report:source.result.report};
}
export function applyShock(env:Env,d:V,driver:string){
  const {scenario,report}=getScenario(env,d.scenario),changeBps=integer(d.changeBps,-10000,100000);
  const change={scenario:edition(scenario),driver,changeBps};
  const previous=env.history.filter(e=>e.result.change?.scenario?.sha256===scenario.sha256&&e.result.change.driver===driver).at(-1);
  const lines:V[]=report.lines.filter((line:V)=>lineDriver(line.kind)===driver);
  const months=env.book.months.map((month:string,i:number)=>{
    let basis=0n,adjusted=0n;
    for(const line of lines){basis+=BigInt(line.monthlyCents[i]);adjusted+=scenarioAmount(line,i,changeBps);}
    return {month,baselineCents:String(basis),scenarioCents:String(adjusted),differenceCents:String(adjusted-basis)};
  });
  return {data:{scenario:edition(scenario),changeBps,reason:note(d.reason)},result:{change,months,affectedLines:lines.map(l=>l.code),...(previous?{replaces:edition(previous)}:{})}};
}
export function scenarioAmount(line:V,index:number,bps:number){
  if(line.kind==='sales_units'||line.kind==='direct_cost'){
    return BigInt(extendUnits(line.monthlyUnits[index],line.kind==='sales_units'?line.unitPriceCents:line.unitCostCents,10000+bps));
  }
  return (BigInt(line.monthlyCents[index])*BigInt(10000+bps)+5000n)/10000n;
}
export function lineDriver(kind:string){return kind==='sales_units'?'selling_price':kind==='direct_cost'?'direct_cost':['headcount','labor_burden'].includes(kind)?'workforce':null;}
