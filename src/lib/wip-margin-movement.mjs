import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,validPin} from './collection-applications.mjs';
import {forecastPath} from './wip-forecast.mjs';
import {bridgePath,signedCents} from './wip-price-bridge.mjs';
import {assignmentsPath} from './wip-policy-assignment.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const marginPath=job=>'/v1/jobs/'+job.id+'/wip-workpaper/margin-movement';
export function marginDates(from,to,today){
  if(!validDueDate(from)||!validDueDate(to)||from>to||to>today)throw Error('Choose cutoffs in date order through today.');
}
export function marginSelection(from,to,n,limits,today){
  marginDates(from,to,today);const args={fromCutoff:from,toCutoff:to};
  for(const k of ['fromPriceRevision','fromForecastRevision','toPriceRevision','toForecastRevision']){
    const v=Number(n[k]);if(!Number.isSafeInteger(v)||v<1||v>limits[k])throw Error('Choose a saved price and forecast edition at each cutoff.');args[k]=v;
  }
  if(from===to&&(args.fromPriceRevision>args.toPriceRevision||args.fromForecastRevision>args.toForecastRevision||
    args.fromPriceRevision===args.toPriceRevision&&args.fromForecastRevision===args.toForecastRevision))throw Error('At one cutoff, advance at least one edition and keep both in chronological order.');
  return args;
}
export function marginHead(r,j,day){
  return r?.jobId===j.id&&r.cutoff===day&&r.financialEffect==='none'&&Number.isSafeInteger(r.revision)&&r.revision>=0&&
    (r.revision?digest(r.sha256):r.sha256===null);
}
const exact=(p,n,path)=>validPin(p)&&p.revision===n&&p.apiPath===path+'/revisions/'+n;
export function marginPointValid(v,job,day,priceRev,forecastRev){
  return v?.cutoff===day&&exact(v.price,priceRev,bridgePath(job,day))&&exact(v.forecast,forecastRev,forecastPath(job,day))&&validPin(v.assignment)&&
    v.assignment.apiPath===assignmentsPath(job)+'/'+day+'/revisions/'+v.assignment.revision&&['job','claim','external'].every(k=>['available','restricted'].includes(v.scope?.[k]))&&
    [v.priceCents,v.forecastCents,v.marginCents].every(signedCents)&&BigInt(v.priceCents)-BigInt(v.forecastCents)===BigInt(v.marginCents);
}
export async function verifiedMarginMovement(r,job,q){
  if(r?.financialEffect!=='none')return false;if(r.restricted)return r.comparison===null;
  const c=r.comparison;if(!c||c.format!=='roofus-wip-margin-movement-v1'||c.jobId!==job.id||!marginPointValid(c.from,job,q.fromCutoff,q.fromPriceRevision,q.fromForecastRevision)||
    !marginPointValid(c.to,job,q.toCutoff,q.toPriceRevision,q.toForecastRevision)||!Array.isArray(c.effects)||c.effects.length!==2||!signedCents(c.marginChangeCents)||
    c.scopeChanged!==['job','claim','external'].some(k=>c.from.scope[k]!==c.to.scope[k]))return false;
  const price=BigInt(c.to.priceCents)-BigInt(c.from.priceCents),cost=BigInt(c.from.forecastCents)-BigInt(c.to.forecastCents);
  if(c.effects.find(e=>e.kind==='signed_price')?.amountCents!==String(price)||c.effects.find(e=>e.kind==='forecast_cost')?.amountCents!==String(cost)||
    String(price+cost)!==c.marginChangeCents||BigInt(c.to.marginCents)-BigInt(c.from.marginCents)!==price+cost)return false;
  const {sha256,...data}=c;return await handoffReportHash(data)===sha256;
}
