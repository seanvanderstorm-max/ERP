import {verifyOpeningDeclaration} from './opening-evidence.js';
import {proposalHash} from '../proposals/presentation.js';
import {support} from './support.js';
import {conflict,edition,eventField,historical,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AI',action:'share_entity_balance',title:'Release a certified balance to the group',scope:'either',grant:'finance:export',
 fields:[eventField('certification','Certified balance edition','certify_entity_balance'),noteField],
 async execute(env,d){const cert=historical(env,d.certification,'certify_entity_balance'),b=historical(env,cert.data.balance,'prepare_entity_balance');
 if(b.sha256!==env.history.findLast(e=>e.action==='prepare_entity_balance')?.sha256||cert.actor===b.actor||proposalHash(b.data.rows)!==cert.result.balanceSha256)return conflict('Release the latest independently certified source balance.');
 if(env.history.some(e=>e.action==='share_entity_balance'&&e.data.certification.sha256===cert.sha256))return conflict('This certified balance has already been released.');
 verifyOpeningDeclaration(env,b.data.evidenceKind);
 if(b.data.evidence)await support(env,b.data.evidence,true);
 const payload={balance:edition(b),certification:edition(cert),sourceReference:b.data.sourceReference,legalName:b.data.legalName,sourcePeriodStart:b.data.sourcePeriodStart,asOfOn:b.data.asOfOn,basis:b.data.basis,currency:'USD',rows:b.data.rows,totalDebitCents:b.result.totalDebitCents,totalCreditCents:b.result.totalCreditCents,evidenceKind:b.data.evidenceKind,evidenceSha256:b.data.evidence?.sha256??null};
 return {data:{certification:edition(cert),reason:note(d.reason)},result:{releaseSha256:proposalHash(payload),toEntityId:env.book.parentEntityId},
 messages:[{toEntityId:env.book.parentEntityId,toWorkbookId:env.book.groupId,kind:'balance_package',label:b.data.legalName+' · '+b.data.asOfOn,payload}]};}}];
