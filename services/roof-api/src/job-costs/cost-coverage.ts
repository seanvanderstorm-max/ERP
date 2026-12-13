import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {datedAdjustments} from '../wip/cost-adjustments.js';
import {inventoryCandidates} from '../wip/cost-inventory.js';
import {forecastAccess,forecastPin,type ForecastReceipt} from '../wip/forecast-basis.js';

/** A forecast preserves its selected cost evidence. The dashboard also needs to
 * know whether it still covers the available workpaper population at cutoff. */
export async function documentedJobActual(c:PoolClient,now:RequestContext,job:V,cutoff:string,receipt?:ForecastReceipt){
  const unknown=(actualStatus:string)=>({actualStatus,actualSource:null,actualCents:null});
  if(!receipt)return unknown('missing');
  if(!forecastAccess(now,receipt).visible)return unknown('restricted');
  const dated=await datedAdjustments(c,job,cutoff);
  const classification=dated.classes.at(-1)?.event,inventory=dated.inventories.at(-1)?.event,assignment=dated.assignments.at(-1)?.event;
  const adjustments=dated.history.records.filter(x=>x.event.classification.sha256===classification?.sha256);
  if(inventory?.sha256!==receipt.cl.inventory.event.sha256||assignment?.sha256!==inventory?.assignment.sha256||
    classification?.sha256!==receipt.cl.event.sha256||(adjustments.at(-1)?.event.sha256??null)!==(receipt.event.adjustment?.sha256??null))
    return unknown('needs_refresh');
  const {items,scope}=await inventoryCandidates(c,now,job,cutoff);
  if(scope.native!=='available'||scope.external!=='available')return unknown('restricted');
  const saved=receipt.cl.inventory.event.items as V[];
  const identity=(xs:V[])=>xs.map(x=>[x.key,proposalHash(x.reports)]).sort(([a],[b])=>String(a).localeCompare(String(b)));
  if(items.some(i=>i.status!=='available')||saved.length!==items.length||
    proposalHash(identity(saved))!==proposalHash(identity(items)))return unknown('incomplete');
  return {actualStatus:'documented',actualSource:forecastPin(receipt.event),actualCents:String(receipt.event.totals.actualCents)};
}
