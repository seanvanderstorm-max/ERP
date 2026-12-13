import {bad,conflict,field,plus,type Rule} from './model.js';
import {linePin,replaceLine,selectedLine,why} from './lines.js';
import {cashLine} from './sources.js';
import {smallInteger} from './p9p.js';
const supplierKinds=['bill','purchase','capital','manual'];
export const actions:Rule[]=[{phase:'P9Q',action:'stress_supplier_cash',title:'Model supplier pricing and payment terms',
 fields:[{...cashLine('line','Supplier outflow',supplierKinds),directions:['outflow']},field('priceBps','Price change in basis points','integer'),field('termDays','Change in payment days','integer'),field('reason','Supplier assumption','textarea')],
 async execute(env,d){if(!env.plan!.scenario)return conflict('Open an independent scenario for supplier sensitivity.');
 const l=selectedLine(env.plan,d.line,l=>l.direction==='outflow'&&supplierKinds.includes(l.sourceKind)),priceBps=smallInteger(d.priceBps,-9999,100000),termDays=smallInteger(d.termDays,-365,365);
 if(priceBps===0&&termDays===0)return bad('Change the price or payment terms.');const original=BigInt(l.amountCents),price=(original*(10000n+BigInt(priceBps))+5000n)/10000n;
 if(price<=0n)return bad('The adjusted supplier payment must remain at least one cent.');
 const day=plus(l.date,termDays);return {data:{line:linePin(l),priceBps,termDays,reason:why(d.reason)},result:{changes:[replaceLine(l,{date:day,amountCents:String(price)})],
 originalCents:String(original),revisedCents:String(price),differenceCents:String(price-original),priorDate:l.date,revisedDate:day}};}}];
