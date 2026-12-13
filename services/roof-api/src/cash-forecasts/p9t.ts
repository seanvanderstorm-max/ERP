import {proposalHash} from '../proposals/presentation.js';
import {conflict,edition,field,txDay,wording,type Rule} from './model.js';
import {forecastFacts,historicalEvent} from './forecast-baseline.js';

export const actions:Rule[]=[{
  phase:'P9T',action:'prepare_forecast_snapshot',title:'Prepare a dated forecast',
  fields:[field('label','Forecast version name','text'),field('reason','Preparation note','textarea')],
  async execute(env,d){
    const label=wording(d.label,160,'a forecast version name'),reason=wording(d.reason,1500,'a preparation note');
    const facts=forecastFacts(env.plan!),source=edition(env.history.at(-1)!);
    return {data:{label,reason},result:{label,preparedOn:txDay(),source,facts,projectionSha256:proposalHash(facts)}};
  }
},{
  phase:'P9T',action:'approve_forecast_snapshot',title:'Approve a dated forecast',review:true,
  fields:[field('snapshot','Prepared forecast','cash-event',['prepare_forecast_snapshot']),field('reason','Approval note','textarea')],
  async execute(env,d){
    const candidate=historicalEvent(env,d.snapshot,['prepare_forecast_snapshot']);
    if(candidate.actor===env.ctx.subject)return conflict('A different person must review the prepared forecast.');
    if(env.history.some(e=>e.action==='approve_forecast_snapshot'&&e.data.snapshot.sha256===candidate.sha256))
      return conflict('This forecast version has already been approved.');
    const fingerprint=proposalHash(forecastFacts(env.plan!));
    if(fingerprint!==candidate.result.projectionSha256)return conflict('The projected forecast changed. Prepare a new version for approval.');
    return {data:{snapshot:edition(candidate),reason:wording(d.reason,1500,'an approval note')},
      result:{label:candidate.result.label,approvedOn:txDay(),preparedBy:candidate.actor,
        prepared:edition(candidate),source:candidate.result.source,projectionSha256:fingerprint}};
  }
}];
