import {wording,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {due} from './reservations.js';
export const transfer='request_stock_transfer',dispatch='dispatch_stock_transfer';
export async function transferHistory(env:Env,id:string,day='9999-12-31'){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+
    " WHERE branch_id=$1 AND (record_id=$2::uuid OR event#>>'{result,transferId}'=$2::text OR event#>>'{result,reportedTransferId}'=$2::text) AND event#>>'{result,effectiveDate}'<=$3 ORDER BY entry_sequence",[env.branchId,id,day])).rows;
  const events:V[]=[];
  for(const row of rows)events.push((await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event);
  return events;
}
export function shipmentState(events:V[],shipment:V){
  const related=events.filter(e=>e.result.shipmentId===shipment.recordId);
  const total=(key:string)=>related.reduce((n,e)=>n+scaled(e.result[key]??'0'),0n);
  const sent=scaled(shipment.result.baseQuantity),received=total('destinationReceived'),returned=total('originReturned'),lost=total('lostQuantity');
  const pending=sent-received-returned-lost,shortage=total('shortageChange'),refused=total('refusedChange');
  return {sent,received,returned,lost,pending,shortage,refused,free:pending-shortage-refused};
}
export async function inspectShipment(env:Env,value:V,day:string){
  const s=await pinnedOperation(env,value,dispatch,'dispatched');
  if(day<s.result.effectiveDate)return conflict('The observation cannot predate dispatch.');
  const events=await transferHistory(env,s.result.transferId);
  if(events.some(e=>e.result.shipmentId===s.recordId&&day<e.result.effectiveDate))return conflict('Use the current shipment event date or later.');
  return {s,events,state:shipmentState(events,s)};
}
export function independent(env:Env,s:V){if(env.ctx.subject===s.actor)return conflict('A different person must verify the shipment at receipt.');}
export function shipmentMeta(s:V,day:string){return {transferId:s.result.transferId,shipmentId:s.recordId,sourceStockId:s.result.sourceStockId,destinationStockId:s.result.destinationStockId,
  baseUnit:s.result.baseUnit,effectiveDate:day};}
export const requestTransfer:Definition={
  phase:'P8AF',action:transfer,title:'Request a stock transfer',fields:[operation('source','Origin stock bin','establish_opening_stock','opened'),
    operation('destination','Destination stock bin','establish_opening_stock','opened'),field('quantity','Transfer quantity','decimal'),field('effectiveDate','Request date','date'),
    field('requiredDate','Required arrival date','date'),field('evidence','Transfer request reference','text')],
  async execute(env,d){
    const from=await pinnedOperation(env,d.source,'establish_opening_stock','opened'),to=await pinnedOperation(env,d.destination,'establish_opening_stock','opened');
    const q=positiveAmount(d.quantity),day=date(d.effectiveDate),requiredDate=due(d.requiredDate),evidence=reference(d.evidence);
    if(from.stockId===to.stockId||stockTextKey(from.result.stock.itemCode)!==stockTextKey(to.result.stock.itemCode)||stockTextKey(from.result.baseUnit)!==stockTextKey(to.result.baseUnit))
      return conflict('Select a different destination holding the same item and unit.');
    if(requiredDate<day)return conflict('The required arrival must be on or after the request.');
    await availability(env,from.stockId,day);await availability(env,to.stockId,day);
    const identity=proposalHash([from.stockId,to.stockId,stockTextKey(evidence)]);await unused(env,transfer,identity);
    return {stockId:from.stockId,status:'requested',data:{source:pin(from),destination:pin(to),quantity:q,effectiveDate:day,requiredDate,evidence},result:{identity,sourceStockId:from.stockId,
      destinationStockId:to.stockId,source:from.result.stock,destination:to.result.stock,baseQuantity:q,requestedQuantity:q,baseUnit:from.result.baseUnit,effectiveDate:day,requiredDate,
      summary:'Requested '+q+' '+from.result.baseUnit+' from '+from.result.stock.location+' to '+to.result.stock.location+'.'}};
  }
};
