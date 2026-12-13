import {proposalHash} from '../proposals/presentation.js';
import {compareObservedWeek} from './forecast-comparison.js';
import {historicalEvent,savedSnapshot} from './forecast-baseline.js';
import {verifiedForecastSources} from './source-lineage.js';
import {completedCashWeek,latestActual} from './weekly-actual.js';
import {corrupt,edition,type Env,type V} from './model.js';

export async function forecastReconciliation(env:Env,selected:V,asOfOn:string){
  const baseline=savedSnapshot(env,selected),rows:V[]=[];
  const sources:V[]=[{kind:'approved_forecast',edition:edition(baseline.approval)},
    {kind:'forecast_basis',edition:baseline.basis},...await verifiedForecastSources(env,baseline.facts,baseline.basis)];
  for(const w of baseline.facts.weeks){
    const actual=latestActual(env,w.startOn);
    if(!actual){
      rows.push({week:w.week,weekStart:w.startOn,weekEnd:w.endOn,status:completedCashWeek(w.endOn,asOfOn)?'missing':'not_yet_due',forecast:{openingCents:w.openingCents,
        inflowCents:w.inflowCents,outflowCents:w.outflowCents,endingCents:w.endingCents},actual:null,variance:null});
      continue;
    }
    const comparison=compareObservedWeek(env,baseline,edition(actual));
    rows.push(comparison);sources.push({kind:'approved_actual',weekStart:w.startOn,edition:edition(actual)},
      {kind:'original_statement',weekStart:w.startOn,source:comparison.originalStatement});
  }
  const observed=rows.filter(row=>row.actual!==null).length,differences=rows.filter(row=>row.status==='difference').length;
  const counts={weeks:rows.length,observed,missing:rows.length-observed,differences};
  const dueMissingCount=rows.filter(r=>r.status==='missing').length,futureCount=rows.filter(r=>r.status==='not_yet_due').length;
  const disposition=counts.differences||dueMissingCount?'differences':observed?'matched':'awaiting_observations';
  const packet={approvedSnapshot:edition(baseline.approval),projectionSha256:baseline.projectionSha256,asOfOn,counts,dueMissingCount,futureCount,disposition,rows,sources};
  return {...packet,packetSha256:proposalHash(packet)};
}
export async function reconstructForecastPacket(env:Env,prepared:V){
  const anchor=historicalEvent(env,prepared.result.through,env.history.map(e=>e.action));
  if(anchor.revision>=prepared.revision)return corrupt();
  const packet=await forecastReconciliation({...env,history:env.history.slice(0,anchor.revision)},prepared.data.snapshot,prepared.result.packet.asOfOn);
  if(packet.packetSha256!==prepared.result.packet.packetSha256||proposalHash(packet)!==proposalHash(prepared.result.packet))return corrupt();
  return packet;
}
