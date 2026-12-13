import {adjustmentTrace,currentReconciliation} from './management-evidence.js';
import {edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9EP',(env,d)=>{
  const {reconciled,analysis,report,flow}=currentReconciliation(env,d.reconciliation),decision=requireEvent(env,d.decision,'decide_management_adjustment');
  const trace=adjustmentTrace(flow,decision);
  return {data:{reconciliation:edition(reconciled),decision:edition(decision),reason:note(d.reason)},result:{
    analysis:edition(analysis),reconciliationSha256:reconciled.result.reconciliationSha256,seal:report.seal,trace}};
})];
