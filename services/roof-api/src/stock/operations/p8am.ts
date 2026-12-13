import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {unused} from './common.js';
import {amount,date,field,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,independent,inspectShipment,shipmentMeta} from './transfers.js';
import {settleLayers} from './transit-layers.js';
const action='receive_transfer_damage';
export const actions:Definition[]=[{
  phase:'P8AM',action,title:'Receive stock with transit damage',fields:[operation('shipment','Carrier shipment',dispatch,'dispatched'),field('usable','Usable units received','decimal'),
    field('damaged','Damaged units received','decimal'),field('effectiveDate','Inspection date','date'),field('evidence','Carrier damage evidence','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),{s,state,events}=await inspectShipment(env,d.shipment,day),usable=amount(d.usable),damaged=positiveAmount(d.damaged),evidence=reference(d.evidence);
    independent(env,s);const total=scaled(usable)+scaled(damaged);if(total>state.free)return conflict('Usable and damaged counts cannot exceed unallocated units in transit.');
    const quantity=decimal(total),identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const dest=s.result.destinationStockId,applied=await effect(env,dest,day,'delta',change({usable,damaged}));
    return {stockId:dest,status:'received',data:{shipment:pin(s),usable,damaged,effectiveDate:day,evidence},result:{...applied,...shipmentMeta(s,day),...settleLayers(s,events,quantity,dest,damaged),identity,
      destinationReceived:quantity,transitChange:'-'+quantity,baseQuantity:quantity,damagedQuantity:damaged,remainingInTransit:decimal(state.pending-total),
      summary:'Received '+usable+' usable and '+damaged+' damaged '+s.result.baseUnit+'.'}};
  }
}];
