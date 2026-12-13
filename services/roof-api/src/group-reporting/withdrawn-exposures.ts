import {activeBy,localSide} from './intercompany.js';
import {resolvePair} from './elimination.js';
import {paidSince} from './settlements.js';
import type {Env,V} from './model.js';

function fullyEliminated(env:Env,match:V){
 return ['balance','activity'].every(kind=>env.history.some(e=>e.data.match?.sha256===match.sha256&&e.result.elimination?.kind===kind));
}
function verifiedReplacement(env:Env,withdrawal:V,matches:V[]):V|null{
 const claims=env.incoming.filter(m=>m.kind==='intercompany_assertion'&&m.fromWorkbookId===withdrawal.fromWorkbookId);
 const withdrawals=env.incoming.filter(m=>m.kind==='intercompany_withdrawal'&&m.fromWorkbookId===withdrawal.fromWorkbookId);
 const visited=new Set<string>();
 let predecessor:V|undefined=withdrawal;
 while(predecessor&&!visited.has(predecessor.sourceEvent.sha256)){
   const previous:string=predecessor.sourceEvent.sha256;visited.add(previous);
   const successors:V[]=claims.filter(m=>m.payload.replacesWithdrawal?.sha256===previous);
   const verified=successors.findLast(m=>matches.some(e=>[e.data.seller.sha256,e.data.buyer.sha256].includes(m.sha256)&&fullyEliminated(env,e)));
   if(verified)return verified;
   predecessor=withdrawals.findLast(w=>successors.some(m=>m.sourceEvent.sha256===w.payload.declaration.sha256));
 }
 return null;
}
export function withdrawnExposures(env:Env,packages:V[]):V[]{
 const matches=env.history.filter(e=>e.action==='match_reciprocal');
 const latestMatches=activeBy(matches,e=>JSON.stringify([e.result.sellerEntityId,e.result.buyerEntityId,e.result.reference]));
 const withdrawals=env.incoming.filter(m=>m.kind==='intercompany_withdrawal');
 const impacts:V[]=[];
 for(const match of latestMatches){
   const parties=resolvePair(env,match);
   for(const original of [parties.seller,parties.buyer]){
     const removed=withdrawals.filter(w=>w.fromWorkbookId===original.fromWorkbookId&&w.payload.reference===original.payload.reference&&w.payload.declaration.revision>=original.sourceEvent.revision&&env.incoming.some(a=>a.sourceEvent.sha256===w.payload.declaration.sha256&&a.payload.peerEntityId===original.payload.peerEntityId&&a.payload.side===original.payload.side)).at(-1);
     if(!removed)continue;
     // A replacement that never reached both eliminations still belongs to its predecessor's reconciliation.
     if(original.payload.replacesWithdrawal&&!fullyEliminated(env,match))continue;
     const replacement=verifiedReplacement(env,removed,matches);
     for(const field of ['positionCode','activityCode']){
       const localCode=original.payload[field],side=original.payload.side;
       const retainedAmount=replacement&&replacement.payload[field]===localCode&&replacement.payload.side===side?BigInt(replacement.payload.amountCents):0n;
       impacts.push({original,removed,localCode,side,field,delta:BigInt(original.payload.amountCents)-retainedAmount,
          normal:field==='positionCode'?localSide(side).position:localSide(side).activity});}
   }
 }
 const issues:V[]=[];
 for(const impact of impacts){
   const {original,removed,localCode,field,normal}=impact,opposite=normal==='debitCents'?'creditCents':'debitCents';
   const source=env.incoming.find(m=>m.kind==='balance_package'&&m.fromWorkbookId===original.fromWorkbookId&&m.sourceEvent.sha256===original.payload.share.sha256);
   const opening=source?.payload.rows.find((r:V)=>r.code===localCode);
   const newest=packages.find(p=>p.fromWorkbookId===original.fromWorkbookId);
   const closing=newest?.rows.find((r:V)=>r.code===localCode);
   const removedInAccount=impacts.filter(r=>r.original.fromWorkbookId===original.fromWorkbookId&&r.localCode===localCode&&r.normal===normal&&r.removed.sourceEvent.revision>original.payload.share.revision).reduce((n,r)=>n+BigInt(r.delta),0n);
   const payments=field==='positionCode'?paidSince(env,original,localCode):0n;
   const expected=BigInt(opening?.[normal]??0)-BigInt(opening?.[opposite]??0)-removedInAccount-payments;
   const actual=BigInt(closing?.[normal]??0)-BigInt(closing?.[opposite]??0);
   if(!opening||!newest||actual!==expected||impact.delta!==0n&&newest.balance.revision<=removed.sourceEvent.revision){
     issues.push({code:'withdrawn_service_balances',reference:original.payload.reference,entityId:original.fromEntityId,localCode,expectedNetCents:String(expected),observedNetCents:String(actual),detail:'Support withdrawal of '+original.payload.reference+' in '+localCode+' with revised source balances or a matched, eliminated replacement.'});}
 }
 return issues;
}
