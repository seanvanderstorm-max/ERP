import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,independent,inspectShipment,shipmentMeta} from './transfers.js';
import {settleLayers} from './transit-layers.js';
const refuse='refuse_stock_transfer',receive='receive_refused_transfer';
export const actions:Definition[]=[{
  phase:'P8AN',action:refuse,title:'Refuse part of a shipment',fields:[operation('shipment','Inbound shipment',dispatch,'dispatched'),field('quantity','Refused quantity','decimal'),
    field('effectiveDate','Refusal date','date'),field('evidence','Refusal and return notice','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),{s,state}=await inspectShipment(env,d.shipment,day),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    independent(env,s);if(scaled(q)>state.free)return conflict('Refusal exceeds unallocated units in transit.');
    const identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,refuse,identity);
    return {stockId:s.stockId,status:'refused',data:{shipment:pin(s),quantity:q,effectiveDate:day,evidence},result:{...shipmentMeta(s,day),identity,refusedChange:q,
      baseQuantity:q,remainingInTransit:decimal(state.pending),summary:'Refused '+q+' units for return to origin.'}};
  }
},{
  phase:'P8AN',action:receive,title:'Receive refused stock back at origin',fields:[operation('refusal','Refused shipment',refuse,'refused'),field('quantity','Origin receipt quantity','decimal'),
    field('effectiveDate','Origin receipt date','date'),field('evidence','Origin receipt proof','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.refusal,refuse,'refused'),day=date(d.effectiveDate),{s,state,events}=await inspectShipment(env,r.data.shipment,day),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    independent(env,r);const source=events.filter(e=>e.action===receive&&e.data.refusal.recordId===r.recordId);
    const left=scaled(r.result.baseQuantity)-source.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(left<0n||scaled(q)>state.refused)return conflict('This origin receipt exceeds the unresolved refusal.');
    const identity=proposalHash([r.recordId,stockTextKey(evidence)]);await unused(env,receive,identity);
    const applied=await effect(env,s.stockId,day,'delta',change({usable:q}));
    return {stockId:s.stockId,status:'returned',data:{refusal:pin(r),shipment:pin(s),quantity:q,effectiveDate:day,evidence},result:{...applied,...shipmentMeta(s,day),
      ...settleLayers(s,events,q,s.stockId),identity,refusedChange:'-'+q,originReturned:q,transitChange:'-'+q,remainingRefused:decimal(left),
      remainingInTransit:decimal(state.pending-scaled(q)),baseQuantity:q,summary:'Origin received '+q+' refused '+s.result.baseUnit+'.'}};
  }
}];
