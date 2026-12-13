import {id} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,notFound,pin,reason,reference,type Definition} from './journal.js';
const action='scrap_damaged_stock',eligible:Record<string,string>={record_stock_damage:'damaged',receive_damaged_stock:'received',establish_opening_stock:'opened'};
export const actions:Definition[]=[{
  phase:'P8T',action,title:'Authorize disposal of damaged stock',review:true,
  fields:[{...field('source','Damaged stock source','operation'),referenceActions:Object.keys(eligible),referenceStatuses:Object.values(eligible)},field('quantity','Disposal quantity','decimal'),
    field('effectiveDate','Disposal date','date'),field('reason','Disposal reason','textarea'),field('evidence','Disposal evidence','text')],
  async execute(env,d){
    const raw=(await history(env.c,env.branchId,id(d.source?.recordId))).at(-1)?.event;
    if(!raw)return notFound();if(!eligible[raw.operation])return conflict('Choose an accepted source of damaged stock.');
    const s=await pinnedOperation(env,d.source,raw.operation,eligible[raw.operation]!),q=positiveAmount(d.quantity),evidence=reference(d.evidence),day=date(d.effectiveDate);
    const max=s.operation==='establish_opening_stock'?s.result.quantities.damaged:s.result.baseQuantity;
    const previous=(await stockEvents(env,s.stockId,[action])).filter(e=>e.data.source.recordId===s.recordId);
    const residual=scaled(max)-previous.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(day<s.result.effectiveDate||residual<0n)return conflict('Disposal exceeds the remaining documented damage or precedes its source.');
    const identity=proposalHash([s.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,s.stockId,day,'delta',change({damaged:'-'+q}));
    return {stockId:s.stockId,status:'scrapped',data:{source:pin(s),quantity:q,effectiveDate:day,reason:reason(d.reason),evidence},result:{...applied,
      identity,lotKey:s.result.lotKey??'unknown',lotDamagedChange:'-'+q,lotPhysicalChange:'-'+q,remainingSourceDamage:decimal(residual),baseQuantity:q,baseUnit:s.result.baseUnit,effectiveDate:day,
      summary:'Disposed of '+q+' damaged '+s.result.baseUnit+'.'}};
  }
}];
