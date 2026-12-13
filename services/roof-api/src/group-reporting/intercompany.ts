import {conflict,historical,type Env,type V} from './model.js';
export const refCode=(s:string)=>s.toUpperCase();
export function activePackage(env:Env){const share=env.history.findLast(e=>e.action==='share_entity_balance');if(!share)return conflict('Release this entity’s certified balance first.');
 const cert=historical(env,share.data.certification,'certify_entity_balance'),b=historical(env,cert.data.balance,'prepare_entity_balance');
 if(b.sha256!==env.history.findLast(e=>e.action==='prepare_entity_balance')?.sha256)return conflict('Refresh certification and sharing for this entity’s latest trial balance.');
 return {share,b};}
export function localSide(side:string){return side==='seller'?{position:'debitCents',activity:'creditCents'}:{position:'creditCents',activity:'debitCents'};}
export function activeBy(events:V[],key:(r:V)=>string){
 const selected=new Map<string,V>();for(const e of events)selected.set(key(e),e);return [...selected.values()];}
export const declarationKey=(x:V)=>[x.peerEntityId,x.side,x.reference].join('|');
export const matchingKey=(m:V)=>[m.fromEntityId,m.payload.peerEntityId,m.payload.side,m.payload.reference].join('|');
export function currentAssertions(env:Env){const withdrawn=new Set(env.incoming.filter(m=>m.kind==='intercompany_withdrawal').map(m=>m.payload.declaration.sha256));
 return activeBy(env.incoming.filter(m=>m.kind==='intercompany_assertion'),matchingKey).filter(m=>!withdrawn.has(m.sourceEvent.sha256));}
export function localAssertions(env:Env){const withdrawn=new Set(env.history.filter(e=>e.action==='withdraw_intercompany').map(e=>e.data.declaration.sha256));
 return activeBy(env.history.filter(e=>e.action==='declare_intercompany'),e=>declarationKey(e.data)).filter(e=>!withdrawn.has(e.sha256));}
export function localPayments(env:Env,trade:string){const withdrawn=new Set(env.history.filter(e=>e.action==='withdraw_settlement').map(e=>e.data.settlement.sha256));
 return activeBy(env.history.filter(e=>e.action==='record_settlement'&&declarationKey(e.data)===trade),e=>e.data.sourceReference).filter(e=>!withdrawn.has(e.sha256));}
