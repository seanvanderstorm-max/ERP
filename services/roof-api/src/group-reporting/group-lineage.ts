import {proposalHash} from '../proposals/presentation.js';
import {adjustedTrial,archivedEnv,frozenTrial} from './report-trial.js';
import {conflict,corrupt,edition,type Env,type V} from './model.js';

export async function reproduceTrial(env:Env,pin:V){
  const {event,report}=frozenTrial(env,pin);
  const anchor=event.result.basis;
  if(anchor.through.revision!==event.revision-1)return corrupt();
  const rebuilt=await adjustedTrial(archivedEnv(env,anchor));
  if(rebuilt.reportSha256!==report.reportSha256||proposalHash(rebuilt)!==proposalHash(report))return corrupt();
  return {event,report:rebuilt};
}
export function accountTrace(report:V,accountCode:string){
  const account=report.rows.find((row:V)=>row.code===accountCode);
  if(!account)return conflict('Choose an account on the selected adjusted trial balance.');
  const entries:V[]=account.entries;
  if(!Array.isArray(entries))return corrupt();
  for(const layer of ['source','elimination','adjustment']){
    const part=entries.filter(item=>item.layer===layer);
    for(const side of ['debit','credit']){
      const total=part.reduce((n,item)=>n+BigInt(item[side+'Cents']),0n);
      if(String(total)!==account[layer+(side==='debit'?'DebitCents':'CreditCents')])return corrupt();
    }
  }
  const trace={code:account.code,label:account.label,classification:account.classification,netDebitCents:account.netDebitCents,
    entries,trialSha256:report.reportSha256,sourceEditions:report.sourceEditions.filter((s:V)=>entries.some(e=>e.sourceEntityId===s.fromEntityId))};
  return {...trace,traceSha256:proposalHash(trace)};
}
export async function tracedAccount(env:Env,trial:V,code:string){
  const {event,report}=await reproduceTrial(env,trial);
  return {trial:edition(event),trace:accountTrace(report,code)};
}
