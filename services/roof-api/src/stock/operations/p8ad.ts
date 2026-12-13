import {id} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,notFound,operation,pin,reference,type Definition} from './journal.js';
import {children,jobAccess} from './reservations.js';
const action='return_unused_job_stock';
export const actions:Definition[]=[{
  phase:'P8AD',action,title:'Return unused material from a job',access:jobAccess,fields:[{...operation('issue','Original job issue','issue_picked_stock','issued'),referenceActions:['issue_picked_stock','replay_field_scan']},
    field('quantity','Undamaged return quantity','decimal'),field('effectiveDate','Job return date','date'),field('evidence','Return inspection reference','text')],
  async execute(env,d){
    const raw=(await history(env.c,env.branchId,id(d.issue?.recordId))).at(-1)?.event;if(!raw)return notFound();
    if(!['issue_picked_stock','replay_field_scan'].includes(raw.operation))return conflict('Select a job issue.');
    const i=await pinnedOperation(env,d.issue,raw.operation,'issued'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    const previous=await children(env,'issue',i.recordId,[action]),left=scaled(i.result.baseQuantity)-previous.reduce((n,e)=>n+scaled(e.result.baseQuantity),0n)-scaled(q);
    if(left<0n||day<i.result.effectiveDate)return conflict('This return exceeds outstanding issued material or precedes the job issue.');
    const identity=proposalHash([i.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,i.stockId,day,'delta',change({usable:q})),layerChanges=[];let unassigned=scaled(q);
    for(const issued of i.result.layerChanges){
      const restored=previous.flatMap(e=>e.result.layerChanges).filter(c=>c.receiptId===issued.receiptId).reduce((n,e)=>n+scaled(e.quantity),0n);
      const free=-scaled(issued.quantity)-restored,take=free<unassigned?free:unassigned;
      if(take>0n){layerChanges.push({receiptId:issued.receiptId,stockId:i.stockId,quantity:decimal(take)});unassigned-=take;}
    }
    return {stockId:i.stockId,status:'returned',data:{issue:pin(i),quantity:q,effectiveDate:day,evidence},result:{...applied,identity,jobId:i.result.jobId,costCode:i.result.costCode,layerChanges,
      remainingOnJob:decimal(left),baseQuantity:q,baseUnit:i.result.baseUnit,effectiveDate:day,summary:'Returned '+q+' '+i.result.baseUnit+' to stock. '+decimal(left)+' remain on the job.'}};
  }
}];
