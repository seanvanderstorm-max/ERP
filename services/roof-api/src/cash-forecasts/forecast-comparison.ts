import {calendarDay} from '../supplements/package-submissions.js';
import {approvedActual} from './weekly-actual.js';
import {savedSnapshot} from './forecast-baseline.js';
import {conflict,edition,type Env,type V} from './model.js';

export function compareObservedWeek(env:Env,baseline:ReturnType<typeof savedSnapshot>,selection:V){
  const actual=approvedActual(env,selection),start=actual.observed.data.weekStart;
  const week=baseline.facts.weeks.find((w:V)=>w.startOn===start);
  if(!week)return conflict('The observation falls outside the approved forecast horizon.');
  const forecast={openingCents:week.openingCents,inflowCents:week.inflowCents,outflowCents:week.outflowCents,endingCents:week.endingCents};
  const observed={openingCents:actual.amounts.openingCents,inflowCents:actual.amounts.inflowCents,outflowCents:actual.amounts.outflowCents,
    endingCents:actual.amounts.closingCents};
  const variance={openingCents:String(BigInt(observed.openingCents)-BigInt(forecast.openingCents)),
    inflowCents:String(BigInt(observed.inflowCents)-BigInt(forecast.inflowCents)),outflowCents:String(BigInt(observed.outflowCents)-BigInt(forecast.outflowCents)),
    endingCents:String(BigInt(observed.endingCents)-BigInt(forecast.endingCents))};
  return {week:week.week,weekStart:start,weekEnd:week.endOn,forecast,actual:observed,variance,
    status:Object.values(variance).some(value=>value!=='0')?'difference':'matched',
    baselineTiming:calendarDay(baseline.approval.createdAt,'America/Chicago')<start?'before_week':'retrospective',
    approvedSnapshot:edition(baseline.approval),approvedObservation:edition(actual.approval),originalStatement:actual.source,
    observedAt:actual.approval.createdAt,projectionSha256:baseline.projectionSha256};
}
