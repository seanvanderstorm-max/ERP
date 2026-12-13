import {proposalHash} from '../proposals/presentation.js';
import {bad,code,conflict,edition,pin,requireEvent,type Env,type V} from './model.js';

export function transferAmount(raw:unknown):string{
  if(typeof raw!=='string'||! /^-?[1-9]\d{0,18}$/.test(raw))return bad('Enter a nonzero signed dollar amount.');
  return raw;
}
export function destination(report:V,raw:unknown):string|null{
  if(raw==='@unassigned')return null;
  const value=code(raw);
  if(!report.centers.some((c:V)=>c.code===value))return conflict('Select a cost center from the original management statement.');
  return value;
}
const workflowActions=new Set(['propose_management_adjustment','request_management_reversal','withdraw_management_adjustment','decide_management_adjustment']);
export function workflow(env:Env,analysis:V){
  const events=env.history.filter(e=>workflowActions.has(e.action)&&e.result.analysis?.sha256===analysis.sha256);
  const requests=events.filter(e=>['propose_management_adjustment','request_management_reversal'].includes(e.action));
  const outcomes=new Map<string,V>();
  for(const e of events)if(e.action==='withdraw_management_adjustment'||e.action==='decide_management_adjustment')outcomes.set(e.data.proposal.sha256,e);
  const posted=events.filter(e=>e.action==='decide_management_adjustment'&&e.data.decision==='approve');
  const pending=requests.filter(req=>!outcomes.has(req.sha256));
  return {events,requests,outcomes,posted,pending,workflowSha256:proposalHash(events.map(edition))};
}
export function requestEvent(env:Env,ref:V){
  const p=pin(ref),candidate=env.history[p.revision-1];
  if(!candidate||!['propose_management_adjustment','request_management_reversal'].includes(candidate.action))
    return conflict('Select an adjustment or reversal proposal.');
  return requireEvent(env,ref,candidate.action);
}
export function availableBalance(report:V,posted:V[],account:string,center:string|null){
  let total=(report.rows as V[]).filter(r=>r.account===account&&r.center===center).reduce((n,r)=>n+BigInt(r.amountCents),0n);
  for(const d of posted){
    const t=d.result.transfer;
    if(t.account!==account)continue;
    const value=BigInt(t.transferCents);
    if(t.fromCenter===center)total-=value;
    if(t.toCenter===center)total+=value;
  }
  return total;
}
export function projectedTransfer(report:V,posted:V[],t:V,original?:V){
  const amount=BigInt(t.transferCents),from=availableBalance(report,posted,t.account,t.fromCenter),to=availableBalance(report,posted,t.account,t.toCenter);
  const supported=amount>0n?from>=amount:from<=amount;
  // An exact reversal may restore a pre-existing opposite-sign balance if its destination still has the original post-transfer balance.
  if(!supported&&(!original||String(from)!==original.result.toAfterCents))
    return conflict('The source center has '+String(from)+' cents available for this account. Review the signed amount and any subsequent transfers.');
  return {fromBeforeCents:String(from),toBeforeCents:String(to),fromAfterCents:String(from-amount),toAfterCents:String(to+amount)};
}
