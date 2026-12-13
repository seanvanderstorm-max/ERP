import {conflict} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,scaled,stockEvents} from './balance.js';
import {pinnedOperation} from './common.js';
import {date,field,history,operation,pin,table,type Definition} from './journal.js';
import {forecast,planAccess} from './p8as.js';
import {due} from './reservations.js';
import {dispatch,shipmentState,transferHistory} from './transfers.js';
export const actions:Definition[]=[{
  phase:'P8AT',action:'suggest_stock_replenishment',title:'Calculate net replenishment',access:planAccess,fields:[operation('policy','Approved location targets','propose_stocking_levels','approved'),field('cutoff','Stock cutoff','date'),field('through','Demand horizon','date')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.policy,'propose_stocking_levels','approved'),day=date(d.cutoff),through=due(d.through);
    const policies=(await stockEvents(env,p.stockId,['approve_stocking_levels'],day)).sort((a,b)=>a.result.effectiveDate.localeCompare(b.result.effectiveDate));
    if(policies.at(-1)?.sha256!==p.sha256)return conflict('Choose the approved location policy effective at the selected cutoff.');
    const stock=await availability(env,p.stockId,day),demand=await forecast(env,p.stockId,day,through);
    const ids=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND event->>'action'=$2 AND event#>>'{result,destinationStockId}'=$3 AND event#>>'{result,effectiveDate}'<=$4 ORDER BY entry_sequence",
      [env.branchId,dispatch,p.stockId,day]),inboundSources=[];
    let inbound=0n;
    for(const row of ids.rows){
      const s=(await history(env.c,env.branchId,row.record_id)).at(-1)!.event,events=await transferHistory(env,s.result.transferId,day);
      const request=events.find(e=>e.recordId===s.result.transferId);if(!request||request.result.requiredDate>through)continue;
      const remaining=shipmentState(events,s).free;
      if(remaining>0n){inbound+=remaining;inboundSources.push({shipment:pin(s),quantity:decimal(remaining),events:events.map(pin)});}
    }
    const projected=scaled(stock.available)+inbound-scaled(demand.uncovered),raw=scaled(p.result.maximum)-projected;
    const needed=projected<=scaled(p.result.minimum)&&raw>0n?decimal(raw):'0';
    return {stockId:p.stockId,status:'suggested',data:{policy:pin(p),cutoff:day,through},result:{stock:p.result.stock,baseUnit:p.result.baseUnit,minimum:p.result.minimum,
      maximum:p.result.maximum,usable:stock.usable,committed:stock.committed,available:stock.available,uncoveredDemand:demand.uncovered,demandRows:demand.rows,
      confirmedInbound:decimal(inbound),inboundSources,projected:decimal(projected),requiredQuantity:needed,effectiveDate:day,
      summary:'Suggest '+needed+' '+p.result.baseUnit+' after '+decimal(inbound)+' confirmed inbound and '+demand.uncovered+' uncovered demand.'}};
  }
}];
