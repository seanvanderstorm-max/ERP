import {proposalHash} from '../proposals/presentation.js';
import {contributions} from './contributions.js';
import {type Env,type V} from './model.js';
export function grossBasis(env:Env){
 const captured=contributions(env),accounts:V[]=(env.book.accounts??[]).map((a:V)=>({...a,sourceDebitCents:'0',sourceCreditCents:'0',eliminationDebitCents:'0',eliminationCreditCents:'0',adjustmentDebitCents:'0',adjustmentCreditCents:'0',entries:[]}));
 for(const p of captured.sourceEditions)for(const row of p.rows){
   const mapping=env.book.mappings?.find((m:V)=>m.entityId===p.fromEntityId&&m.localCode===row.code),a=accounts.find(a=>a.code===mapping?.groupCode);if(!a)continue;
   addReportEntry(a,{layer:'source',sourceEntityId:p.fromEntityId,localCode:row.code,sourceEvent:p.sourceEvent,exchange:{id:p.id,sha256:p.sha256},sourceReference:p.sourceReference,debitCents:row.debitCents,creditCents:row.creditCents});}
 return {...captured,accounts};}
export function addReportEntry(account:V,entry:V){
 account.entries.push(entry);for(const side of ['Debit','Credit']){const key=entry.layer+side+'Cents';account[key]=String(BigInt(account[key])+BigInt(entry[side.toLowerCase()+'Cents']));}}
export function finalizeBasis(snapshot:V){
 for(const a of snapshot.accounts){a.totalDebitCents=String(BigInt(a.sourceDebitCents)+BigInt(a.eliminationDebitCents)+BigInt(a.adjustmentDebitCents));a.totalCreditCents=String(BigInt(a.sourceCreditCents)+BigInt(a.eliminationCreditCents)+BigInt(a.adjustmentCreditCents));
 const net=BigInt(a.totalDebitCents)-BigInt(a.totalCreditCents);a.balanceDebitCents=String(net>0n?net:0n);a.balanceCreditCents=String(net<0n?-net:0n);}
 const sum=(key:string)=>String(snapshot.accounts.reduce((n:bigint,a:V)=>n+BigInt(a[key]),0n));
 const totals={debitCents:sum('totalDebitCents'),creditCents:sum('totalCreditCents'),balanceDebitCents:sum('balanceDebitCents'),balanceCreditCents:sum('balanceCreditCents')};
 const report={...snapshot,ready:snapshot.issues.length===0,totals};
 return {...report,basisSha256:proposalHash(report)} as V;}
