import {historicalEvent} from './forecast-baseline.js';
import {forecastReconciliation,reconstructForecastPacket} from './reconciliation.js';
import {conflict,edition,field,pin,txDay,wording,type Rule} from './model.js';
export const actions:Rule[]=[{
  phase:'P9Z',action:'prepare_forecast_reconciliation',title:'Prepare forecast reconciliation',readGrants:['jobs:read','documents:read'],
  fields:[field('snapshot','Approved forecast to reconcile','cash-event',['approve_forecast_snapshot']),field('reason','Reconciliation preparation note','textarea')],
  async execute(env,d){
    const packet=await forecastReconciliation(env,d.snapshot,txDay());
    return {data:{snapshot:pin(d.snapshot),reason:wording(d.reason,1500,'the reconciliation basis')},
      result:{through:edition(env.history.at(-1)!),packet}};
  }
},{
  phase:'P9Z',action:'review_forecast_reconciliation',title:'Review forecast reconciliation',review:true,readGrants:['jobs:read','documents:read'],
  fields:[field('packet','Prepared reconciliation','cash-event',['prepare_forecast_reconciliation']),
    field('decision','Review decision','select',['confirm_matched','acknowledge_differences','acknowledge_pending']),field('reason','Review explanation','textarea')],
  async execute(env,d){
    const prepared=historicalEvent(env,d.packet,['prepare_forecast_reconciliation']);
    if(prepared.actor===env.ctx.subject)return conflict('A different person must review the reconciliation.');
    if(env.history.some(e=>e.action==='review_forecast_reconciliation'&&e.data.packet.sha256===prepared.sha256))return conflict('This reconciliation was already reviewed.');
    const packet=await reconstructForecastPacket(env,prepared);
    const current=await forecastReconciliation(env,prepared.data.snapshot,packet.asOfOn);
    if(current.packetSha256!==packet.packetSha256)return conflict('Observed cash changed. Prepare a new reconciliation.');
    const expectedDecision={matched:'confirm_matched',differences:'acknowledge_differences',awaiting_observations:'acknowledge_pending'}[packet.disposition];
    if(d.decision!==expectedDecision)
      return conflict('The decision must reflect the actual variances and unobserved weeks.');
    return {data:{packet:edition(prepared),decision:d.decision,reason:wording(d.reason,1500,'the review explanation')},
      result:{packetSha256:packet.packetSha256,projectionSha256:packet.projectionSha256,disposition:packet.disposition,counts:packet.counts,approvedSnapshot:packet.approvedSnapshot}};
  }
}];
