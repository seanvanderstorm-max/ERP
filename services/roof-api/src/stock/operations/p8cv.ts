import type {V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation} from './common.js';
import {calculateClose} from './cross-close-calculation.js';
import {closeAccess,closeSources,edition,prepaidReconciliation,stockReconciliation} from './cross-close-sources.js';
import {field,operation,pin,reason,type Definition,type Env} from './journal.js';
import {financialCutoff} from './stock-value-math.js';
import {serviceProfitAccess} from './p8cu.js';
import {moneyReview,moneyWrite} from './stock-value-position.js';

export const closeAction='prepare_cross_workflow_reconciliation',closeGrants=serviceProfitAccess;
export async function reproduceClose(env:Env,p:V){
  await closeAccess(env);
  const e=await edition(env,p,closeAction);
  const actual=await calculateClose(env,e.result.basis);
  if(actual.packetSha256!==e.result.packetSha256||proposalHash(actual.sections)!==proposalHash(e.result.sections)||proposalHash(actual.differences)!==proposalHash(e.result.differences))
    return conflict('The reconciled packet could not be reproduced from the original source editions.');
  return {reproduced:true,packet:pin(e),...actual};
}
export const actions:Definition[]=[{
  phase:'P8CV',action:closeAction,title:'Prepare a cross-workflow reconciliation',access:closeGrants,actionGrants:moneyWrite,
  fields:[field('cutoff','Reconciliation cutoff','date'),operation('stock','Branch stock reconciliation',stockReconciliation,'reconciled'),
    operation('prepaid','Branch prepaid reconciliation',prepaidReconciliation,'reconciled'),field('evidence','Close preparation evidence','textarea')],
  async execute(env,d){
    await closeAccess(env);
    const cutoff=financialCutoff(d.cutoff),basis=await closeSources(env,cutoff,d.stock,d.prepaid),report=await calculateClose(env,basis);
    return {status:'pending_review',data:{cutoff,stock:basis.stock,prepaid:basis.prepaid,evidence:reason(d.evidence)},
      result:{basis,...report,summary:'Prepared four reconciliations through '+cutoff+' with '+report.differences.length+' differences.'}};
  }
},{
  phase:'P8CV',action:'review_cross_workflow_reconciliation',title:'Independently review the close packet',access:closeGrants,review:true,actionGrants:moneyReview,
  fields:[operation('packet','Prepared close packet',closeAction,'pending_review'),{...field('decision','Review outcome','select'),choices:['confirm_matched','acknowledge_differences']},
    field('review','Review and difference disposition','textarea')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.packet,closeAction,'pending_review');
    if(p.actor===env.ctx.subject)return conflict('A second person must review this reconciliation.');
    const verified=await reproduceClose(env,pin(p)),decision=oneOf(d.decision,['confirm_matched','acknowledge_differences']);
    if((verified.disposition==='matched')!==(decision==='confirm_matched'))return conflict('Choose the outcome that agrees with the retained source differences.');
    return {prior:p,status:'reviewed',data:{packet:pin(p),decision,review:reason(d.review)},
      result:{...p.result,decision,preparedBy:p.actor,summary:decision==='confirm_matched'?'Independent review confirmed all controls matched.':'Independent review acknowledged the recorded differences.'}};
  }
},{
  phase:'P8CV',action:'reproduce_cross_workflow_reconciliation',title:'Reproduce a reviewed close packet',access:closeGrants,review:true,actionGrants:moneyReview,
  fields:[operation('packet','Reviewed close packet',closeAction,'reviewed')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.packet,closeAction,'reviewed'),verified=await reproduceClose(env,pin(p));
    return {status:'reproduced',data:{packet:pin(p)},result:{...verified,summary:'Reproduced the original four sections and their signed packet digest.'}};
  }
}];
