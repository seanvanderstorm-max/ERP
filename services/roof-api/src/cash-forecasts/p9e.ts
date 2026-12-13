import {acceptedVersion} from '../cash/payer-split.js';
import {bad,conflict,date,field,type Rule} from './model.js';
import {amount,linePin,newLine,replaceLine,selectedLine,why} from './lines.js';
import {cashLine} from './sources.js';
export const actions:Rule[]=[{phase:'P9E',action:'split_invoice_payers',title:'Split carrier and homeowner receipt dates',
 fields:[cashLine('line','Unsplit invoice remainder',['invoice']),field('carrierCents','Carrier share','cents'),field('carrierDate','Carrier receipt date','date'),
 field('homeownerDate','Homeowner receipt date','date'),field('reason','Basis for the split','textarea')],async execute(env,d){
  const line=selectedLine(env.plan,d.line,l=>l.sourceKind==='invoice'&&!l.payer&&!l.promise);
  const carrier=BigInt(amount(d.carrierCents)),homeowner=BigInt(line.amountCents)-carrier,carrierDate=date(d.carrierDate),homeownerDate=date(d.homeownerDate);
  if(homeowner<=0n)return conflict('Leave a positive homeowner share after the carrier share.');
  const invoice=await acceptedVersion(env.c,env.ctx,'invoice',line.source);
  if(carrierDate<invoice.data.documentDate||homeownerDate<invoice.data.documentDate)return bad('Receipt dates must be on or after the invoice.');
  const changes=[['carrier',String(carrier),carrierDate],['homeowner',String(homeowner),homeownerDate]].map(([payer,amountCents,date])=>
    newLine(replaceLine(line,{payer,amountCents,date,parentLineId:line.id})));
  return {data:{line:linePin(line),carrierCents:String(carrier),carrierDate,homeownerDate,reason:why(d.reason)},result:{removeIds:[line.id],changes,carrierCents:String(carrier),homeownerCents:String(homeowner)}};}}];
