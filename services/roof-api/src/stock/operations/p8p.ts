import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled,stockEvents} from './balance.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
const action='release_consignment_title',choices=['usable','damaged','quarantined'];
export const actions:Definition[]=[{
  phase:'P8P',action,title:'Take title to consigned stock',review:true,fields:[operation('attribution','Owner stock allocation','assign_consignment_owner','held'),
    field('quantity','Released quantity','decimal'),{...field('condition','Company stock condition','select'),choices},field('effectiveDate','Title transfer date','date'),field('evidence','Owner authorization','text')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.attribution,'assign_consignment_owner','held'),quantity=positiveAmount(d.quantity),condition=oneOf(d.condition,choices);
    const day=date(d.effectiveDate),evidence=reference(d.evidence),prior=await stockEvents(env,a.stockId,['release_consignment_title','reclaim_consigned_stock']);
    const taken=prior.filter(e=>e.data.attribution.recordId===a.recordId).reduce((n,e)=>n-scaled(e.result.ownerChange),0n);
    if(scaled(quantity)>scaled(a.data.quantity)-taken)return conflict('The authorization exceeds this owner allocation.');
    const identity=proposalHash([a.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,a.stockId,day,'delta',change({thirdParty:'-'+quantity,[condition]:quantity}));
    return {stockId:a.stockId,status:'released',data:{attribution:pin(a),quantity,condition,effectiveDate:day,evidence},result:{...applied,identity,ownerKey:a.result.ownerKey,ownerChange:'-'+quantity,
      ownerQuantity:decimal(scaled(a.data.quantity)-taken-scaled(quantity)),baseQuantity:quantity,baseUnit:a.result.baseUnit,effectiveDate:day,summary:a.data.ownerName+' released title to '+quantity+' '+a.result.baseUnit+'.'}};
  }
}];
