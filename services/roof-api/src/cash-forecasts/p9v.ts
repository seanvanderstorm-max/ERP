import {compareObservedWeek} from './forecast-comparison.js';
import {savedSnapshot} from './forecast-baseline.js';
import {conflict,field,wording,type Rule} from './model.js';

export const actions:Rule[]=[{
  phase:'P9V',action:'backtest_forecast_week',title:'Compare forecast and actual cash',
  fields:[field('snapshot','Approved forecast','cash-event',['approve_forecast_snapshot']),
    field('actual','Approved weekly actual','cash-event',['approve_weekly_actual']),field('reason','Variance explanation','textarea')],
  async execute(env,d){
    const result=compareObservedWeek(env,savedSnapshot(env,d.snapshot),d.actual);
    if(env.history.some(e=>e.action==='backtest_forecast_week'&&e.data.snapshot.sha256===result.approvedSnapshot.sha256&&e.data.actual.sha256===result.approvedObservation.sha256))
      return conflict('This approved forecast and observation already have a recorded comparison.');
    const reason=wording(d.reason,1500,'a variance explanation');
    return {data:{snapshot:result.approvedSnapshot,actual:result.approvedObservation,reason},result:{...result,explanation:reason}};
  }
}];
