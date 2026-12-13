import {relievePurchase} from './commitments.js';
import {bad,date,field,type Rule} from './model.js';
import {bands,choice,newLine,primary} from './lines.js';
import {sourceField,chooseSource,retainSource} from './sources.js';
import {billGrants,bills} from './bills.js';
export const actions:Rule[]=[{phase:'P9G',action:'plan_vendor_payment',title:'Plan an outstanding supplier bill',sources:bills,readGrants:billGrants,retained:retainSource('bill'),
 fields:[sourceField('bill','Outstanding supplier bill','bill'),field('date','Expected payment date','date'),field('confidence','Confidence','select',bands)],async execute(env,d){
  const bill=await chooseSource(env,bills,d.bill);primary(env.plan!,'bill',bill.id);const data={bill:bill.pin,date:date(d.date),confidence:choice(d.confidence,bands)};
  if(data.date<bill.documentDate)return bad('Choose a payment date on or after the bill.');
  const relief=await relievePurchase(env,bill);
  return {data,result:{...relief,changes:[...relief.changes,newLine({category:'payable',direction:'outflow',label:bill.label,date:data.date,amountCents:bill.amountCents,confidence:data.confidence,sourceKind:'bill',source:{...bill.pin,issueId:bill.issueId}})],sourceEvidence:bill}};}}];
