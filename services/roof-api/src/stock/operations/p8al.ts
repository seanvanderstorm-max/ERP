import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,independent,inspectShipment,shipmentMeta,transferHistory} from './transfers.js';
import {settleLayers} from './transit-layers.js';
const report='report_transfer_overdelivery',resolve='match_transfer_overdelivery';
export const actions:Definition[]=[{
  phase:'P8AL',action:report,title:'Record an unmatched transfer overdelivery',fields:[operation('shipment','Expected shipment',dispatch,'dispatched'),
    field('quantity','Unmatched extra quantity','decimal'),field('effectiveDate','Observation date','date'),field('evidence','Delivery proof','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),{s}=await inspectShipment(env,d.shipment,day),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    independent(env,s);const identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,report,identity);
    return {stockId:s.result.destinationStockId,status:'unmatched',data:{shipment:pin(s),quantity:q,effectiveDate:day,evidence},result:{...shipmentMeta(s,day),identity,
      reportedTransferId:s.result.transferId,unmatchedChange:q,unmatchedQuantity:q,baseQuantity:q,admittedQuantity:'0',summary:'Recorded '+q+' unmatched '+s.result.baseUnit+' pending source verification.'}};
  }
},{
  phase:'P8AL',action:resolve,title:'Match overdelivery to a verified shipment',review:true,
  fields:[operation('overdelivery','Unmatched delivery',report,'unmatched'),operation('sourceShipment','Verified source shipment',dispatch,'dispatched'),field('quantity','Matched quantity','decimal'),
    field('effectiveDate','Matching date','date'),field('evidence','Matching proof','text')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.overdelivery,report,'unmatched'),day=date(d.effectiveDate),{s,state,events}=await inspectShipment(env,d.sourceShipment,day),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    if(s.recordId===o.data.shipment.recordId||s.result.destinationStockId!==o.stockId||day<o.result.effectiveDate||scaled(q)>state.free)
      return conflict('Select another verified shipment with sufficient remaining units for this same destination.');
    independent(env,s);
    const initial=(await transferHistory(env,o.result.reportedTransferId)).filter(e=>e.action===resolve&&e.data.overdelivery.recordId===o.recordId);
    const left=scaled(o.result.baseQuantity)-initial.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(left<0n)return conflict('The quantity exceeds the remaining overdelivery.');
    const identity=proposalHash([o.recordId,stockTextKey(evidence)]);await unused(env,resolve,identity);
    const applied=await effect(env,o.stockId,day,'delta',change({usable:q}));
    return {stockId:o.stockId,status:'matched',data:{overdelivery:pin(o),sourceShipment:pin(s),quantity:q,effectiveDate:day,evidence},result:{...applied,...shipmentMeta(s,day),
      ...settleLayers(s,events,q,o.stockId),identity,reportedTransferId:o.result.reportedTransferId,unmatchedChange:'-'+q,unmatchedQuantity:decimal(left),destinationReceived:q,
      transitChange:'-'+q,baseQuantity:q,summary:'Matched '+q+' units to a retained source shipment. '+decimal(left)+' remain unmatched.'}};
  }
}];
