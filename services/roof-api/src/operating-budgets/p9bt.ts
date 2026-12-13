import {conflict,edition,note,requireEvent,rule,type Env,type Rule,type V} from './model.js';
function submitted(env:Env,d:V){
  const submission=requireEvent(env,d.submission,'submit_budget');
  if(env.book.state!=='submitted'||env.history.at(-1)!.sha256!==submission.sha256)return conflict('Review the current submitted budget.');
  if(env.ctx.subject===submission.actor)return conflict('A different person must review the submitted budget.');
  return submission;
}
export const actions:Rule[]=[rule('P9BT',(env,d)=>{
  const submission=submitted(env,d),report=requireEvent(env,submission.data.report,'calculate_budget');
  if(report.actor===env.ctx.subject)return conflict('A different person must approve the exact budget calculation. Return it for revision if needed.');
  return {data:{submission:edition(submission),reason:note(d.reason)},result:{totals:report.result.report.totals,
    set:{state:'approved',approvedBaseline:{submission:edition(submission),report:edition(report),approvedBy:env.ctx.subject}}}};
}),{phase:'P9BT',action:'return_budget',title:'Return a submitted budget for revision',scope:'budget',fields:[{key:'submission',label:'Submitted budget',type:'edition',choices:['submit_budget']},{key:'reason',label:'Reason for return',type:'textarea'}],review:true,
  execute(env,d){const submission=submitted(env,d);return {data:{submission:edition(submission),reason:note(d.reason)},result:{set:{state:'draft'}}};}}];
