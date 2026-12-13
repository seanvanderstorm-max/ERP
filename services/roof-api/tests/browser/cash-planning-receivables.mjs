import {forecastPromise} from '../../dist/tests/helpers/fixture-cash-promise.js';
import {base} from './cash-planning-driver.mjs';

export async function plannedPromise(f,opening){
  const native=await forecastPromise(f,'2026-01-07');
  const list=async kind=>(await f.get(base+'/sources?kind='+kind+'&jobId='+native.jobId)).json().items;
  const invoice=(await list('invoice')).find(row=>row.id===native.invoice.id);
  const promise=(await list('promise')).find(row=>row.id===native.promise.id);
  const head=await f.saveCash('plan_invoice_receipt',{invoice:invoice.pin,date:native.day,confidence:'expected'},opening);
  const line=(await f.get(base+'/'+head.planId)).json().plan.lines[0];
  return {native,invoice,promise,head,line};
}
