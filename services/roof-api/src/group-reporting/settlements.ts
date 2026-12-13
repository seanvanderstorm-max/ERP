import {activeBy} from './intercompany.js';
import {type Env,type V} from './model.js';

function settlementPairs(env:Env){
 const withdrawn=new Set(env.incoming.filter(m=>m.kind==='settlement_withdrawal').map(m=>m.payload.settlement.sha256));
 const current=activeBy(env.incoming.filter(m=>m.kind==='settlement_assertion'&&m.toWorkbookId===env.workbookId),
   m=>[m.fromWorkbookId,m.payload.peerEntityId,m.payload.reference,m.payload.side,m.payload.sourceReference].join('|')).filter(m=>!withdrawn.has(m.sourceEvent.sha256));
 const groups=new Map<string,V[]>();
 for(const m of current){const a=m.payload,parties=a.side==='seller'?[m.fromEntityId,a.peerEntityId]:[a.peerEntityId,m.fromEntityId];
 const key=JSON.stringify([...parties,a.reference,a.sourceReference]);
 let rows=groups.get(key);if(!rows)groups.set(key,rows=[]);rows.push(m);}
 return [...groups.values()].map(rows=>{const s=rows.find(r=>r.payload.side==='seller'),b=rows.find(r=>r.payload.side==='buyer');
 return {seller:s,buyer:b,rows,agreed:!!s&&!!b&&rows.length===2&&s.payload.amountCents===b.payload.amountCents&&s.payload.settledOn===b.payload.settledOn};});}
export function settlementState(env:Env,seller:V,buyer:V,packages:V[]){
 const pairs=settlementPairs(env),issues:V[]=[],matched:V[]=[];let paid=0n;
 const belongs=(r:V)=>r.payload.reference===seller.payload.reference&&((r.payload.side==='seller'&&r.fromWorkbookId===seller.fromWorkbookId&&r.payload.peerEntityId===buyer.fromEntityId)||(r.payload.side==='buyer'&&r.fromWorkbookId===buyer.fromWorkbookId&&r.payload.peerEntityId===seller.fromEntityId));
 for(const pair of pairs){if(!pair.rows.some(belongs))continue;const s=pair.seller,b=pair.buyer;
 if(!pair.agreed||!pair.rows.every(belongs)){issues.push({code:'settlement_counterparty',reference:pair.rows[0]!.payload.sourceReference,detail:'Settlement declarations differ or a counterparty is missing.'});continue;}
 paid+=BigInt(s!.payload.amountCents);matched.push({reference:s!.payload.sourceReference,amountCents:s!.payload.amountCents,settledOn:s!.payload.settledOn,seller:{id:s!.id,sha256:s!.sha256},buyer:{id:b!.id,sha256:b!.sha256}});}
 const gross=BigInt(seller.payload.amountCents);if(paid>gross)issues.push({code:'settlement_exceeds_exposure',detail:'Settlements exceed confirmed gross service.'});
 const originalReceipts=env.incoming.filter(m=>m.kind==='settlement_assertion'&&belongs(m));
 const withdrawals=env.incoming.filter(m=>m.kind==='settlement_withdrawal'&&originalReceipts.some(r=>r.fromWorkbookId===m.fromWorkbookId&&r.sourceEvent.sha256===m.payload.settlement.sha256));
 if(paid||withdrawals.length){for(const m of [seller,buyer]){const normal=m.payload.side==='seller'?'debitCents':'creditCents',opposite=normal==='debitCents'?'creditCents':'debitCents';
 const latest=packages.find(p=>p.fromEntityId===m.fromEntityId&&p.fromWorkbookId===m.fromWorkbookId);
 const original=env.incoming.find(p=>p.kind==='balance_package'&&p.fromWorkbookId===m.fromWorkbookId&&p.sourceEvent.sha256===m.payload.share.sha256);
 const starting=original?.payload.rows.find((r:V)=>r.code===m.payload.positionCode),current=latest?.rows.find((r:V)=>r.code===m.payload.positionCode);
 // The source trial balance reports the whole account, including payments on other services.
 const settledOnAccount=paidSince(env,m,m.payload.positionCode,pairs);
 const currentNet=BigInt(current?.[normal]??0)-BigInt(current?.[opposite]??0);
 const correction=withdrawals.filter(x=>x.fromWorkbookId===m.fromWorkbookId).at(-1);
 if(!latest||!starting||latest.sourceEvent.sha256===m.payload.share.sha256||correction&&latest.balance.revision<=correction.sourceEvent.revision||currentNet!==BigInt(starting[normal])-BigInt(starting[opposite])-settledOnAccount)
 issues.push({code:'settlement_source_balances',entityId:m.fromEntityId,detail:'Release the source balance reflecting the corroborated settlements on this account.'});}}
 return {grossCents:String(gross),settledCents:String(paid),remainingCents:String(paid<gross?gross-paid:0n),matched,issues};}
export function paidSince(env:Env,source:V,code:string,pairs=settlementPairs(env)){
 return pairs.filter(p=>p.agreed).flatMap(p=>p.rows)
 .filter(r=>r.fromWorkbookId===source.fromWorkbookId&&r.payload.side===source.payload.side&&r.payload.positionCode===code&&r.payload.firstRecordedRevision>source.payload.share.revision)
 .reduce((n,r)=>n+BigInt(r.payload.amountCents),0n);}
