import {managementEdition,pinnedAnalysis} from './analysis-edition.js';
import {projectedTransfer,workflow} from './management-transfers.js';
import {conflict,edition,note,requireEvent,rule,wording} from './model.js';
export const actions=[rule('P9EL',(env,d)=>{
  const original=requireEvent(env,d.original,'decide_management_adjustment'),{analysis,report}=managementEdition(env,original.result.analysis);
  const t=original.result.transfer,flow=workflow(env,analysis);
  if(original.data.decision!=='approve'||t.kind!=='reclassification')return conflict('Select an approved original reclassification.');
  if([...flow.pending,...flow.posted].some(e=>e.result.transfer.original?.sha256===original.sha256))
    return conflict('There is already a pending or approved reversal for this adjustment.');
  const reference=wording(d.reference,600,'reversal evidence'),transfer={kind:'reversal',account:t.account,original:edition(original),
    fromCenter:t.toCenter,toCenter:t.fromCenter,transferCents:t.transferCents,reference};
  const balances=projectedTransfer(report,flow.posted,transfer,original);
  return {data:{original:edition(original),reference,reason:note(d.reason)},result:{...pinnedAnalysis(analysis),status:'pending',transfer,
    transferCents:t.transferCents,...balances}};
})];
