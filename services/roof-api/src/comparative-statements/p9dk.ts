import {conflict,edition,note,requireEvent,rule,wording} from './model.js';
export const actions=[rule('P9DK',(env,d)=>{
  const checks=requireEvent(env,d.checks,'check_statement_ties');
  if(env.history.some(e=>e.action==='approve_comparative_packet'&&e.data.checks.sha256===checks.sha256))
    return conflict('Run a new cross-check before preparing revised commentary.');
  const prior=env.history.findLast(e=>e.action==='annotate_comparison'&&e.data.checks.sha256===checks.sha256);
  const commentary=wording(d.commentary,3000,'statement commentary');
  return {data:{checks:edition(checks),commentary,reason:note(d.reason)},result:{basisSha256:checks.result.basisSha256,commentary,supersedes:prior?edition(prior):null}};
})];
