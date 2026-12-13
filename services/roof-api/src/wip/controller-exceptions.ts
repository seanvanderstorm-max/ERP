import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,wording,type V} from '../claims/amendment-base.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {payeeKey} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {ceilingHistory,ceilingPin,ceilingVisible,currentCeilingBasis} from './ceiling-journal.js';
import {closeHistory,closePin,closeState,closeTable,closeVisible} from './cutoff-closes.js';
import {controlHistory,controlPin,controlTable,controlVisible} from './external-controls.js';
import {forecastAccess,forecastHistory,forecastPin,forecastTable} from './forecast-basis.js';
import {assessForecastBasis} from './forecast-cost-basis.js';
import {latestLossPosition,lossHistory,lossItems,lossPin,lossTable,lossVisible} from './loss-review-journal.js';
import {accountingCutoff} from './policy-assignments.js';
import {itemPin,itemsAt,itemTable,itemVisible} from './reconciling-items.js';
import {policyBranch} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

const kinds=['reconciling_item','control_difference','forecast_loss','cost_basis','completion_ceiling','cutoff_close'];
const sameLedger=(a:V,b:V)=>payeeKey(a.control.sourceSystem)===payeeKey(b.control.sourceSystem)&&payeeKey(a.control.accountReference)===payeeKey(b.control.accountReference);
function entry(job:V,cutoff:string,kind:string,identity:string,fields:V):V{
  return {key:proposalHash([job.id,kind,identity]),kind,status:'open',jobId:job.id,jobName:job.name,jobNumber:job.number,cutoff,originCutoff:cutoff,owner:null,dueDate:null,amountCents:null,...fields};
}
async function controlRows(c:PoolClient,now:RequestContext,job:V,cutoff:string,kind:string){
  const rows:V[]=[],items=await itemsAt(c,job,cutoff),root='/v1/jobs/'+job.id+'/wip-workpaper';
  if(kind!=='control_difference')for(const item of items){
    if(!itemVisible(now,item))continue;const e=item.event;rows.push(entry(job,cutoff,'reconciling_item',e.itemId,
      {originCutoff:e.originCutoff,owner:e.owner,dueDate:e.dueDate,amountCents:e.differenceCents,status:e.status,decision:e.disposition?e.disposition.reason:e.evidenceRequest,source:itemPin(e),apiPath:root+'/reconciling-items/'+e.itemId}));
  }
  if(kind==='reconciling_item')return rows;
  const control=(await controlHistory(c,job,cutoff)).filter(r=>r.event.decision==='accept').at(-1);
  if(control&&controlVisible(now,control)&&control.event.amounts.differenceCents!=='0'&&!items.some(i=>i.event.control.sha256===control.event.sha256||i.event.status==='open'&&sameLedger(i.source.event,control.event))){
    const e=control.event;rows.push(entry(job,cutoff,'control_difference',e.id,{amountCents:e.amounts.differenceCents,decision:'Assign this external control difference and request the supporting evidence.',source:controlPin(e),apiPath:root+'/positions/'+cutoff+'/control'}));
  }return rows;
}
async function lossRows(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const out:V[]=[],dated=(await c.query('SELECT DISTINCT cutoff::text AS day FROM '+lossTable+' WHERE job_id=$1 AND cutoff<=$2 ORDER BY day',[job.id,cutoff])).rows;
  let currentPairs:string[]=[];
  for(const d of dated){
    const h=await lossHistory(c,job,d.day),items=lossItems(h.filter(r=>r.event.routedDate<=cutoff&&(!r.event.reviewDate||r.event.reviewDate<=cutoff)));
    if(d.day===cutoff)currentPairs=items.map(i=>i.routing.event.position.price.sha256+i.routing.event.position.forecast.sha256);
    for(const item of items){const r=item.review??item.routing;if(!lossVisible(now,r))continue;const e=r.event;
      out.push(entry(job,cutoff,'forecast_loss',e.lossId,{originCutoff:e.cutoff,status:item.review?'resolved':'open',owner:e.owner,dueDate:e.dueDate,amountCents:e.exposureCents,
        decision:item.review?e.reason:'Independently review the forecast loss and record the treatment.',source:lossPin(e),apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/loss-reviews/'+e.cutoff}));
    }
  }
  const v=(await latestLossPosition(c,now,job,cutoff)).candidate;
  if(v&&BigInt(v.exposureCents)>0n&&!currentPairs.includes(v.price.sha256+v.forecast.sha256))out.push(entry(job,cutoff,'forecast_loss',v.forecast.sha256,
    {amountCents:v.exposureCents,decision:'Route the loss identified by the current signed price and gross forecast.',source:v.forecast,apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/loss-reviews/'+cutoff}));
  return out;
}
async function forecastRows(c:PoolClient,now:RequestContext,job:V,cutoff:string,kind:string){
  const h=await forecastHistory(c,job,cutoff),last=h.at(-1),out:V[]=[];
  if(!last||!forecastAccess(now,last).visible)return out;
  const current=assessForecastBasis(last),visible=h.filter(r=>forecastAccess(now,r).visible),source=forecastPin(last.event),currentErrors=current.exceptions.filter(x=>x.code!=='method_not_cost_to_cost'),
    old=visible.slice(0,-1).map(assessForecastBasis),oldErrors=new Set(old.flatMap(r=>r.exceptions.filter(e=>e.code!=='method_not_cost_to_cost').map(e=>e.code)));
  if(kind!=='completion_ceiling'){
    for(const e of currentErrors)out.push(entry(job,cutoff,'cost_basis',cutoff+e.code,{amountCents:e.amountCents,decision:e.message,source,apiPath:source.apiPath+'/cost-basis'}));
    for(const code of oldErrors)if(!currentErrors.some(e=>e.code===code))out.push(entry(job,cutoff,'cost_basis',cutoff+code,{status:'resolved',decision:'The current forecast corrected the earlier '+code.replaceAll('_',' ')+' exception.',source,apiPath:source.apiPath+'/cost-basis'}));
  }
  if(kind==='cost_basis')return out;
  const basis=await currentCeilingBasis(c,now,job,cutoff),candidates=await ceilingHistory(c,job,cutoff),v=basis.candidate,route='/v1/jobs/'+job.id+'/wip-workpaper/measurements/'+cutoff+'/completion-ceiling';
  if(v){
    const review=candidates.filter(r=>r.event.data.sha256===v.sha256).at(-1);if(review&&!ceilingVisible(now,review))return out;
    const e=review?.event;out.push(entry(job,cutoff,'completion_ceiling',cutoff,{status:e?.decision==='apply_contract_ceiling'?'resolved':'open',amountCents:v.excessActualCents,
      decision:e?e.reason:'Review the eligible cost above the forecast and decide the completion ceiling.',source:e?ceilingPin(e):source,apiPath:route}));
  }else if(basis.candidateState==='within_ceiling'&&(old.some(a=>a.canMeasure&&BigInt(a.eligibleActualCents)>BigInt(a.eligibleForecastCents))||candidates.some(r=>ceilingVisible(now,r))))
    out.push(entry(job,cutoff,'completion_ceiling',cutoff,{status:'resolved',amountCents:'0',decision:'The current reviewed forecast brings eligible cost within its completion ceiling.',source,apiPath:route}));
  return out;
}
async function closeRows(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const v=closeState(await closeHistory(c,job,cutoff)),r=v.pending??v.last;if(!r||!closeVisible(now,r))return [];
  const e=r.event,description=v.status==='frozen'?'The controller independently accepted this cutoff.':v.status==='reopened'?'Prepare and independently approve corrected cutoff evidence.':
    v.status==='reopen_pending'?'Independently decide the requested reopening.':v.status==='close_pending'?'Independently review the proposed cutoff close.':'Address the returned close and prepare its correction.';
  return [entry(job,cutoff,'cutoff_close',cutoff,{status:v.status==='frozen'?'resolved':'open',amountCents:e.candidate.figures.positionCents,decision:description,source:closePin(e),apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/positions/'+cutoff+'/close'})];
}
export function registerControllerExceptions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/wip-controller-exceptions',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V,branchId=id((req.params as V).branchId),ctx=context(req);exact(q,['cutoff','owner','status','kind','unassigned','afterKey','limit'],['cutoff']);
    const cutoff=accountingCutoff(q.cutoff),owner=q.owner===undefined?null:payeeKey(wording(q.owner,160,'the owner to find')),status=q.status??'open',kind=q.kind??'all',limit=pageLimit(q.limit),unassigned=q.unassigned==='true';
    if(!['all','open','resolved'].includes(status)||!['all',...kinds].includes(kind)||q.unassigned!==undefined&&!['false','true'].includes(q.unassigned)||owner&&unassigned)return bad('Choose a supported exception kind, status, and owner filter.');
    const filter=proposalHash({branchId,cutoff,owner,status,kind,unassigned});let afterId:string|null=null,afterKey:string|null=null;
    if(q.afterKey!==undefined){if(typeof q.afterKey!=='string')return bad('Use the continuation cursor for these filters.');const segments=q.afterKey.split('.');
      if(segments.length!==3||!sha(segments[1])||segments[2]!==filter)return bad('Use the continuation cursor for these filters.');afterId=id(segments[0]);afterKey=segments[1]!;}
    const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branchId);requireGrant(now,'contracts:read',branchId);const out:V[]=[];
      let cursor=afterId,inclusive=!!cursor;
      while(out.length<=limit){
        const jobs=(await c.query('SELECT job_id FROM (SELECT job_id FROM '+itemTable+' WHERE branch_id=$1 AND effective_date<=$2 UNION SELECT job_id FROM '+controlTable+' WHERE branch_id=$1 AND cutoff=$2 UNION SELECT job_id FROM '+
          lossTable+' WHERE branch_id=$1 AND cutoff<=$2 UNION SELECT job_id FROM '+forecastTable+' WHERE branch_id=$1 AND cutoff=$2 UNION SELECT job_id FROM '+closeTable+' WHERE branch_id=$1 AND cutoff=$2) candidates WHERE ($3::uuid IS NULL OR job_id>$3 OR ($4 AND job_id=$3)) ORDER BY job_id LIMIT 24',
          [branchId,cutoff,cursor,inclusive])).rows;
        for(const j of jobs){
          const {job}=await signedJobAccess(c,now,j.job_id);const rows:V[]=[];
          if(['all','reconciling_item','control_difference'].includes(kind))rows.push(...await controlRows(c,now,job,cutoff,kind));
          if(kind==='all'||kind==='forecast_loss')rows.push(...await lossRows(c,now,job,cutoff));
          if(['all','completion_ceiling','cost_basis'].includes(kind))rows.push(...await forecastRows(c,now,job,cutoff,kind));
          if(kind==='all'||kind==='cutoff_close')rows.push(...await closeRows(c,now,job,cutoff));
          for(const r of rows.sort((a,b)=>a.key.localeCompare(b.key))){
            if(j.job_id===afterId&&afterKey&&r.key<=afterKey||status!=='all'&&status!==r.status||owner&&!payeeKey(r.owner??'').includes(owner)||unassigned&&r.owner!==null)continue;
            out.push(r);if(out.length>limit)break;
          }if(out.length>limit)break;
        }
        if(jobs.length<24||out.length>limit)break;cursor=jobs.at(-1)!.job_id;inclusive=false;
      }
      const end=out[limit-1];return {branchId,cutoff,items:out.slice(0,limit),nextAfterKey:out.length>limit&&end?[end.jobId,end.key,filter].join('.'):null,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
