import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,date,field,operation,pin,reason,reference,type Definition} from './journal.js';
const proposal='propose_stocking_levels';
export const actions:Definition[]=[{
  phase:'P8AP',action:proposal,title:'Propose stocking levels for a location',fields:[operation('opening','Stock location','establish_opening_stock','opened'),
    field('minimum','Minimum units','decimal'),field('maximum','Target maximum units','decimal'),field('effectiveDate','Levels effective date','date'),field('evidence','Planning reference','text')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),min=amount(d.minimum),max=positiveAmount(d.maximum),day=date(d.effectiveDate);
    if(day<o.result.effectiveDate||scaled(min)>scaled(max))return conflict('Minimum must fit the target and start after the opening.');
    const identity=proposalHash([o.stockId,day]);await unused(env,proposal,identity);
    return {stockId:o.stockId,status:'pending',data:{opening:pin(o),minimum:min,maximum:max,effectiveDate:day,evidence:reference(d.evidence)},result:{identity,
      minimum:min,maximum:max,baseUnit:o.result.baseUnit,effectiveDate:day,stock:o.result.stock,summary:'Proposed '+min+'–'+max+' '+o.result.baseUnit+' for '+o.result.stock.location+'.'}};
  }
},{
  phase:'P8AP',action:'approve_stocking_levels',title:'Approve location stocking levels',review:true,fields:[operation('proposal','Proposed stocking levels',proposal,'pending'),field('reason','Approval reason','textarea')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.proposal,proposal,'pending');if(p.actor===env.ctx.subject)return conflict('A different person must review stocking limits.');
    return {prior:p,status:'approved',data:{proposal:pin(p),reason:reason(d.reason)},result:{...p.result,summary:'Approved '+p.result.minimum+'–'+p.result.maximum+' '+p.result.baseUnit+' at '+p.result.stock.location+'.'}};
  }
}];
