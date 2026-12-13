import {code} from './accounts.js';
import {roster} from './roster.js';
import {activePackage,declarationKey,localAssertions,localPayments,localSide,refCode} from './intercompany.js';
import {bad,cents,conflict,date,edition,eventField,field,historical,id,note,noteField,uuidField,wording,type Rule,type V} from './model.js';
export const actions:Rule[]=[{phase:'P9AL',action:'declare_intercompany',title:'Declare a reciprocal service from entity books',scope:'either',grant:'finance:export',
 fields:[uuidField('peerEntityId','Counterparty entity ID'),field('reference','Intercompany reference','text'),field('side','Entity role','select',['seller','buyer']),field('amountCents','Service amount','cents'),
 field('positionCode','Local due-to or due-from account','text'),field('activityCode','Local service income or expense account','text'),field('date','Service date','date'),{...eventField('supersedes','Prior assertion to correct','declare_intercompany'),optional:true},{...eventField('replacesWithdrawal','Withdrawn declaration this replaces','withdraw_intercompany'),optional:true},noteField],
 async execute(env,d){const peerEntityId=id(d.peerEntityId),reference=refCode(wording(d.reference,120,'the reciprocal reference')),side=d.side,amountCents=cents(d.amountCents),day=date(d.date),positionCode=code(d.positionCode),activityCode=code(d.activityCode);
 if(peerEntityId===env.ctx.entityId||!['seller','buyer'].includes(side)||amountCents==='0'||positionCode===activityCode||day<env.book.periodStart||day>env.book.periodEnd)return bad('Declare a distinct counterparty, a positive service amount and a date in this period.');
 if(env.book.kind==='group'&&!roster(env).some(r=>r.entityId===peerEntityId&&r.status==='accepted'))return conflict('The counterparty must have accepted this reporting period.');
 const {share,b}=activePackage(env),sides=localSide(side),now={peerEntityId,reference,side,amountCents,positionCode,activityCode,date:day};
 const assertions=localAssertions(env);
 const old=assertions.find(e=>declarationKey(e.data)===declarationKey(now));
 if(old?(!d.supersedes||historical(env,d.supersedes,'declare_intercompany').sha256!==old.sha256):!!d.supersedes)return conflict('Correct the exact prior assertion for this reference.');
 let replacement=old?.data.replacesWithdrawal??null;
 if(d.replacesWithdrawal){const withdrawal=historical(env,d.replacesWithdrawal,'withdraw_intercompany'),original=historical(env,withdrawal.data.declaration,'declare_intercompany');
 const used=env.history.some(e=>e.action==='declare_intercompany'&&e.data.replacesWithdrawal?.sha256===withdrawal.sha256);
 if(original.data.side!==side||used&&old?.data.replacesWithdrawal?.sha256!==withdrawal.sha256)return conflict('Use the most recent withdrawal in this correction. A withdrawn declaration can support one replacement on the same side.');
 if(replacement&&replacement.sha256!==withdrawal.sha256)return conflict('Retain the original replacement reference when correcting this declaration.');
 replacement=edition(withdrawal);}
 for(const [key,normal] of [['positionCode',sides.position],['activityCode',sides.activity]] as const){
 const local=b.data.rows.find((r:V)=>r.code===now[key]),used=assertions.filter(e=>e!==old&&e.data.side===side&&e.data[key]===now[key]).reduce((n,e)=>n+BigInt(e.data.amountCents),0n);
 if(!local||used+BigInt(amountCents)>BigInt(local[normal]))return conflict('The attributed amount exceeds the matching source account balance.');}
 const payload={...now,share:edition(share),balance:edition(b),sourceReference:b.data.sourceReference,replacesWithdrawal:replacement};
 return {data:{...now,supersedes:old?edition(old):null,replacesWithdrawal:replacement,reason:note(d.reason)},result:payload,messages:[{toEntityId:env.book.parentEntityId,toWorkbookId:env.book.groupId,kind:'intercompany_assertion',label:reference+' · '+side,payload}]};}},{
 phase:'P9AL',action:'withdraw_intercompany',title:'Withdraw an incorrect reciprocal declaration',scope:'either',grant:'finance:export',
 fields:[eventField('declaration','Source declaration to withdraw','declare_intercompany'),noteField],
 async execute(env,d){const e=historical(env,d.declaration,'declare_intercompany');
 if(!localAssertions(env).some(x=>x.sha256===e.sha256))return conflict('Only the current declaration can be withdrawn.');
 if(localPayments(env,declarationKey(e.data)).length)return conflict('Resolve the supporting settlements before withdrawing the service.');
 const matched=env.incoming.some(x=>x.kind==='match_notice'&&x.payload.declaration.sha256===e.sha256);
 if(matched&&activePackage(env).share.revision<=e.result.share.revision)return conflict('Release a freshly certified source trial balance before withdrawing a confirmed service.');
 const declaration=edition(e),reason=note(d.reason);
 return {data:{declaration,reason},result:{reference:e.data.reference,state:'withdrawn'},messages:[{toEntityId:env.book.parentEntityId,toWorkbookId:env.book.groupId,kind:'intercompany_withdrawal',label:e.data.reference,payload:{declaration,reference:e.data.reference}}]};}
}];
