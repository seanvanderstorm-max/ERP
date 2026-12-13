import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,independent,inspectShipment,shipmentMeta} from './transfers.js';
import {settleLayers} from './transit-layers.js';
const action='receive_stock_transfer';
export const actions:Definition[]=[{
  phase:'P8AJ',action,title:'Receive part of an inbound stock transfer',fields:[operation('shipment','Dispatched shipment',dispatch,'dispatched'),field('quantity','Accepted quantity','decimal'),
    field('effectiveDate','Arrival date','date'),field('evidence','Receiver acknowledgment','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),{s,state,events}=await inspectShipment(env,d.shipment,day),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    independent(env,s);if(scaled(q)>state.free)return conflict('The receipt exceeds unallocated stock still in transit.');
    const identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,s.result.destinationStockId,day,'delta',change({usable:q}));
    return {stockId:s.result.destinationStockId,status:'received',data:{shipment:pin(s),quantity:q,effectiveDate:day,evidence},result:{...applied,...shipmentMeta(s,day),...settleLayers(s,events,q,s.result.destinationStockId),identity,
      destinationReceived:q,transitChange:'-'+q,baseQuantity:q,remainingInTransit:decimal(state.pending-scaled(q)),summary:'Accepted '+q+' '+s.result.baseUnit+' at the destination.'}};
  }
}];
