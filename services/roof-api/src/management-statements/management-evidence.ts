import {managementEdition} from './analysis-edition.js';
import {requireCurrentWorkflow} from './adjusted-view.js';
import {workflow} from './management-transfers.js';
import {conflict,edition,requireEvent,type Env,type V} from './model.js';

export function currentReconciliation(env:Env,ref:V){
  const reconciled=requireEvent(env,ref,'reconcile_management_adjustments'),{analysis,report}=managementEdition(env,reconciled.result.analysis);
  requireCurrentWorkflow(env,analysis,reconciled.result.workflowSha256);
  return {reconciled,analysis,report,flow:workflow(env,analysis)};
}
export function adjustmentTrace(flow:ReturnType<typeof workflow>,decision:V){
  if(!flow.posted.some(e=>e.sha256===decision.sha256))return conflict('Select an approved decision from this reconciliation.');
  const original=decision.result.transfer.original?flow.posted.find(e=>e.sha256===decision.result.transfer.original.sha256)!:decision;
  const lineage=flow.requests.filter(e=>e.sha256===original.data.proposal.sha256||e.result.transfer.original?.sha256===original.sha256);
  return {original:edition(original),transfer:original.result.transfer,decisions:lineage.map(e=>{
    const outcome=flow.outcomes.get(e.sha256);
    return {request:edition(e),requestedBy:e.actor,requestedAt:e.createdAt,requestReason:e.data.reason,transfer:e.result.transfer,
      outcome:outcome?edition(outcome):null,status:outcome?.result.status??'pending',decidedBy:outcome?.actor??null,decidedAt:outcome?.createdAt??null,
      decisionReason:outcome?.data.reason??null};
  })};
}
