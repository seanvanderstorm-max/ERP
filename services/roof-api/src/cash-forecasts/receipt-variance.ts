import type {V} from './model.js';
export function receiptVariance(week:V,horizonStart:string,planned:V[],receipts:V[]){
 const within=(date:string)=>date>=week.startOn&&date<=week.endOn;
 const expectedIn=(date:string)=>within(date)||(week.week===1&&date<horizonStart);
 const pool=planned.map(r=>({...r,left:BigInt(r.amountCents)})).sort((a,b)=>String((a as V).date).localeCompare((b as V).date)||String((a as V).id).localeCompare((b as V).id)) as V[];
 let timing=0n,amount=0n;const reasons:V[]=[];
 for(const a of [...receipts].sort((a,b)=>a.date.localeCompare(b.date)||a.applicationId.localeCompare(b.applicationId))){
   let left=BigInt(a.amountCents);const eligible=pool.filter(l=>l.invoiceId===a.invoiceId&&l.invoiceVersionId===a.invoiceVersionId);
   for(const line of [...eligible.filter(l=>l.payer&&l.payer===a.payer),...eligible.filter(l=>!l.payer)]){
     const used=line.left<left?line.left:left;if(!used)continue;left-=used;line.left-=used;
     const shift=BigInt(Number(within(a.date))-Number(expectedIn(line.date)))*used;timing+=shift;
     if(shift)reasons.push({kind:'timing',forecastDate:line.date,actualDate:a.date,applicationId:a.applicationId,lineId:line.id,amountCents:String(shift)});
   }
   if(left&&within(a.date)){amount+=left;reasons.push({kind:'unplanned_receipt',actualDate:a.date,applicationId:a.applicationId,amountCents:String(left)});}
 }
 for(const line of pool)if(line.left&&expectedIn(line.date)){amount-=line.left;reasons.push({kind:'unmatched_forecast',forecastDate:line.date,lineId:line.id,amountCents:String(-line.left)});}
 return {timingCents:String(timing),amountCents:String(amount),reasons};
}