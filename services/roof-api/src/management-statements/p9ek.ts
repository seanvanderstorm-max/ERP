import {managementEdition,pinnedAnalysis} from './analysis-edition.js';
import {projectedTransfer,requestEvent,workflow} from './management-transfers.js';
import {bad,conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9EK',(env,d)=>{
  const req=requestEvent(env,d.proposal),{analysis,report}=managementEdition(env,req.result.analysis),flow=workflow(env,analysis);
  if(req.actor===env.ctx.subject)return conflict('A different person must decide on the proposal.');
  if(!['approve','return'].includes(d.decision))return bad('Choose approve or return.');
  if(flow.outcomes.has(req.sha256))return conflict('This proposal already has a decision.');
  const t=req.result.transfer,original=t.original?requireEvent(env,t.original,'decide_management_adjustment'):undefined;
  if(original&&flow.posted.some(e=>e.result.transfer.original?.sha256===original.sha256))return conflict('The original approved adjustment has already been reversed.');
  const balances=d.decision==='approve'?projectedTransfer(report,flow.posted,t,original):{};
  return {data:{proposal:edition(req),decision:d.decision,reason:note(d.reason)},result:{...pinnedAnalysis(analysis),
    proposal:edition(req),status:d.decision==='approve'?'approved':'returned',transfer:t,transferCents:t.transferCents,...balances}};
})];
