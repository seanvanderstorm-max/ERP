import {wording} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {field,operation,pin,reason,reference,source,stockFields,type Definition} from './journal.js';
const propose='propose_unit_conversion';
export const actions:Definition[]=[{
  phase:'P8H',action:propose,title:'Propose a purchase unit conversion',
  fields:[...stockFields,field('fromUnit','Purchase unit','text'),field('basePerUnit','Base units per purchase unit','decimal'),field('evidence','Packing evidence','text')],
  async execute(env,d){
    const e=await source(env,d),fromUnit=wording(d.fromUnit,40,'the purchase unit'),factor=positiveAmount(d.basePerUnit);
    if(stockTextKey(fromUnit)===stockTextKey(e.data.unit))return conflict('Choose a purchase unit different from the base unit.');
    const identity=proposalHash([stockTextKey(e.data.itemCode),stockTextKey(e.data.unit),stockTextKey(fromUnit)]);await unused(env,propose,identity);
    return {stockId:e.stockId,status:'pending',data:{stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,fromUnit,basePerUnit:factor,evidence:reference(d.evidence)},
      result:{identity,itemCode:e.data.itemCode,fromUnit,baseUnit:e.data.unit,basePerUnit:factor,summary:'Proposed '+factor+' '+e.data.unit+' per '+fromUnit+'.'}};
  }
},{
  phase:'P8H',action:'approve_unit_conversion',title:'Approve a purchase unit conversion',review:true,
  fields:[operation('proposal','Conversion proposal',propose,'pending'),field('reason','Approval reason','textarea')],
  async execute(env,d){
    const e=await pinnedOperation(env,d.proposal,propose,'pending');
    if(e.actor===env.ctx.subject)return conflict('A different person must confirm the packing conversion.');
    return {prior:e,status:'approved',data:{proposal:pin(e),reason:reason(d.reason)},result:{...e.result,summary:'Approved '+e.result.basePerUnit+' '+e.result.baseUnit+' per '+e.result.fromUnit+' for '+e.result.itemCode+'.'}};
  }
},{
  phase:'P8H',action:'convert_item_quantity',title:'Convert a purchase quantity',
  fields:[operation('conversion','Approved conversion',propose,'approved'),...stockFields,field('sourceQuantity','Purchase quantity','decimal'),field('evidence','Purchase line reference','text')],
  async execute(env,d){
    const c=await pinnedOperation(env,d.conversion,propose,'approved'),s=await source(env,d),q=positiveAmount(d.sourceQuantity);
    if(stockTextKey(c.result.itemCode)!==stockTextKey(s.data.itemCode)||stockTextKey(c.result.baseUnit)!==stockTextKey(s.data.unit))
      return conflict('This conversion is for a different item or base unit.');
    const product=scaled(q)*scaled(c.result.basePerUnit);
    if(product%1000n!==0n)return conflict('The converted quantity exceeds supported precision.');
    const baseQuantity=positiveAmount(decimal(product/1000n));
    return {stockId:s.stockId,status:'converted',data:{conversion:pin(c),stockId:s.stockId,sourceRevision:s.revision,sourceSha256:s.sha256,sourceQuantity:q,evidence:reference(d.evidence)},
      result:{itemCode:s.data.itemCode,sourceQuantity:q,fromUnit:c.result.fromUnit,baseQuantity,baseUnit:s.data.unit,summary:q+' '+c.result.fromUnit+' equals '+baseQuantity+' '+s.data.unit+'.'}};
  }
}];
