import {wording} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {decimal,position,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
const action='allocate_stock_lot';
export const actions:Definition[]=[{
  phase:'P8I',action,title:'Identify a stock lot and color',
  fields:[operation('opening','Opening stock','establish_opening_stock','opened'),field('lot','Lot number','text'),field('color','Color','text'),
    field('quantity','Lot quantity','decimal'),field('evidence','Lot label reference','text')],
  async execute(env,d){
    const opening=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),lot=wording(d.lot,120,'the lot number'),color=wording(d.color,100,'the color');
    const quantity=positiveAmount(d.quantity),evidence=reference(d.evidence),existing=await stockEvents(env,opening.stockId,[action]);
    const balance=await position(env,opening.stockId);
    if(!balance.quantities)return conflict('An opening stock balance is required.');
    const {lotRemovals}=await import('./lot-disposition.js'),removed=await lotRemovals(env,opening.stockId);
    const assigned=existing.reduce((n,e)=>n+scaled(e.data.quantity),0n)-removed.total,key=stockTextKey(lot);
    const same=existing.filter(e=>stockTextKey(e.data.lot)===key);
    if(same.some(e=>stockTextKey(e.data.color)!==stockTextKey(color)))return conflict('The existing lot has a different color.');
    const residual=scaled(balance.quantities.physical)-assigned-scaled(quantity);
    if(residual<0n)return conflict('Lot quantities exceed the physical stock in this bin.');
    const identity=proposalHash([opening.stockId,key,stockTextKey(evidence)]);await unused(env,action,identity);
    const lotQuantity=decimal(same.reduce((n,e)=>n+scaled(e.data.quantity)-(removed.byLot.get(e.recordId)??0n),scaled(quantity)));
    return {stockId:opening.stockId,status:'identified',data:{opening:pin(opening),lot,color,quantity,evidence},result:{identity,lot,color,lotQuantity,
      unallocated:decimal(residual),baseQuantity:quantity,baseUnit:opening.result.baseUnit,effectiveDate:balance.date,legacyLot:'unknown',
      summary:lotQuantity+' '+opening.result.baseUnit+' assigned to '+color+' lot '+lot+'; '+decimal(residual)+' remain unidentified.'}};
  }
}];
