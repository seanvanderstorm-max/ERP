import assert from 'node:assert/strict';
import {groupSeed,exchangeRef,type GroupFixture} from './fixture-group-reporting.js';
import {groupDocument} from './fixture-group-doc.js';
import {groupPin,groupPath} from './group-reporting-fixture.js';
import {withScope} from '../../src/db/scope.js';
import {loadGroup} from '../../src/group-reporting/service.js';
import {reportBasis} from '../../src/group-reporting/report-basis.js';
import type {V} from '../../src/group-reporting/model.js';
export async function verifyWithdrawnServices(f:GroupFixture){
 const v=await groupSeed(f,'P'),save=async(side:'group'|'source',action:string,d:V,user=side==='group'?'admin':'source')=>v[side]=await f.saveGroup(action,d,v[side],user);
 const read=()=>withScope(f.pool,f.admin,async c=>reportBasis(await loadGroup(c,f.admin,v.group.workbookId)),true);
 const rebuild=async()=>{await save('group','check_completeness',{reason:'Review refreshed disclosures.'});await save('group','aggregate_balances',{reason:'Rebuild source totals.'});return read();};
 async function refresh(side:'group'|'source',mode:'gross'|'reversed'){
   const parent=side==='group',key=parent?'parent':'source',data=v[key+'Balance'].data;
   const rows=data.rows.map((r:V)=>mode==='reversed'&&['P-SVC','P-AR','S-AP','S-SVC'].includes(r.code)?{...r,debitCents:'0',creditCents:'0'}:r);
   const evidence=await groupDocument(f.db.pool,parent?f.admin:f.source,key+'-'+mode,JSON.stringify(rows));
   const balance=await save(side,'prepare_entity_balance',{...data,rows,evidence,sourceReference:key+'-'+mode});
   const cert=await save(side,'certify_entity_balance',{balance:groupPin(balance),reason:'Certified corresponding source balances.'},parent?'reviewer':'sourceReviewer');
   await save(side,'share_entity_balance',{certification:groupPin(cert),reason:'Release updated evidence.'});}
 for(const side of ['group','source'] as const){await refresh(side,'gross');const p=side==='group';v[p?'sellerWithdrawal':'buyerWithdrawal']=await save(side,'withdraw_intercompany',{declaration:groupPin(p?v.seller:v.buyer),reason:'Disputed work order reference.'});}
 let basis=await rebuild();assert.equal(basis.ready,false);assert.equal(basis.issues.filter((r:V)=>r.code==='withdrawn_service_balances').length,4);
 await refresh('group','reversed');basis=await rebuild();assert.equal(basis.ready,false);assert.ok(basis.issues.some((r:V)=>r.entityId===f.source.entityId&&r.code==='withdrawn_service_balances'));
 await refresh('source','reversed');basis=await rebuild();assert.equal(basis.ready,true,JSON.stringify(basis.issues));
 const first={group:v.sellerWithdrawal,source:v.buyerWithdrawal};
 const last={...first};
 for(const reference of ['MARCH-CORRECTED','MARCH-CORRECTED-TWICE']){
   for(const side of ['group','source'] as const){
     await refresh(side,'gross');const parent=side==='group',e=parent?v.seller:v.buyer;
     const data={...e.data,reference,replacesWithdrawal:groupPin(last[side]),reason:'Same service under its corrected reference.'};
     if(last[side].sha256!==first[side].sha256)assert.equal((await f.post('declare_intercompany',{...data,replacesWithdrawal:groupPin(first[side])},v[side],parent?'admin':'source')).statusCode,409);
     v[parent?'correctedSeller':'correctedBuyer']=await save(side,'declare_intercompany',data);}
   const msgs=(await f.get(groupPath+'/inbox?limit=100')).json().items.filter((m:V)=>m.toWorkbookId===v.group.workbookId&&m.kind==='intercompany_assertion'&&m.payload.reference===reference);
   await rebuild();
   const match=await save('group','match_reciprocal',{seller:exchangeRef(msgs.find((m:V)=>m.payload.side==='seller')),buyer:exchangeRef(msgs.find((m:V)=>m.payload.side==='buyer')),reason:'Matched corrected declarations.'});
   await save('group','eliminate_reciprocal',{match:groupPin(match),reason:'Eliminate corrected open position.'});
   assert.equal((await read()).ready,false);
   await save('group','eliminate_service',{match:groupPin(match),reason:'Eliminate corrected service income and cost.'});
   basis=await read();assert.equal(basis.ready,true,JSON.stringify(basis.issues));assert.equal(basis.eliminations.length,2);assert.equal(basis.accounts.find((r:V)=>r.code==='G-AR').balanceDebitCents,'0');
   for(const side of ['group','source'] as const){await refresh(side,'gross');last[side]=await save(side,'withdraw_intercompany',{
     declaration:groupPin(side==='group'?v.correctedSeller:v.correctedBuyer),reason:'Withdraw the latest confirmed reference.'});}
 }
 basis=await rebuild();assert.equal(basis.ready,false);
 for(const side of ['group','source'] as const)await refresh(side,'reversed');
 basis=await rebuild();assert.equal(basis.ready,true,JSON.stringify(basis.issues));assert.equal(basis.eliminations.length,0);
 assert.equal(basis.accounts.find((r:V)=>r.code==='CASH').balanceDebitCents,'430000');
}
