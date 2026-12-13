import {proposalHash} from '../proposals/presentation.js';
import {sealedEvidence} from '../group-reporting/group-seal.js';
import {historical} from '../group-reporting/model.js';
import {loadGroup} from '../group-reporting/service.js';
import {conflict,corrupt,edition,latest,pin,requireEvent,type Env,type V} from './model.js';
export {inCalendar as fiscalMonth} from './dimensions.js';

export const profitClass=(classification:string)=>['income','cost_of_sales','expense'].includes(classification);
export function approvedBudget(env:Env){
  const approval=latest(env,'approve_budget');
  const submission=requireEvent(env,approval.data.submission,'submit_budget');
  const event=requireEvent(env,submission.data.report,'calculate_budget');
  if(!Array.isArray(event.result.report?.months))return corrupt();
  return {approval:edition(approval),report:event.result.report};
}
export function actualFor(env:Env,period:string){
  return env.history.findLast(e=>e.action==='attach_sealed_actuals'&&e.data.month===period);
}
export async function closeActuals(env:Env,raw:V,period:string){
  const seal=pin(raw);
  const source=await loadGroup(env.c,env.ctx,seal.id,seal.revision);
  const record=historical(source,seal,'seal_group_close');
  const evidence=await sealedEvidence(source,record.data.approval);
  if(evidence.evidenceSha256!==record.result.evidenceSha256||evidence.packet.packetSha256!==record.result.packetSha256)return corrupt();
  const {trial,income}=evidence;
  const [year,m]=period.split('-').map(Number) as [number,number];
  if(trial.reportingEntityId!==env.ctx.entityId||trial.currency!=='USD'||source.book.calendar?.basis!=='accrual'||
     trial.periodStart!==period+'-01'||trial.periodEnd!==new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)||
     trial.sourceEditions.length!==1||trial.sourceEditions[0].fromEntityId!==env.ctx.entityId)
    return conflict('Choose the sealed USD accrual close for this legal entity alone and the entire selected month.');
  const rows:V[]=[...income.income,...income.costOfSales,...income.expenses].map(r=>({
    code:r.code,label:r.label,classification:r.classification,amountCents:r.amountCents,
  }));
  const snapshot={month:period,seal,sourceTitle:trial.title,evidenceSha256:evidence.evidenceSha256,rows,
    incomeCents:income.revenueCents,costOfSalesCents:income.costOfSalesCents,expenseCents:income.operatingExpenseCents,netIncomeCents:income.netIncomeCents};
  return {...snapshot,actualsSha256:proposalHash(snapshot)};
}
