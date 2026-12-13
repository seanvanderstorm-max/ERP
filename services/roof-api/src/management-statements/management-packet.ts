import {proposalHash} from '../proposals/presentation.js';
import {adjustmentTrace,currentReconciliation} from './management-evidence.js';
import {conflict,corrupt,edition,requireEvent,type Env,type V} from './model.js';

export function preparedManagementPacket(env:Env,ref:V){
  const comment=requireEvent(env,ref,'write_management_commentary');
  const {reconciled,analysis,report,flow}=currentReconciliation(env,comment.data.reconciliation);
  if(flow.pending.length)return conflict('Decide or withdraw the '+flow.pending.length+' pending adjustment proposals before preparing the packet.');
  const latestComment=env.history.findLast(e=>e.action===comment.action&&e.data.reconciliation.sha256===reconciled.sha256);
  if(latestComment?.sha256!==comment.sha256)return conflict('Choose the current commentary for this reconciliation.');
  const dimensions=requireEvent(env,reconciled.data.rollup,'rollup_adjusted_dimensions');
  const centers=requireEvent(env,dimensions.data.centers,'build_adjusted_centers');
  const statement=requireEvent(env,analysis.data.statement,'reconcile_management_views');
  const ledger=flow.requests.map(e=>{
    const outcome=flow.outcomes.get(e.sha256)!;
    return {request:edition(e),requestedBy:e.actor,requestedAt:e.createdAt,requestReason:e.data.reason,transfer:e.result.transfer,
      decision:edition(outcome),decidedBy:outcome.actor,decidedAt:outcome.createdAt,decisionReason:outcome.data.reason,status:outcome.result.status};
  });
  const adjustments=flow.posted.filter(e=>e.result.transfer.kind==='reclassification').map(e=>adjustmentTrace(flow,e));
  const context=report.reportingContext;
  if(!context||context.entityId!==env.ctx.entityId||!context.sourceBookId||!context.sourceBookTitle||context.basis!=='accrual'||
      context.currency!==report.currency||!context.periodStart||!context.cutoff||!context.definitionVersion||!context.sourceSealedAt||
      !context.sourceSeal?.sha256||!context.policy?.sha256||!context.policy?.approval?.sha256||!context.policy?.submission?.sha256)return corrupt();
  const packet={schema:'roofus-management-statements-v1',currency:report.currency,month:report.month,accountingBasis:context.basis,reportingContext:context,
    workbookId:env.workbookId,analysis:edition(analysis),analysisLabel:analysis.data.label,statement:edition(statement),source:report,company:centers.result.company,
    rows:centers.result.rows,centers:centers.result.centers,branches:dimensions.result.branches,departments:dimensions.result.departments,
    reconciliation:reconciled.result,commentary:comment.data.commentary,adjustmentRegister:ledger,adjustments,
    editions:{centerStatement:edition(centers),dimensionStatement:edition(dimensions),reconciliation:edition(reconciled),commentary:edition(comment)}};
  const preparers=new Set([analysis.actor,comment.actor,centers.actor,dimensions.actor,reconciled.actor,...flow.requests.map(e=>e.actor)]);
  return {packet,packetSha256:proposalHash(packet),preparers,comment};
}
