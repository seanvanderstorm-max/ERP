import {managementBasis} from './review-basis.js';
import {bad,conflict,corrupt,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9EC',async(env,d)=>{
  if(!['approve','request_changes'].includes(d.decision))return bad('Choose a review decision.');
  const submission=requireEvent(env,d.submission,'submit_management_basis');
  if(env.book.state!=='submitted'||env.history.findLast(e=>e.action==='submit_management_basis')?.sha256!==submission.sha256)
    return conflict('Review the current submitted attribution basis.');
  const basis=await managementBasis(env);
  if(submission.result.basis.basisSha256!==basis.basisSha256)return corrupt();
  const preparers=new Set([submission.actor,...basis.reportingContext.policy.editions.flatMap(e=>[e.actor,e.sourceAttributionActor]).filter(Boolean)]);
  if(preparers.has(env.ctx.subject))return conflict('Another person must review the prepared statement and its effective allocations.');
  return {data:{submission:edition(submission),decision:d.decision,reason:note(d.reason)},result:{basisSha256:basis.basisSha256,
    incompleteAccounts:basis.coverage.incompleteAccounts,set:{state:d.decision==='approve'?'approved':'draft'}}};
})];
