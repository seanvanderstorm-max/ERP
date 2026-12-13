import {contributions} from './contributions.js';
import {pairIssues} from './matching.js';
import {conflict,edition,historical,type Env,type V} from './model.js';
export function resolvePair(env:Env,event:V){const seller=env.incoming.find(m=>m.id===event.data.seller.id&&m.sha256===event.data.seller.sha256);
 const buyer=env.incoming.find(m=>m.id===event.data.buyer.id&&m.sha256===event.data.buyer.sha256);
 if(!seller||!buyer)return conflict('The two addressed declarations are unavailable.');return {seller,buyer};}
export function groupLeg(env:Env,m:V,localCode:string,side:'debit'|'credit',amountCents:string){
 const mapping=env.book.mappings?.find((x:V)=>x.entityId===m.fromEntityId&&x.localCode===localCode);
 if(!mapping)return conflict('Restore the group account mapping before eliminating.');
 return {groupCode:mapping.groupCode,localCode,sourceEntityId:m.fromEntityId,declaration:{id:m.id,sha256:m.sha256},debitCents:side==='debit'?amountCents:'0',creditCents:side==='credit'?amountCents:'0'};}
export function layer(env:Env,p:V,kind:'balance'|'activity'){
 const m=historical(env,p,'match_reciprocal'),{seller,buyer}=resolvePair(env,m);
 const basis=contributions(env);if(!basis.ready||env.book.grossTrialBalance?.coverageSha256!==basis.coverageSha256)return conflict('Recheck current coverage and aggregate the source balances before eliminating.');
 if(pairIssues(env,seller,buyer).length)return conflict('Review current declarations and match their exact editions before eliminating.');
 if(env.history.some(e=>e.result.elimination?.kind===kind&&e.data.match?.sha256===m.sha256))return conflict('This source pair already has this elimination.');
 const amount=m.result.amountCents;
 const legs=kind==='balance'?[groupLeg(env,buyer,buyer.payload.positionCode,'debit',amount),groupLeg(env,seller,seller.payload.positionCode,'credit',amount)]:
 [groupLeg(env,seller,seller.payload.activityCode,'debit',amount),groupLeg(env,buyer,buyer.payload.activityCode,'credit',amount)];
 return {kind,match:edition(m),reference:m.result.reference,amountCents:amount,legs};}
