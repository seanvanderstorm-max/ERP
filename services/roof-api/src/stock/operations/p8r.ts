import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
const action='release_quarantined_stock';
export const actions:Definition[]=[{
  phase:'P8R',action,title:'Release inspected stock',review:true,fields:[operation('hold','Quarantine hold','quarantine_stock','held'),field('quantity','Passed inspection quantity','decimal'),
    field('effectiveDate','Inspection date','date'),field('evidence','Inspection result reference','text')],
  async execute(env,d){
    const h=await pinnedOperation(env,d.hold,'quarantine_stock','held'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    const prior=(await stockEvents(env,h.stockId,[action])).filter(e=>e.data.hold.recordId===h.recordId);
    const remaining=scaled(h.result.baseQuantity)-prior.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(remaining<0n||day<h.result.effectiveDate)return conflict('Choose a remaining held quantity on or after the hold.');
    const identity=proposalHash([h.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,h.stockId,day,'delta',change({usable:q,quarantined:'-'+q}));
    return {stockId:h.stockId,status:'released',data:{hold:pin(h),quantity:q,effectiveDate:day,evidence},result:{...applied,identity,lotKey:h.result.lotKey,
      lotQuarantineChange:'-'+q,remainingHeld:decimal(remaining),baseUnit:h.result.baseUnit,baseQuantity:q,effectiveDate:day,summary:'Released '+q+' units after inspection; '+decimal(remaining)+' remain on this hold.'}};
  }
}];
