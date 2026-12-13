import {inboxPin} from './service.js';import {pairIssues} from './matching.js';
import {conflict,field,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AM',action:'match_reciprocal',title:'Match two reciprocal service declarations',scope:'group',
 fields:[field('seller','Seller declaration','exchange',['intercompany_assertion']),field('buyer','Buyer declaration','exchange',['intercompany_assertion']),noteField],
 async execute(env,d){const seller=await inboxPin(env,d.seller,'intercompany_assertion'),buyer=await inboxPin(env,d.buyer,'intercompany_assertion'),issues=pairIssues(env,seller,buyer);
 if(issues.length)return conflict('Resolve the reciprocal exceptions first: '+issues.join(', ')+'.');
 if(env.history.some(e=>e.action==='match_reciprocal'&&e.data.seller.sha256===seller.sha256&&e.data.buyer.sha256===buyer.sha256))return conflict('This pair is already matched.');
 const result={seller:{id:seller.id,sha256:seller.sha256},buyer:{id:buyer.id,sha256:buyer.sha256},reference:seller.payload.reference,amountCents:seller.payload.amountCents,date:seller.payload.date,sellerEntityId:seller.fromEntityId,buyerEntityId:buyer.fromEntityId};
 return {data:{seller:result.seller,buyer:result.buyer,reason:note(d.reason)},result,messages:[seller,buyer].map(m=>({kind:'match_notice',toEntityId:m.fromEntityId,toWorkbookId:m.fromWorkbookId,label:result.reference,payload:{declaration:m.sourceEvent,reference:result.reference,amountCents:result.amountCents}}))};}}];
