import {id,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {getRecord} from '../../records/repository.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {date,field,history,notFound,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {jobSource} from './p8n.js';
import {expenseCharge,externalAccess,rentalCharge} from './p8cd.js';
import {internalCharge} from './p8cf.js';
import {recovery} from './p8cg.js';
import {payableLine} from './stock-payable-source.js';
import {moneyReview,moneyWrite} from './stock-value-position.js';

export const handoff='prepare_equipment_job_handoff',handoffAccess=[...externalAccess,'cost:read'];
async function handoffs(env:Env,jobId:string,states:string[]){
  const {rows}=await env.c.query('SELECT DISTINCT ON (record_id) record_id,revision,status FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND event#>>'{result,jobId}'=$3 ORDER BY record_id,revision DESC",[env.branchId,handoff,jobId]);
  const events:V[]=[];
  for(const r of rows)if(states.includes(r.status))events.push((await history(env.c,env.branchId,r.record_id)).at(-1)!.event);
  return events;
}
async function remaining(env:Env,jobId:string,cutoff:string,selected?:Set<string>){
  const delivered=new Set((await handoffs(env,jobId,['delivered'])).flatMap(r=>r.result.lines.map((l:V)=>l.source.recordId)));
  const types=[rentalCharge,expenseCharge,internalCharge,recovery];
  const {rows}=await env.c.query('SELECT record_id,operation FROM '+table+
    " WHERE branch_id=$1 AND operation=ANY($2::text[]) AND revision=1 AND event#>>'{result,jobId}'=$3 AND event#>>'{result,effectiveDate}'<=$4 ORDER BY record_id",
    [env.branchId,types,jobId,cutoff]);
  const all:V[]=[];
  for(const r of rows)if(!delivered.has(r.record_id)&&(!selected||selected.has(r.record_id)||r.operation===recovery))
    all.push((await history(env.c,env.branchId,r.record_id)).at(-1)!.event);
  const pairs=new Map(all.filter(e=>e.operation===recovery).map(e=>[e.data.charge.recordId,e]));
  const lines:V[]=[];let external=0n,internal=0n;
  for(const e of all){
    if(e.operation===recovery)continue;
    const r=e.result,paired=e.operation===internalCharge?pairs.get(e.recordId):undefined;
    if(e.operation===internalCharge&&(!paired||paired.data.charge.sha256!==e.sha256))
      return conflict('Pair the equipment charge with its company recovery before handing this job to cost control.');
    const native=e.data.billLine?await payableLine(env,e.data.billLine,'bill','equipment'):null;
    lines.push({kind:e.operation===internalCharge?'internal':e.operation===rentalCharge?'rental':r.expenseType,
      source:pin(e),supplierLine:e.data.billLine??null,recovery:paired?pin(paired):null,equipmentId:r.equipmentId,effectiveDate:r.effectiveDate,
      sourceJobId:native?.jobId??jobId,costCode:native?.line.costCode??'equipment-internal',costCategory:native?.line.category??'equipment',
      externalCents:r.externalCents,internalCents:r.internalCents,varianceCents:r.varianceCents??'0',nativeAPAlreadyRecorded:!!r.nativeAPAlreadyRecorded});
    external+=BigInt(r.externalCents);internal+=BigInt(r.internalCents);
  }
  return {lines,externalCents:String(external),internalCents:String(internal),totalJobCents:String(external+internal),companyNetCents:String(external)};
}
export async function handoffPage(env:Env,jobId:string,after:string|null,limit:number){
  const job=await getRecord(env.c,env.ctx,'jobs',id(jobId));if(job.branchId!==env.branchId)return notFound();
  const {rows}=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND status='delivered' AND event#>>'{result,jobId}'=$3 AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT $5",
    [env.branchId,handoff,jobId,after,limit+1]);
  const items=[];
  for(const r of rows.slice(0,limit)){
    const e=(await history(env.c,env.branchId,r.record_id)).at(-1)!.event;items.push({handoff:pin(e),...e.result});
  }
  return {items,nextAfterId:rows.length>limit?items.at(-1)!.handoff.recordId:null};
}
export const actions:Definition[]=[{
  phase:'P8CH',action:handoff,title:'Prepare equipment costs for job control',access:handoffAccess,actionGrants:[...moneyWrite,'cost:write'],
  fields:[field('jobId','Receiving job','job'),field('cutoff','Costs through','date'),field('evidence','Handoff reconciliation','text')],
  async execute(env,d){
    const job=await jobSource(env,d.jobId),cutoff=date(d.cutoff);
    if((await handoffs(env,job.id,['pending_review'])).length)return conflict('This job already has an equipment handoff awaiting review.');
    const detail=await remaining(env,job.id,cutoff);if(!detail.lines.length)return conflict('No new reviewed equipment costs are available through this date.');
    return {status:'pending_review',data:{jobId:{id:job.id,revision:job.revision},cutoff,evidence:reference(d.evidence)},
      result:{jobId:job.id,jobNumber:job.number,cutoff,...detail,summary:detail.lines.length+' reviewed equipment cost lines for '+job.number+'.'}};
  }
},{
  phase:'P8CH',action:'accept_equipment_job_handoff',title:'Deliver reviewed costs to job control',review:true,access:handoffAccess,actionGrants:[...moneyReview,'cost:review'],
  fields:[operation('proposal','Pending job cost handoff',handoff,'pending_review'),field('review','Job controller reconciliation','text')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.proposal,handoff,'pending_review');
    if(p.actor===env.ctx.subject)return conflict('A second person must reconcile the job handoff.');
    await jobSource(env,p.data.jobId);
    const detail=await remaining(env,p.result.jobId,p.result.cutoff,new Set(p.result.lines.map((l:V)=>l.source.recordId)));
    // Sources arriving after preparation enter the next handoff. Every originally selected pin must still verify.
    const available=new Map(detail.lines.map(l=>[l.source.recordId,l]));
    if(p.result.lines.some((l:V)=>!available.has(l.source.recordId)||proposalHash(l)!==proposalHash(available.get(l.source.recordId))))
      return conflict('An original source has changed since this equipment packet was prepared.');
    return {prior:p,status:'delivered',data:{proposal:pin(p),review:reference(d.review)},result:{...p.result,summary:'Reviewed packet delivered to job '+p.result.jobNumber+'.'}};
  }
},{
  phase:'P8CH',action:'return_equipment_job_handoff',title:'Return an equipment handoff for correction',review:true,access:handoffAccess,actionGrants:[...moneyReview,'cost:review'],
  fields:[operation('proposal','Pending job cost handoff',handoff,'pending_review'),field('reason','Reason for returning the packet','text')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.proposal,handoff,'pending_review');
    return {prior:p,status:'returned',data:{proposal:pin(p),reason:reference(d.reason)},result:{...p.result,summary:'Packet returned for correction.'}};
  }
}];
