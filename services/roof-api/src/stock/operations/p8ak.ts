import {id} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,notFound,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,inspectShipment,shipmentMeta,transferHistory} from './transfers.js';
import {settleLayers} from './transit-layers.js';
const report='report_transfer_shortage',resolve='resolve_transfer_shortage',choices=['found_destination','returned_origin','confirmed_loss'];
export const actions:Definition[]=[{
  phase:'P8AK',action:report,title:'Investigate a transfer shortage',fields:[operation('shipment','Shipment with missing units',dispatch,'dispatched'),field('quantity','Missing quantity','decimal'),
    field('custodianId','Investigation custodian','member'),field('effectiveDate','Discovery date','date'),field('evidence','Shortage proof','text')],
  async execute(env,d){
    const day=date(d.effectiveDate),{s,state}=await inspectShipment(env,d.shipment,day),q=positiveAmount(d.quantity),custodian=id(d.custodianId),evidence=reference(d.evidence);
    const current=await env.c.query('SELECT id FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3 AND $4=ANY(branch_ids)',[custodian,env.ctx.tenantId,env.ctx.entityId,env.branchId]);
    if(!current.rowCount)return notFound();if(scaled(q)>state.free)return conflict('Missing units cannot exceed unallocated stock in transit.');
    const identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,report,identity);
    return {stockId:s.stockId,status:'open',data:{shipment:pin(s),quantity:q,custodianId:custodian,effectiveDate:day,evidence},result:{...shipmentMeta(s,day),identity,
      shortageChange:q,baseQuantity:q,remainingInTransit:decimal(state.pending),summary:q+' missing units remain in transit under investigation.'}};
  }
},{
  phase:'P8AK',action:resolve,title:'Resolve a transfer shortage',review:true,fields:[operation('shortage','Open shortage',report,'open'),field('quantity','Resolved quantity','decimal'),
    {...field('outcome','Investigation result','select'),choices},field('effectiveDate','Resolution date','date'),field('evidence','Resolution evidence','text')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.shortage,report,'open'),day=date(d.effectiveDate),{s,state,events}=await inspectShipment(env,a.data.shipment,day),q=positiveAmount(d.quantity),outcome=oneOf(d.outcome,choices),evidence=reference(d.evidence);
    if(a.actor===env.ctx.subject)return conflict('An independent reviewer must resolve the shortage.');
    const prior=(await transferHistory(env,a.result.transferId)).filter(e=>e.action===resolve&&e.data.shortage.recordId===a.recordId);
    const left=scaled(a.result.baseQuantity)-prior.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(left<0n||scaled(q)>state.shortage)return conflict('The resolution exceeds the remaining units under investigation.');
    const identity=proposalHash([a.recordId,stockTextKey(evidence)]);await unused(env,resolve,identity);
    const dest=outcome==='found_destination'?s.result.destinationStockId:s.result.sourceStockId;
    const applied=outcome==='confirmed_loss'?{}:await effect(env,dest,day,'delta',change({usable:q}));
    return {stockId:dest,status:'resolved',data:{shortage:pin(a),shipment:pin(s),quantity:q,outcome,effectiveDate:day,evidence},result:{...applied,...shipmentMeta(s,day),...settleLayers(s,events,q,outcome==='confirmed_loss'?null:dest),identity,
      shortageChange:'-'+q,transitChange:'-'+q,destinationReceived:outcome==='found_destination'?q:'0',originReturned:outcome==='returned_origin'?q:'0',
      lostQuantity:outcome==='confirmed_loss'?q:'0',baseQuantity:q,remainingShortage:decimal(left),summary:'Resolved '+q+' '+s.result.baseUnit+' as '+outcome.replaceAll('_',' ')+'.'}};
  }
}];
