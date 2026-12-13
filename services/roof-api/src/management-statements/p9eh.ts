import {conflict,edition,note,requireEvent,rule,wording} from './model.js';
export const actions=[rule('P9EH',(env,d)=>{
  const source=requireEvent(env,d.statement,'reconcile_management_views'),label=wording(d.label,160,'analysis edition name');
  if(env.history.some(e=>e.action==='open_management_analysis'&&e.data.label.toLowerCase()===label.toLowerCase()))
    return conflict('Choose a distinct name for the analysis edition.');
  const report=source.result.report;
  return {data:{statement:edition(source),label,reason:note(d.reason)},result:{analysisLabel:label,month:report.month,currency:report.currency,
    reportingContext:report.reportingContext,company:report.company,seal:report.seal,accounts:report.accounts,centers:report.centers,sourceSha256:report.statementSha256}};
})];
