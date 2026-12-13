import {support} from './support.js';import {declarationKey,localAssertions,localPayments,refCode} from './intercompany.js';
import {resolvePair} from './elimination.js';import {pairIssues} from './matching.js';
import {contributions} from './contributions.js';import {settlementState} from './settlements.js';
import {bad,cents,conflict,date,edition,eventField,field,historical,id,note,noteField,uuidField,wording,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AQ',action:'record_settlement',title:'Document an intercompany settlement',scope:'either',grant:'finance:export',
 fields:[field('reference','Intercompany reference','text'),uuidField('peerEntityId','Counterparty entity ID'),field('side','Entity role','select',['seller','buyer']),
 field('settledOn','Settlement date','date'),field('amountCents','Amount settled','cents'),field('sourceReference','Common settlement reference','text'),field('evidence','Settlement document','document'),{...eventField('supersedes','Prior settlement to correct','record_settlement'),optional:true},noteField],
 async retained(env,e){await support(env,e.data.evidence,false);},
 async execute(env,d){const reference=refCode(wording(d.reference,120,'the service reference')),peerEntityId=id(d.peerEntityId),side=d.side,settledOn=date(d.settledOn),amountCents=cents(d.amountCents),sourceReference=refCode(wording(d.sourceReference,120,'a common settlement reference'));
 if(!['seller','buyer'].includes(side)||amountCents==='0')return bad('Select the entity role and a positive settlement.');
 const key=declarationKey({reference,side,peerEntityId}),local=localAssertions(env).find(e=>declarationKey(e.data)===key);
 if(!local)return conflict('Declare the original service in this entity first.');
 if(settledOn<local.data.date||settledOn>env.book.periodEnd)return bad('The settlement must fall between the service date and period end.');
 const earlier=localPayments(env,key);
 if(localAssertions(env).some(e=>e.data.side===side&&e.data.peerEntityId===peerEntityId&&e.data.reference!==reference&&localPayments(env,declarationKey(e.data)).some(p=>p.data.sourceReference===sourceReference)))return conflict('This payment reference is already attributed to another service for that counterparty.');
 const prior=earlier.find(e=>e.data.sourceReference===sourceReference);
 if(prior?(!d.supersedes||historical(env,d.supersedes,'record_settlement').sha256!==prior.sha256):!!d.supersedes)return conflict('Choose the exact current settlement edition to correct.');
 const paid=earlier.filter(e=>e!==prior).reduce((n,e)=>n+BigInt(e.data.amountCents),BigInt(amountCents));if(paid>BigInt(local.data.amountCents))return conflict('The settlement exceeds residual intercompany exposure.');
 const evidence=await support(env,d.evidence,true),payload={reference,peerEntityId,side,settledOn,amountCents,sourceReference,evidenceSha256:evidence.sha256,positionCode:local.data.positionCode,exposureShare:local.result.share,firstRecordedRevision:prior?.result.firstRecordedRevision??env.history.length+1};
 return {data:{reference,peerEntityId,side,settledOn,amountCents,sourceReference,evidence,supersedes:prior?edition(prior):null,reason:note(d.reason)},result:{settledCents:String(paid),remainingCents:String(BigInt(local.data.amountCents)-paid),grossActivityCents:local.data.amountCents,firstRecordedRevision:payload.firstRecordedRevision},
 messages:[{toEntityId:env.book.parentEntityId,toWorkbookId:env.book.groupId,kind:'settlement_assertion',label:sourceReference+' · '+side,payload}]};}},{
 phase:'P9AQ',action:'withdraw_settlement',title:'Withdraw a mistaken settlement declaration',scope:'either',grant:'finance:export',
 fields:[eventField('settlement','Source settlement to withdraw','record_settlement'),field('evidence','Correcting settlement document','document'),noteField],
 async retained(env,e){await support(env,e.data.evidence,false);},
 async execute(env,d){const original=historical(env,d.settlement,'record_settlement');
 if(!localPayments(env,declarationKey(original.data)).some(e=>e.sha256===original.sha256))return conflict('Choose the current source settlement.');
 const evidence=await support(env,d.evidence,true),settlement=edition(original),payload={settlement,reference:original.data.reference,sourceReference:original.data.sourceReference,evidenceSha256:evidence.sha256};
 return {data:{settlement,evidence,reason:note(d.reason)},result:{state:'withdrawn',...payload},messages:[{toEntityId:env.book.parentEntityId,toWorkbookId:env.book.groupId,kind:'settlement_withdrawal',label:original.data.sourceReference,payload}]};}
},{phase:'P9AQ',action:'review_settlement_reconciliation',title:'Review confirmed payments and remaining exposure',scope:'group',grant:'finance:write',
 fields:[eventField('match','Matched service','match_reciprocal'),noteField],
 async execute(env,d){
 const match=historical(env,d.match,'match_reciprocal'),{seller,buyer}=resolvePair(env,match);
 if(pairIssues(env,seller,buyer).length)return conflict('Review the current matched service editions before reconciling settlements.');
 const {sourceEditions}=contributions(env),state=settlementState(env,seller,buyer,sourceEditions);
 const currentSources=sourceEditions.filter(s=>s.fromWorkbookId===seller.fromWorkbookId||s.fromWorkbookId===buyer.fromWorkbookId).map(s=>({entityId:s.fromEntityId,balance:s.balance,share:s.sourceEvent}));
 return {data:{match:edition(match),reason:note(d.reason)},result:{...state,ready:!state.issues.length,reference:match.result.reference,match:edition(match),sourceEditions:currentSources}};}}];
