import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,date,field,operation,pin,reason,reference,type Definition} from './journal.js';
import {jobSource} from './p8n.js';
import {dispatchLayers} from './transit-layers.js';
const piece='register_measured_offcut',rule='propose_offcut_reuse_rule',cut='cut_offcut_for_job';
export const actions:Definition[]=[{
  phase:'P8AX',action:rule,title:'Propose an offcut reuse rule',fields:[operation('opening','Linear stock bin','establish_opening_stock','opened'),field('use','Permitted application','text'),
    field('minimumLength','Minimum usable cut length','decimal'),field('kerf','Kerf per cut','decimal'),field('specification','Specification and edition','text')],
  async execute(env,d){const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),use=reference(d.use),min=positiveAmount(d.minimumLength),kerf=amount(d.kerf),spec=reference(d.specification);
    if(!['ft','feet','foot','lf','linear feet','in','inch','inches','m','meter','metre','meters','metres'].includes(stockTextKey(o.result.baseUnit)))return conflict('Offcuts require a linear stock unit.');
    const identity=proposalHash([o.stockId,stockTextKey(use),stockTextKey(spec)]);await unused(env,rule,identity);
    return {stockId:o.stockId,status:'pending',data:{opening:pin(o),use,minimumLength:min,kerf,specification:spec},result:{identity,use,minimumLength:min,kerf,baseUnit:o.result.baseUnit,specification:spec,summary:'Reuse rule for '+use+' with '+kerf+' '+o.result.baseUnit+' kerf.'}};}
},{
  phase:'P8AX',action:'approve_offcut_reuse_rule',title:'Approve an offcut reuse rule',review:true,fields:[operation('rule','Proposed reuse rule',rule,'pending'),field('reason','Approval reason','textarea')],
  async execute(env,d){const r=await pinnedOperation(env,d.rule,rule,'pending');if(r.actor===env.ctx.subject)return conflict('A different person must approve offcut reuse.');
    return {prior:r,status:'approved',data:{rule:pin(r),reason:reason(d.reason)},result:{...r.result,summary:'Approved offcut use for '+r.result.use+'.'}};}
},{
  phase:'P8AX',action:piece,title:'Identify a measured offcut',access:['jobs:read'],fields:[operation('opening','Linear stock bin','establish_opening_stock','opened'),operation('rule','Approved reuse rule',rule,'approved'),field('tag','Physical piece tag','text'),
    field('length','Measured length','decimal'),field('effectiveDate','Measurement date','date'),field('evidence','Measurement reference','text')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),r=await pinnedOperation(env,d.rule,rule,'approved'),length=positiveAmount(d.length),day=date(d.effectiveDate),tag=reference(d.tag),evidence=reference(d.evidence);
    if(r.stockId!==o.stockId||scaled(length)<scaled(r.result.minimumLength))return conflict('This piece must meet the approved rule for the selected bin.');
    const identity=proposalHash([env.branchId,stockTextKey(tag)]);await unused(env,piece,identity);
    const a=await availability(env,o.stockId,day),existing=await stockEvents(env,o.stockId,[piece,cut]);
    if(existing.some(e=>e.result.effectiveDate>day))return conflict('Use the latest piece event date or later.');
    const allocated=existing.reduce((n,e)=>n+scaled(e.result.pieceChange),0n);if(scaled(length)>scaled(a.available)-allocated)return conflict('The measured pieces exceed uncommitted stock in this bin.');
    return {stockId:o.stockId,status:'available',data:{opening:pin(o),rule:pin(r),tag,length,effectiveDate:day,evidence},result:{identity,tag,rule:pin(r),use:r.result.use,remainingLength:length,
      itemCode:o.result.stock.itemCode,baseUnit:o.result.baseUnit,pieceChange:length,effectiveDate:day,summary:'Tagged '+tag+' with '+length+' '+o.result.baseUnit+' available.'}};
  }
},{
  phase:'P8AX',action:cut,title:'Cut an approved offcut for a job',access:['jobs:read'],fields:[operation('piece','Measured piece with remaining length',piece,'available'),field('jobId','Receiving job','job'),
    field('use','Actual application','text'),field('length','Required cut length','decimal'),field('effectiveDate','Cut date','date'),field('evidence','Cut and job ticket','text')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.piece,piece,'available'),r=await pinnedOperation(env,p.result.rule,rule,'approved'),job=await jobSource(env,d.jobId),q=positiveAmount(d.length),day=date(d.effectiveDate),use=reference(d.use),evidence=reference(d.evidence);
    const removed=scaled(q)+scaled(r.result.kerf),remaining=scaled(p.result.remainingLength)-removed;
    if(day<p.result.effectiveDate||stockTextKey(use)!==stockTextKey(r.result.use)||scaled(q)<scaled(r.result.minimumLength)||remaining<0n)return conflict('The application, length and kerf must fit this piece and its approved rule.');
    const available=await availability(env,p.stockId,day);if(removed>scaled(available.available))return conflict('Insufficient uncommitted length remains in the bin.');
    const changed=await effect(env,p.stockId,day,'delta',change({usable:decimal(-removed)}));
    const layers=await dispatchLayers(env,p.stockId,p.result.itemCode,p.result.baseUnit,day,decimal(removed));
    return {prior:p,status:remaining>0n?'available':'consumed',data:{piece:pin(p),jobId:{id:job.id,revision:job.revision},use,length:q,effectiveDate:day,evidence},result:{...changed,...layers,itemCode:p.result.itemCode,tag:p.result.tag,rule:pin(r),
      jobId:job.id,use,startingLength:p.result.remainingLength,cutLength:q,kerf:r.result.kerf,pieceChange:decimal(-removed),remainingLength:decimal(remaining),baseQuantity:q,baseUnit:p.result.baseUnit,effectiveDate:day,
      summary:'Cut '+q+' '+p.result.baseUnit+' for '+job.number+'; '+decimal(remaining)+' remain under tag '+p.result.tag+'.'}};
  }
}];
