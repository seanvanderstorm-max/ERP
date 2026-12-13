import {wording,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability,commitments} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {jobSource} from './p8n.js';
export const reserve='reserve_job_stock',jobAccess=['jobs:read'];
export const due=(v:unknown)=>{const s=wording(v,10,'a valid due date');if(!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)return conflict('Choose a valid reservation due date.');return s;};
export async function children(env:Env,key:string,id:string,actions:string[],cutoff='9999-12-31'){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+' WHERE branch_id=$1 AND event->>\'action\'=ANY($2::text[]) AND event#>>ARRAY[\'data\',$3::text,\'recordId\']=$4 '+
    "AND event#>>'{result,effectiveDate}'<=$5 ORDER BY entry_sequence",[env.branchId,actions,key,id,cutoff])).rows;
  const out:V[]=[];for(const row of rows)out.push((await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event);
  return out;
}
export async function reservedState(env:Env,record:V,day='9999-12-31'){
  const edits=(await history(env.c,env.branchId,record.recordId)).map(r=>r.event).filter(e=>e.result.effectiveDate<=day),head=edits.at(-1);
  if(!head)return null;
  const picks=await children(env,'reservation',record.recordId,['pick_reserved_stock','pick_from_bin','record_short_pick'],day);
  const picked=picks.reduce((n,e)=>n+scaled(e.result.pickedQuantity),0n),authorized=scaled(head.result.authorizedQuantity);
  return {head,picks,picked:decimal(picked),remaining:decimal(authorized-picked)};
}
export async function ensureCommitmentDate(env:Env,stockId:string,day:string){
  const entries=await commitments(env,stockId,'9999-12-31');
  if(entries.some(e=>e.result.commitmentChange!=='0'&&e.result.effectiveDate>day))return conflict('A newer commitment exists. Use its date or later.');
}
export const reserveAction:Definition={
  phase:'P8V',action:reserve,title:'Reserve usable stock for a job',access:jobAccess,fields:[operation('opening','Stock bin','establish_opening_stock','opened'),
    field('jobId','Job','job'),field('quantity','Reservation quantity','decimal'),field('demandReference','Job demand reference','text'),
    field('effectiveDate','Reservation date','date'),field('dueDate','Required by','date')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),job=await jobSource(env,d.jobId),q=positiveAmount(d.quantity),
      ref=reference(d.demandReference),day=date(d.effectiveDate),dueDate=due(d.dueDate);
    if(dueDate<day)return conflict('The required date must be on or after the reservation.');
    const identity=proposalHash([job.id,o.stockId,stockTextKey(ref)]);await unused(env,reserve,identity);await ensureCommitmentDate(env,o.stockId,day);
    const a=await availability(env,o.stockId,day),events=await commitments(env,o.stockId,day),key=proposalHash([o.stockId,stockTextKey(ref)]);
    // A prior external commitment becomes part of this job reservation, rather than a second demand on the same stock.
    const evidenced=events.filter(e=>e.result.evidenceKey===key).reduce((n,e)=>n+scaled(e.result.commitmentChange),0n)-
      events.filter(e=>e.result.externalKey===key).reduce((n,e)=>n+scaled(e.result.externalCovered),0n);
    const covered=evidenced<=0n?0n:evidenced<scaled(q)?evidenced:scaled(q),extra=scaled(q)-covered;
    if(extra>scaled(a.available))return conflict('This reservation exceeds uncommitted usable stock.');
    return {stockId:o.stockId,status:'reserved',data:{opening:pin(o),jobId:{id:job.id,revision:job.revision},quantity:q,demandReference:ref,effectiveDate:day,dueDate},
      result:{identity,externalKey:key,externalCovered:decimal(covered),commitmentChange:decimal(extra),authorizedQuantity:q,baseQuantity:q,baseUnit:o.result.baseUnit,
        available:decimal(scaled(a.available)-extra),effectiveDate:day,dueDate,jobId:job.id,jobNumber:job.number,stock:o.result.stock,summary:'Reserved '+q+' '+o.result.baseUnit+' for '+job.number+'.'}};
  }
};
