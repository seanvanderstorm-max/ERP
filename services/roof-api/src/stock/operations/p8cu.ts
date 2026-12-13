import {bad,date as isoDay,id,sha,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {financeMember} from '../../finance/service.js';
import {costAccess} from '../../job-costs/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {getSection,sectionHistory} from '../../roof-sections/register.js';
import {billingPosition} from '../../service-commercial/position.js';
import {commercialAccess,commercialContext,commercialReadGrants} from '../../service-commercial/records.js';
import {jobFor} from '../../service-tickets/http.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {date,field,history,notFound,operation,pin,reason,table,type Definition,type Env} from './journal.js';
import {handoff,handoffAccess} from './p8ch.js';
import {planAccess} from './p8bt.js';
import {assetEvents} from './p8ci.js';
import {jobSource} from './p8n.js';
import {moneyReview} from './stock-value-position.js';
const inventory='attribute_service_inventory_cost',equipment='attribute_service_equipment_cost',stockHandoff='handoff_inventory_job_cost';
export const profitability='review_service_profitability',serviceProfitAccess=[...new Set([...commercialReadGrants,...handoffAccess,...planAccess,'field:read','completion:read'])];
const header=[field('jobId','Service job','job'),field('ticket','Service ticket and billing position','service_profit_ticket')];
const existing=field('serviceCost','Existing service cost for the same work','service_cost');
export function recordedThrough(value:unknown,now=new Date()){
  const cutoff=isoDay(value);if(cutoff>now.toISOString().slice(0,10))return bad('Select a recorded-through date through today in UTC.');return cutoff;
}
async function service(env:Env,d:V){
  await financeMember(env.c,env.ctx,'finance:review',false);await commercialAccess(env.c,env.ctx);costAccess(env.ctx);
  const job=await jobSource(env,d.jobId),locked=await jobFor(env.c,env.ctx,job.id,true,false,'cost:review');
  if(locked.revision!==job.revision||locked.state==='archived')return conflict('The service job changed. Refresh its ticket before review.');
  exact(d.ticket,['id','positionSha256']);const ticketId=id(d.ticket.id);
  const context=await commercialContext(env.c,job.id,ticketId),current=billingPosition(job.id,ticketId,context.combined,context.metadata);
  if(!sha(d.ticket.positionSha256)||current.report.positionSha256!==d.ticket.positionSha256)return conflict('The service ticket or commercial position changed. Select the current edition.');
  return {job,ticketId,context,current};
}
export function ticketPositionAt(context:Awaited<ReturnType<typeof commercialContext>>,jobId:string,ticketId:string,cutoff:string){
  const field=context.field.filter(e=>e.createdAt.slice(0,10)<=cutoff),head=field.at(-1);
  if(!head)return conflict('The ticket had no retained intake by this cutoff.');
  const commercial=context.events.filter(e=>e.createdAt.slice(0,10)<=cutoff),last=commercial.at(-1);
  return billingPosition(jobId,ticketId,[...field,...commercial],{ticketRevision:head.revision,ticketSha256:head.sha256,revision:last?.revision??0,latestSha256:last?.sha256??null});
}
export async function ticketRoofSourcesAt(env:Env,jobId:string,ticketId:string,cutoff:string){
  const job=await jobFor(env.c,env.ctx,jobId,false);if(job.branch_id!==env.branchId)return notFound();
  const raw=await env.c.query("SELECT DISTINCT e.section_id FROM roof_ops.roof_section_event e JOIN roof_ops.roof_section s ON s.id=e.section_id AND s.branch_id=$2 WHERE e.kind='service_link' AND e.event#>>'{values,ticket}'=$1 ORDER BY e.section_id",[ticketId,env.branchId]),rows=[];
  for(const x of raw.rows){
    const sect=await getSection(env.c,job,x.section_id),events=await sectionHistory(env.c,x.section_id);
    const link=events.find(e=>e.kind==='service_link'&&e.values.ticket===ticketId&&e.createdAt.slice(0,10)<=cutoff);if(!link)continue;
    const version=(await env.c.query("SELECT v.id,v.snapshot,v.snapshot_sha256 FROM roof_ops.cost_version v JOIN roof_ops.cost_record r ON v.record_id=r.id WHERE r.job_id=$1 AND r.branch_id=$2 AND r.kind='variance' AND v.action='accept' AND v.snapshot#>>'{data,asOf}'<=$3 AND (v.created_at AT TIME ZONE 'UTC')::date<=$3::date ORDER BY v.snapshot#>>'{data,asOf}' DESC,v.created_at DESC,v.id DESC LIMIT 1",[sect.originJobId,env.branchId,cutoff])).rows[0];
    if(version&&(proposalHash(version.snapshot)!==version.snapshot_sha256||version.snapshot.jobId!==sect.originJobId||version.snapshot.state!=='accepted'))return conflict('The original installation control could not be verified.');
    rows.push({sectionId:sect.id,name:sect.name,originJobId:sect.originJobId,relationship:link.values.relationship,link:{id:link.id,revision:link.revision,sha256:link.sha256},
      installationControl:version?{id:version.snapshot.id,versionId:version.id,revision:version.snapshot.revision,sha256:version.snapshot_sha256,asOf:version.snapshot.data.asOf,installationCostCents:version.snapshot.packet.calculation.reviewedCandidateCents}:null});
  }
  return rows;
}
export async function ticketAttributions(env:Env,ticketId:string,cutoff:string){
  const rows=[];
  for(const first of await assetEvents(env,[inventory,equipment],'ticketId',ticketId)){
    const current=(await history(env.c,env.branchId,first.recordId)).map(r=>r.event).filter(e=>e.createdAt.slice(0,10)<=cutoff).at(-1);
    if(current?.status==='attributed'&&current.result.effectiveDate<=cutoff)rows.push(current);
  }
  return rows;
}
function attribute(isStock:boolean):Definition{
  const action=isStock?inventory:equipment;
  return {phase:'P8CU',action,title:isStock?'Attribute inventory cost to a service ticket':'Attribute equipment cost to a service ticket',access:serviceProfitAccess,actionGrants:[...moneyReview,'cost:review'],review:true,
    fields:[...header,operation('handoff',isStock?'Reviewed stock cost':'Reviewed equipment cost packet',isStock?stockHandoff:handoff,'delivered'),...(isStock?[]:[field('equipmentLine','Equipment cost line','equipment_cost_line')]),existing,field('evidence','Ticket attribution and overlap review','textarea')],
    async execute(env,d){
      const s=await service(env,d),h=await pinnedOperation(env,d.handoff,isStock?stockHandoff:handoff,'delivered');
      if(h.result.jobId!==s.job.id)return conflict('The cost handoff belongs to another job.');
      let source=pin(h),amount=h.result.amountCents as string,day=h.result.effectiveDate as string,sourceType='inventory',lineKind=h.result.kind,trace:V={value:h.data.source,receipts:h.result.receiptRefs};
      if(!isStock){
        exact(d.equipmentLine,['recordId','revision','sha256']);
        const l=h.result.lines.find((e:V)=>e.source.recordId===d.equipmentLine.recordId&&e.source.revision===d.equipmentLine.revision&&e.source.sha256===d.equipmentLine.sha256);
        if(!l)return conflict('Select a verified line from the selected equipment handoff.');
        source=l.source;amount=String(BigInt(l.externalCents)+BigInt(l.internalCents));day=l.effectiveDate;sourceType='equipment';lineKind=l.kind;
        trace={supplierLine:l.supplierLine,recovery:l.recovery,nativeAPAlreadyRecorded:l.nativeAPAlreadyRecorded};
      }
      const identity=proposalHash([sourceType,source.recordId]),existing=await assetEvents(env,[action],'identity',identity);
      for(const e of existing)if((await history(env.c,env.branchId,e.recordId)).at(-1)!.event.status==='attributed')return conflict('This source is already attributed to a service ticket.');
      const active=await ticketAttributions(env,s.ticketId,'9999-12-31');
      if(isStock&&h.result.kind==='return'){
        const value=await pinnedOperation(env,h.data.source,'value_unused_job_return','valued');
        if(!active.some(e=>e.result.trace?.value?.recordId===value.data.cost.recordId))return conflict('Attribute the original stock issue to this same ticket before its cost return.');
        trace.originalValue=value.data.cost;
      }
      let replacement:null|{id:string;sha256:string;amountCents:string}=null;
      if(d.serviceCost!==null){
        exact(d.serviceCost,['id','sha256']);const prior=s.current.sources.find(e=>e.id===d.serviceCost.id&&e.sha256===d.serviceCost.sha256&&e.categories.includes('actual'));
        if(!prior||!prior.amountCents||BigInt(amount)<=0n)return conflict('Select a current positive native service cost for this same work.');
        if(isStock&&!['part_cost','service_expense','trade_cost'].includes(prior.kind)||!isStock&&!['travel_cost','service_expense','trade_cost'].includes(prior.kind))return conflict('This cost type cannot represent the same material or equipment work.');
        if(active.some(e=>e.result.replaces?.id===prior.id))return conflict('The service cost already has an attribution.');
        replacement={id:prior.id,sha256:prior.sha256,amountCents:prior.amountCents};
      }
      return {status:'attributed',data:{jobId:d.jobId,ticket:d.ticket,handoff:pin(h),...(isStock?{}:{equipmentLine:source}),serviceCost:d.serviceCost,evidence:reason(d.evidence)},result:{identity,jobId:s.job.id,ticketId:s.ticketId,
        sourceType,lineKind,source,trace,replaces:replacement,amountCents:amount,effectiveDate:day,summary:'Attributed '+sourceType+' cost to the selected service ticket.'}};
    }};
}
export const actions:Definition[]=[attribute(true),attribute(false),{
  phase:'P8CU',action:'withdraw_service_attribution',title:'Withdraw an incorrect service cost attribution',access:serviceProfitAccess,review:true,actionGrants:[...moneyReview,'cost:review'],
  fields:[{...field('attribution','Active service cost attribution','operation'),referenceActions:[inventory,equipment],referenceStatuses:['attributed']},field('reason','Independent correction reason','textarea')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const raw=(await history(env.c,env.branchId,id(d.attribution?.recordId))).at(-1)?.event;
    if(!raw)return notFound();if(![inventory,equipment].includes(raw.operation))return conflict('Choose an active service cost attribution.');
    const prior=await pinnedOperation(env,d.attribution,raw.operation,'attributed');if(prior.actor===env.ctx.subject)return conflict('A different controller must authorize the correction.');
    const active=await ticketAttributions(env,prior.result.ticketId,'9999-12-31');
    if(active.some(e=>e.result.trace?.originalValue?.recordId&&e.result.trace.originalValue.recordId===prior.result.trace?.value?.recordId))return conflict('Withdraw related stock returns before withdrawing their original issue.');
    return {prior,status:'withdrawn',data:{attribution:pin(prior),reason:reason(d.reason)},result:{...prior.result,summary:'Withdrew this service cost attribution for independent correction.'}};
  }
},{
  phase:'P8CU',action:profitability,title:'Review service and warranty profitability',access:serviceProfitAccess,review:true,actionGrants:[...moneyReview,'cost:review'],fields:[...header,field('cutoff','Recorded through date (UTC)','date'),field('review','Profitability review evidence','textarea')],
  async execute(env,d){
    const s=await service(env,d),cutoff=recordedThrough(d.cutoff),r=ticketPositionAt(s.context,s.job.id,s.ticketId,cutoff),used=await ticketAttributions(env,s.ticketId,cutoff);
    const covered=new Set(used.flatMap(e=>e.result.replaces?[e.result.replaces.id]:[]));
    let serviceCost=0n,warehouseCost=0n,equipmentCost=0n;const rows:V[]=[];
    for(const x of r.sources.filter(e=>e.categories.includes('actual'))){const matched=covered.has(x.id);serviceCost+=matched?0n:BigInt(x.amountCents!);
      rows.push({type:'service',description:x.title,source:{id:x.id,revision:x.revision,sha256:x.sha256},amountCents:x.amountCents,countedCents:matched?'0':x.amountCents,reason:matched?'Covered by sourced handoff':'Native service cost'});}
    for(const e of used){const n=BigInt(e.result.amountCents);if(e.result.sourceType==='inventory')warehouseCost+=n;else equipmentCost+=n;
      rows.push({type:e.result.sourceType,description:e.result.lineKind,source:e.result.source,attribution:pin(e),handoff:e.data.handoff,amountCents:String(n),countedCents:String(n),reason:'Reviewed ticket share',trace:e.result.trace,replaces:e.result.replaces});}
    const actual=serviceCost+warehouseCost+equipmentCost,revenue=BigInt(r.report.totals.observedNetCents),sections=await ticketRoofSourcesAt(env,s.job.id,s.ticketId,cutoff);
    return {status:'reviewed',data:{jobId:d.jobId,ticket:d.ticket,cutoff,review:reason(d.review)},result:{cutoff,scopeBranchId:env.branchId,currency:'USD',jobId:s.job.id,jobNumber:s.job.number,ticketId:s.ticketId,
      nativePosition:r.report.positionSha256,nativeActualCents:r.report.totals.actualCents,countedServiceCents:String(serviceCost),inventoryCents:String(warehouseCost),equipmentCents:String(equipmentCost),
      observedInvoiceCents:r.report.totals.observedInvoiceCents,observedCreditCents:r.report.totals.observedCreditCents,observedRevenueCents:String(revenue),actualCents:String(actual),marginCents:String(revenue-actual),
      callbackCostCents:sections.some(x=>x.relationship==='Warranty')?String(actual):null,roofSections:sections,rows,nativeEvidence:r.sources.filter(e=>e.categories.some(k=>['actual','invoice','credit'].includes(k))),
      summary:'Reviewed '+s.job.number+' service costs and observed revenue through '+cutoff+'.'}};
  }
}];
