import {roster} from './roster.js';
import {currentAssertions} from './intercompany.js';
import {type Env,type V} from './model.js';
export function pairIssues(env:Env,s:V,b:V):string[]{const out:string[]=[],seller=s.payload,buyer=b.payload,known=roster(env).filter(m=>m.status==='accepted');
 if(![s,b].every(m=>m.toWorkbookId===env.workbookId&&known.some(r=>r.entityId===m.fromEntityId&&r.workbookId===m.fromWorkbookId)))out.push('outside_reporting_group');
 if(seller.side!=='seller'||buyer.side!=='buyer'||seller.peerEntityId!==b.fromEntityId||buyer.peerEntityId!==s.fromEntityId||s.fromEntityId===b.fromEntityId)out.push('counterparty_mismatch');
 if(seller.reference!==buyer.reference)out.push('reference_mismatch');if(seller.amountCents!==buyer.amountCents)out.push('amount_mismatch');if(seller.date!==buyer.date)out.push('service_date_mismatch');
 const currents=currentAssertions(env);if(![s,b].every(m=>currents.some(a=>a.sha256===m.sha256)))out.push('superseded_assertion');
 for(const [m,posTypes,activityTypes] of [[s,['asset'],['income']],[b,['liability'],['cost_of_sales','expense']]] as const){
 for(const [localCode,allowed] of [[m.payload.positionCode,posTypes],[m.payload.activityCode,activityTypes]] as const){
 const mapping=env.book.mappings?.find((x:V)=>x.entityId===m.fromEntityId&&x.localCode===localCode),a=env.book.accounts?.find((x:V)=>x.code===mapping?.groupCode);
 if(!a||!(allowed as readonly string[]).includes(a.classification))out.push('unmapped_or_incompatible_account');}}
 return [...new Set(out)];}
export const findMatchingPeer=(env:Env,m:V)=>currentAssertions(env).find(r=>r.fromEntityId===m.payload.peerEntityId&&r.payload.peerEntityId===m.fromEntityId&&r.payload.side!==m.payload.side&&r.payload.reference===m.payload.reference);
