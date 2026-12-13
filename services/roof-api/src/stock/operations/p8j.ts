import {wording} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,position,positiveAmount,scaled,stockEvents} from './balance.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
const assign='assign_consignment_owner',reclaim='reclaim_consigned_stock',choices=['vendor','homeowner'];
export const actions:Definition[]=[{
  phase:'P8J',action:assign,title:'Identify the owner of held stock',fields:[operation('opening','Opening stock','establish_opening_stock','opened'),
    {...field('ownerKind','Owner type','select'),choices},field('ownerName','Owner name','text'),field('quantity','Held quantity','decimal'),field('evidence','Ownership evidence','text')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),kind=oneOf(d.ownerKind,choices),name=wording(d.ownerName,160,'the stock owner');
    const q=positiveAmount(d.quantity),evidence=reference(d.evidence),p=await position(env,o.stockId);
    if(!p.quantities)return conflict('Establish a stock opening first.');
    const prior=await stockEvents(env,o.stockId,[assign,reclaim,'release_consignment_title']);
    const key=proposalHash([kind,stockTextKey(name)]),identity=proposalHash([o.stockId,key,stockTextKey(evidence)]);await unused(env,assign,identity);
    const claimed=prior.reduce((n,e)=>n+scaled(e.result.ownerChange),0n);
    const own=prior.filter(e=>e.result.ownerKey===key).reduce((n,e)=>n+scaled(e.result.ownerChange),0n);
    const unattributed=scaled(p.quantities.thirdParty)-claimed-scaled(q);
    if(unattributed<0n)return conflict('The attribution exceeds stock still held for an unidentified owner.');
    return {stockId:o.stockId,status:'held',data:{opening:pin(o),ownerKind:kind,ownerName:name,quantity:q,evidence},result:{
      identity,ownerKey:key,ownerChange:q,ownerQuantity:decimal(own+scaled(q)),unattributed:decimal(unattributed),baseQuantity:q,baseUnit:o.result.baseUnit,effectiveDate:p.date,
      summary:q+' '+o.result.baseUnit+' held for '+name+' ('+kind+').'}};
  }
},{
  phase:'P8J',action:reclaim,title:'Record an owner reclaiming held stock',fields:[operation('attribution','Owner stock allocation',assign,'held'),
    field('quantity','Reclaimed quantity','decimal'),field('effectiveDate','Pickup date','date'),field('evidence','Owner pickup reference','text')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.attribution,assign,'held'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    const changes=await stockEvents(env,a.stockId,[reclaim,'release_consignment_title']);
    const used=changes.filter(e=>e.data.attribution?.recordId===a.recordId).reduce((n,e)=>n-scaled(e.result.ownerChange),0n);
    if(scaled(q)>scaled(a.data.quantity)-used)return conflict('The reclaim exceeds this owner allocation.');
    const identity=proposalHash([a.recordId,stockTextKey(evidence)]);await unused(env,reclaim,identity);
    const applied=await effect(env,a.stockId,day,'delta',change({thirdParty:'-'+q}));
    return {stockId:a.stockId,status:'reclaimed',data:{attribution:pin(a),quantity:q,effectiveDate:day,evidence},result:{...applied,identity,ownerKey:a.result.ownerKey,
      ownerChange:'-'+q,ownerQuantity:decimal(scaled(a.data.quantity)-used-scaled(q)),baseQuantity:q,baseUnit:a.result.baseUnit,effectiveDate:day,
      summary:a.data.ownerName+' reclaimed '+q+' '+a.result.baseUnit+'.'}};
  }
}];
