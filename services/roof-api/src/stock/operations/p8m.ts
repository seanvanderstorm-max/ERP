import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,position,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
const action='put_away_receipt';
export const actions:Definition[]=[{
  phase:'P8M',action,title:'Put away part of a received delivery',fields:[operation('receipt','Admitted receipt','receive_purchase_stock','received'),
    operation('destination','Destination bin','establish_opening_stock','opened'),field('quantity','Quantity to place','decimal'),field('effectiveDate','Placement date','date'),field('evidence','Placement reference','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.receipt,'receive_purchase_stock','received'),dest=await pinnedOperation(env,d.destination,'establish_opening_stock','opened');
    const q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    if(day<r.result.effectiveDate||stockTextKey(r.result.stock.itemCode)!==stockTextKey(dest.result.stock.itemCode)||stockTextKey(r.result.baseUnit)!==stockTextKey(dest.result.baseUnit))
      return conflict('Choose a destination for the same item and unit on or after receipt.');
    const prior=(await stockEvents(env,r.stockId,[action])).filter(e=>e.data.receipt.recordId===r.recordId);
    const remaining=scaled(r.result.baseQuantity)-prior.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(remaining<0n)return conflict('This placement exceeds the received quantity still awaiting putaway.');
    const identity=proposalHash([r.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const available=await availability(env,r.stockId,day);if(scaled(q)>scaled(available.available))return conflict('This placement would move previously committed or unavailable units.');
    const same=r.stockId===dest.stockId,sourceEffect=same?null:await effect(env,r.stockId,day,'delta',change({usable:'-'+q}));
    const destEffect=same?null:await effect(env,dest.stockId,day,'delta',change({usable:q}));
    const destinationQuantity=destEffect?.quantities.usable??(await position(env,dest.stockId,day)).quantities?.usable;
    if(destinationQuantity==null)return conflict('A destination opening is required.');
    return {stockId:r.stockId,status:'placed',data:{receipt:pin(r),destination:pin(dest),quantity:q,effectiveDate:day,evidence},result:{...(sourceEffect??{}),
      extraEffects:destEffect?[{stockId:dest.stockId,...destEffect.effect}]:[],identity,remainingToPlace:decimal(remaining),sourceStockId:r.stockId,destinationStockId:dest.stockId,
      destinationQuantity,baseQuantity:q,baseUnit:r.result.baseUnit,effectiveDate:day,summary:'Placed '+q+' '+r.result.baseUnit+' in '+dest.result.stock.location+' / '+(dest.result.stock.bin??'unbinned')+'.'}};
  }
}];
