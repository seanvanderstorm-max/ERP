import {managementEdition,pinnedAnalysis} from './analysis-edition.js';
import {requestEvent,workflow} from './management-transfers.js';
import {conflict,edition,note,rule} from './model.js';
export const actions=[rule('P9EJ',(env,d)=>{
  const req=requestEvent(env,d.proposal),{analysis}=managementEdition(env,req.result.analysis);
  if(req.actor!==env.ctx.subject)return conflict('Only the person who prepared a pending proposal can withdraw it.');
  if(workflow(env,analysis).outcomes.has(req.sha256))return conflict('This proposal already has a decision.');
  return {data:{proposal:edition(req),reason:note(d.reason)},result:{...pinnedAnalysis(analysis),status:'withdrawn',transfer:req.result.transfer,
    transferCents:req.result.transferCents,proposal:edition(req)}};
})];
