import {proposalHash} from '../proposals/presentation.js';
import {edition,type Env,type V} from './model.js';

export function outlookPacket(env:Env,outlook:V){
  const current=new Map<string,V>();
  for(const e of env.history.filter(e=>e.action==='explain_variance'&&e.data.outlook.sha256===outlook.sha256))
    current.set(e.data.month+'|'+e.data.account,e);
  const explanations=[...current.values()].map(e=>({...e.result,actor:e.actor,edition:edition(e)}));
  const unexplained:V[]=[];
  for(const m of outlook.result.months.filter((m:V)=>m.basis==='actual'))for(const row of m.rows)
    if(row.varianceCents!=='0'&&!current.has(m.month+'|'+row.account))
      unexplained.push({month:m.month,account:row.account,varianceCents:row.varianceCents,profitImpactCents:row.profitImpactCents});
  const packet={outlook:edition(outlook),reportSha256:outlook.result.reportSha256,scenarioComparison:outlook.result.scenarioComparison,
    scenarioLabel:outlook.result.scenarioLabel,explanations,unexplained,
    netIncomeCents:outlook.result.netIncomeCents,baselineNetIncomeCents:outlook.result.baselineNetIncomeCents,profitImpactCents:outlook.result.profitImpactCents};
  return {...packet,packetSha256:proposalHash(packet)};
}
