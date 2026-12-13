import {managementEdition,pinnedAnalysis} from './analysis-edition.js';
import {destination,projectedTransfer,transferAmount,workflow} from './management-transfers.js';
import {code,conflict,note,rule,wording,type V} from './model.js';
export const actions=[rule('P9EI',(env,d)=>{
  const {analysis,report}=managementEdition(env,d.analysis),account=code(d.account);
  if(!report.accounts.some((a:V)=>a.code===account))return conflict('Choose an income statement account on the pinned management statement.');
  const fromCenter=destination(report,d.fromCenter),toCenter=destination(report,d.toCenter);
  if(fromCenter===toCenter)return conflict('Select two different cost centers for a reclassification.');
  const transferCents=transferAmount(d.transferCents),reference=wording(d.reference,600,'supporting document reference');
  const transfer={kind:'reclassification',account,fromCenter,toCenter,transferCents,reference};
  const balances=projectedTransfer(report,workflow(env,analysis).posted,transfer);
  return {data:{analysis:d.analysis,account,fromCenter:d.fromCenter==='@unassigned'?'@unassigned':fromCenter,
    toCenter:d.toCenter==='@unassigned'?'@unassigned':toCenter,transferCents,reference,reason:note(d.reason)},result:{...pinnedAnalysis(analysis),status:'pending',transfer,transferCents,...balances}};
})];
