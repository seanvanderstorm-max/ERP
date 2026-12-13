import {bad,cents,exact,wording,type V} from './model.js';
export const classes=['asset','liability','equity','income','cost_of_sales','expense'];
export function code(v:unknown){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(v))return bad('Enter a stable account code of 1–64 letters, digits or separators.');return v.toUpperCase();}
export function normalizedRows(raw:unknown){if(!Array.isArray(raw))return bad('Enter the account rows for the source report.');
 const used=new Set<string>();let debit=0n,credit=0n;
 const rows=raw.map((r:V)=>{exact(r,['code','label','debitCents','creditCents']);const key=code(r.code);
   if(used.has(key))return bad('Enter each source account once.');used.add(key);
   const dr=cents(r.debitCents),cr=cents(r.creditCents);if(dr!=='0'&&cr!=='0')return bad('An ending account balance has one debit or credit side.');
   debit+=BigInt(dr);credit+=BigInt(cr);return {code:key,label:wording(r.label,160,'the account label'),debitCents:dr,creditCents:cr};});
 if(debit!==credit)return bad('Debits and credits must balance to the cent.');
 return {rows:rows.sort((a,b)=>a.code.localeCompare(b.code)),totalDebitCents:String(debit),totalCreditCents:String(credit)};}
