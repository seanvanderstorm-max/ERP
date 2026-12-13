import {type V} from '../../claims/amendment-base.js';
import {effectiveProduction,productionRow} from '../../production/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,history,operation,pin,reason,reference,table,type Definition,type Env} from './journal.js';
import {planAccess} from './p8as.js';
import {dispatchLayers} from './transit-layers.js';
const propose='propose_stock_substitute',issue='issue_approved_substitute',requirement='record_scheduled_material_need';
export async function checkRequirement(env:Env,line:V){
  const p=await productionRow(env.c,env.ctx,line.data.plan.id),current=await effectiveProduction(env.c,p);
  if(!current||current.state!=='approved'||proposalHash(current)!==line.data.plan.sha256)return conflict('Review the material requirement against the current approved schedule.');
}
export async function substituteIssues(env:Env,recordId:string,day:string){
  const rows=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND event#>>'{result,fulfilledRequirementId}'=$3 AND event#>>'{result,effectiveDate}'<=$4 ORDER BY entry_sequence",[env.branchId,issue,recordId,day]);
  let quantity=0n;const sources=[],byApproval=new Map<string,bigint>();
  for(const r of rows.rows){const e=(await history(env.c,env.branchId,r.record_id)).at(-1)!.event,q=scaled(e.result.baseQuantity);quantity+=q;sources.push(pin(e));byApproval.set(e.data.approval.recordId,(byApproval.get(e.data.approval.recordId)??0n)+q);}
  return {quantity,sources,byApproval};
}
export const actions:Definition[]=[{
  phase:'P8AV',action:propose,title:'Propose a specified material substitute',access:planAccess,fields:[operation('requirement','Scheduled material specification',requirement,'scheduled'),operation('substitute','Substitute stock bin','establish_opening_stock','opened'),
    field('quantity','Proposed substitute quantity','decimal'),field('effectiveDate','Proposal date','date'),field('specification','Controlling specification and edition','text'),field('evidence','Equivalent product evidence','text')],
  async execute(env,d){
    const l=await pinnedOperation(env,d.requirement,requirement,'scheduled'),o=await pinnedOperation(env,d.substitute,'establish_opening_stock','opened'),base=await pinnedOperation(env,l.data.opening,'establish_opening_stock','opened');
    await checkRequirement(env,l);const day=date(d.effectiveDate),q=positiveAmount(d.quantity),evidence=reference(d.evidence),spec=reference(d.specification);
    const remaining=scaled(l.result.baseQuantity)-(await substituteIssues(env,l.recordId,day)).quantity;
    if(day<l.result.effectiveDate||stockTextKey(o.result.stock.itemCode)===stockTextKey(base.result.stock.itemCode)||stockTextKey(o.result.baseUnit)!==stockTextKey(base.result.baseUnit))return conflict('Select a different SKU with the same specified base unit and current requirement.');
    const a=await availability(env,l.stockId,day),b=await availability(env,o.stockId,day);
    if(scaled(q)>remaining-scaled(a.available)||scaled(q)>scaled(b.available))return conflict('The proposed quantity exceeds the unfilled original shortage or available substitute.');
    const identity=proposalHash([l.recordId,o.stockId,stockTextKey(evidence)]);await unused(env,propose,identity);
    return {stockId:o.stockId,status:'pending',data:{requirement:pin(l),substitute:pin(o),quantity:q,effectiveDate:day,specification:spec,evidence},result:{identity,original:base.result.stock,
      substitute:o.result.stock,jobId:l.result.jobId,baseQuantity:q,baseUnit:o.result.baseUnit,specification:spec,effectiveDate:day,summary:'Review '+o.result.stock.itemCode+' in place of '+base.result.stock.itemCode+' against '+spec+'.'}};
  }
},{
  phase:'P8AV',action:'review_stock_substitute',title:'Decide on a material substitute',access:planAccess,review:true,fields:[operation('proposal','Substitute proposal',propose,'pending'),{...field('decision','Decision','select'),choices:['approved','rejected']},field('reason','Specification comparison','textarea')],
  async execute(env,d){const p=await pinnedOperation(env,d.proposal,propose,'pending'),decision=oneOf(d.decision,['approved','rejected']);if(p.actor===env.ctx.subject)return conflict('A different person must review the substitute.');
    return {prior:p,status:decision,data:{...p.data,proposal:pin(p),decision,reason:reason(d.reason)},result:{...p.result,summary:decision+' substitute '+p.result.substitute.itemCode+' for '+p.result.original.itemCode+'.'}};}
},{
  phase:'P8AV',action:issue,title:'Issue an approved substitute to its job',access:planAccess,fields:[operation('approval','Approved substitute',propose,'approved'),field('quantity','Actual substitute quantity','decimal'),field('effectiveDate','Issue date','date'),field('evidence','Job issue ticket','text')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.approval,propose,'approved'),l=await pinnedOperation(env,p.data.requirement,requirement,'scheduled'),day=date(d.effectiveDate),q=positiveAmount(d.quantity),evidence=reference(d.evidence);
    await checkRequirement(env,l);const history=await substituteIssues(env,l.recordId,'9999-12-31');
    const issued=history.byApproval.get(p.recordId)??0n;
    const original=await availability(env,l.stockId,day),replacement=await availability(env,p.stockId,day);
    if(day<p.result.effectiveDate||scaled(q)>scaled(p.result.baseQuantity)-issued||scaled(q)>scaled(l.result.baseQuantity)-history.quantity-scaled(original.available)||scaled(q)>scaled(replacement.available))
      return conflict('This issue exceeds the approved or still-needed substitute quantity.');
    const identity=proposalHash([p.recordId,stockTextKey(evidence)]);await unused(env,issue,identity);const changed=await effect(env,p.stockId,day,'delta',change({usable:'-'+q}));
    const layers=await dispatchLayers(env,p.stockId,p.result.substitute.itemCode,p.result.baseUnit,day,q);
    return {stockId:p.stockId,status:'issued',data:{approval:pin(p),quantity:q,effectiveDate:day,evidence},result:{...changed,...layers,identity,originalStockId:l.stockId,fulfilledRequirementId:l.recordId,
      requirement:pin(l),jobId:l.result.jobId,baseQuantity:q,baseUnit:p.result.baseUnit,effectiveDate:day,summary:'Issued '+q+' '+p.result.substitute.itemCode+' to the scheduled job.'}};
  }
}];
