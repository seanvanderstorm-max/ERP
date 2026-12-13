import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {controlHistory,controlPin,controlVisible,type ControlReceipt} from './external-controls.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export const itemTable='roof_ops.wip_reconciling_item_event';
export const itemPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/reconciling-items/'+e.itemId+'/revisions/'+e.revision});
const ledger=(c:V)=>proposalHash([payeeKey(c.control.sourceSystem),payeeKey(c.control.accountReference)]);
const sourcePin=(c:V)=>({...controlPin(c),cutoff:c.cutoff});
const assigned=(p:V)=>({owner:p.owner,dueDate:p.dueDate,evidenceRequest:p.evidenceRequest});
export const itemProjection=(e:V)=>({itemId:e.itemId,originCutoff:e.originCutoff,date:e.date,status:e.status,control:e.control,differenceCents:e.differenceCents,...assigned(e),disposition:e.disposition,event:itemPin(e)});
function input(p:V):V{
  const h=headPin(p),keys=['action','expectedRevision','expectedSha256','date','reason'],date=sourceDay(p.date),reason=sourceParagraph(p.reason,1000,'the assignment or disposition basis');
  if(p.action==='resolve_reconciling_item'){
    exact(p,[...keys,'kind','evidence']);if(!['reconciled','accepted_difference','superseded'].includes(p.kind))return bad('Choose the documented disposition.');
    return {action:p.action,...h,date,reason,kind:p.kind,evidence:evidence(p.evidence)};
  }
  const opens=p.action==='open_reconciling_item';
  exact(p,[...keys,'owner','dueDate','evidenceRequest',...(opens?['cutoff','controlRevision','controlSha256']:[])]);
  const fields={action:p.action,...h,date,reason,owner:wording(p.owner,160,'the accountable person or desk'),dueDate:sourceDay(p.dueDate),evidenceRequest:sourceParagraph(p.evidenceRequest,1000,'the requested evidence')};
  if(!opens){if(p.action!=='assign_reconciling_item')return bad('Choose an assignment or supported disposition.');return fields;}
  const cutoff=sourceDay(p.cutoff);
  if(h.expectedRevision!==0||h.expectedSha256!==null||!positive(p.controlRevision)||!sha(p.controlSha256)||date<cutoff)return bad('Open the item on or after the original verified control cutoff.');
  return {...fields,cutoff,controlRevision:p.controlRevision,controlSha256:p.controlSha256};
}
export type ItemReceipt={event:V;source:ControlReceipt;requestKey:string;requestSha256:string};
export const itemVisible=(now:RequestContext,r:ItemReceipt)=>controlVisible(now,r.source)&&(r.event.disposition?.evidence.kind!=='job_document'||now.grants.includes('documents:read'));
export async function itemHistory(c:PoolClient,job:V,itemId:string,through?:number){
  const rows=(await c.query('SELECT *,origin_cutoff::text AS origin,effective_date::text AS day FROM '+itemTable+' WHERE job_id=$1 AND item_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,itemId,through??null])).rows;
  const out:ItemReceipt[]=[];let source:ControlReceipt|undefined;
  for(const r of rows){
    const e=r.event,last=out.at(-1)?.event;
    if(!e||e.id!==r.id||e.itemId!==itemId||r.item_id!==itemId||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.originCutoff!==r.origin||e.date!==r.day||e.date<e.originCutoff||e.revision!==r.revision||e.revision!==(last?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(last?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.disposition?.evidence.versionId??null)!==r.document_version_id||last&&(last.status!=='open'||last.date>e.date))return workpaperCorrupt();
    if(!source)source=(await controlHistory(c,job,e.originCutoff,r.control_revision)).at(-1);
    if(!source||source.event.decision!=='accept'||source.event.amounts.differenceCents==='0'||source.event.sha256!==r.control_sha256||source.event.revision!==r.control_revision||
      proposalHash(sourcePin(source.event))!==proposalHash(e.control)||ledger(source.event)!==r.ledger_key||source.event.amounts.differenceCents!==e.differenceCents)return workpaperCorrupt();
    const base={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,date:e.date,reason:e.reason};
    let cmd:V;
    if(e.action==='open_reconciling_item'){
      if(last||e.id!==itemId||e.disposition!==null||e.status!=='open')return workpaperCorrupt();
      cmd=input({...base,cutoff:e.originCutoff,controlRevision:r.control_revision,controlSha256:r.control_sha256,...assigned(e)});
    }else if(e.action==='assign_reconciling_item'){
      if(!last||e.disposition!==null||e.status!=='open'||proposalHash(assigned(last))===proposalHash(assigned(e)))return workpaperCorrupt();cmd=input({...base,...assigned(e)});
    }else{
      if(!last||e.status!=='resolved'||!e.disposition||e.disposition.date!==e.date||e.disposition.reason!==e.reason||proposalHash(assigned(last))!==proposalHash(assigned(e)))return workpaperCorrupt();
      cmd=input({...base,kind:e.disposition.kind,evidence:e.disposition.evidence});await verifyPrivateEvidence(c,job.id,e.disposition.evidence,false);
    }
    if(proposalHash({jobId:job.id,itemId:last?itemId:null,...cmd})!==r.request_sha256)return workpaperCorrupt();
    out.push({event:{...e,sha256:r.event_sha256},source,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return out;
}
async function priorCases(c:PoolClient,job:V,source:ControlReceipt){
  const {rows}=await c.query('SELECT DISTINCT ON(item_id) item_id,revision FROM '+itemTable+' WHERE job_id=$1 AND ledger_key=$2 ORDER BY item_id,revision DESC',[job.id,ledger(source.event)]);
  const out:ItemReceipt[]=[];for(const row of rows)out.push((await itemHistory(c,job,row.item_id,row.revision)).at(-1)??workpaperCorrupt());return out;
}
export async function itemsAt(c:PoolClient,job:V,cutoff:string,status='all',afterId:string|null=null,limit?:number){
  const {rows}=await c.query('SELECT item_id,revision FROM (SELECT DISTINCT ON(item_id) item_id,revision,event FROM '+itemTable+
    ' WHERE job_id=$1 AND effective_date<=$2 AND ($3::uuid IS NULL OR item_id>$3) ORDER BY item_id,revision DESC) dated WHERE ($4=\'all\' OR event->>\'status\'=$4) ORDER BY item_id LIMIT $5',
    [job.id,cutoff,afterId,status,limit??null]);
  const found:ItemReceipt[]=[];for(const r of rows)found.push((await itemHistory(c,job,r.item_id,r.revision)).at(-1)??workpaperCorrupt());return found;
}
export async function itemPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT x.job_id,x.item_id,j.branch_id,j.customer_id FROM '+itemTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.revision=1 AND x.branch_id=ANY($1::uuid[]) ORDER BY x.job_id,x.item_id',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await itemHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.item_id))
    out.push(itemVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:{id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerReconcilingItems(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const I='/v1/jobs/:jobId/wip-workpaper/reconciling-items',opts={preHandler:guard};
  for(const suffix of ['','/:itemId','/:itemId/revisions/:revision'])app.get(I+suffix,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V,jobId=id(p.jobId),ctx=context(req);exact(q,suffix?[]:['cutoff','status','afterId','limit'],suffix?[]:['cutoff']);
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      if(suffix){
        const rev=p.revision===undefined?undefined:workpaperRevision(p.revision),r=(await itemHistory(c,job,id(p.itemId),rev)).at(-1);
        if(!r||rev!==undefined&&r.event.revision!==rev)return workpaperMissing();if(!itemVisible(now,r))return {item:null,event:null,restricted:true};
        if(rev!==undefined)return {event:r.event};const open=r.event.status==='open'&&job.state!=='archived';
        return {item:itemProjection(r.event),latest:r.event,canAssign:open&&now.grants.includes('finance:write'),canResolve:open&&now.grants.includes('finance:review'),financialEffect:'none'};
      }
      const cutoff=accountingCutoff(q.cutoff),status=q.status??'open',limit=pageLimit(q.limit);
      if(!['all','open','resolved'].includes(status))return bad('Select open, resolved, or all reconciling items.');
      let cursor=q.afterId===undefined?null:id(q.afterId);const visible:V[]=[];
      while(visible.length<=limit){
        const batch=await itemsAt(c,job,cutoff,status,cursor,limit+1);
        for(const r of batch)if(itemVisible(now,r))visible.push(itemProjection(r.event));
        if(batch.length<limit+1)break;cursor=batch.at(-1)!.event.itemId;
      }
      const current=(await controlHistory(c,job,cutoff)).filter(r=>r.event.decision==='accept').at(-1),usable=current&&controlVisible(now,current)?current:null;
      const prior=usable?await priorCases(c,job,usable):[],canOpen=!!usable&&usable.event.amounts.differenceCents!=='0'&&!prior.some(r=>r.event.status==='open'||r.event.control.sha256===usable.event.sha256);
      return {jobId,cutoff,items:visible.slice(0,limit),nextAfterId:visible.length>limit?visible[limit-1]!.itemId:null,control:usable?sourcePin(usable.event):null,differenceCents:usable?.event.amounts.differenceCents??null,
        canOpen:canOpen&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(s);
  });
  for(const suffix of ['','/:itemId'])app.post(I+suffix,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),itemId=p.itemId?id(p.itemId):null,ctx=context(req),cmd=input(req.body as V),key=requestKey(req),hash=proposalHash({jobId,itemId,...cmd});
    if((cmd.action==='open_reconciling_item')!==!itemId)return bad('Choose the register for an opening or its exact case for an update.');
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='resolve_reconciling_item'?'finance:review':'finance:write',job.branchId);
      const old=(await c.query('SELECT id,revision,item_id,request_sha256 FROM '+itemTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){if(old.request_sha256!==hash)return workpaperConflict('This key belongs to another reconciling item or action.');const r=(await itemHistory(c,job,old.item_id,old.revision)).at(-1)??workpaperCorrupt();
        return itemVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      const last=itemId?(await itemHistory(c,job,itemId)).at(-1):undefined;if(itemId&&!last)return workpaperMissing();
      if(job.state==='archived'||last&&(!itemVisible(now,last)||last.event.status!=='open')||(last?.event.revision??0)!==cmd.expectedRevision||(last?.event.sha256??null)!==cmd.expectedSha256)
        return workpaperConflict('Refresh the active job and open reconciling item before changing it.');
      if(cmd.date>workpaperToday()||last&&cmd.date<last.event.date)return bad('Use the actual effective date in chronological order through today.');
      let src:ControlReceipt,owner:V,disposition=null;
      if(!last){
        const current=(await controlHistory(c,job,cmd.cutoff)).filter(r=>r.event.decision==='accept').at(-1);
        if(!current||!controlVisible(now,current)||current.event.revision!==cmd.controlRevision||current.event.sha256!==cmd.controlSha256||current.event.amounts.differenceCents==='0')return workpaperConflict('Select the current accepted control with a nonzero difference.');
        const previous=await priorCases(c,job,current);
        if(previous.some(r=>r.event.status==='open'||r.event.control.sha256===current.event.sha256||r.event.date>cmd.date))return workpaperConflict('An existing case covers this ledger difference or its disposition follows the selected effective date.');
        src=current;owner=assigned(cmd);
      }else{
        src=last.source;owner=assigned(last.event);
        if(cmd.action==='assign_reconciling_item'){if(proposalHash(owner)===proposalHash(assigned(cmd)))return workpaperConflict('Change the owner, due date, or requested evidence.');owner=assigned(cmd);}
        else{if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);disposition={kind:cmd.kind,date:cmd.date,reason:cmd.reason,evidence:cmd.evidence};}
      }
      const eid=randomUUID(),e={id:eid,itemId:itemId??eid,jobId,branchId:job.branchId,customerId:job.customerId,originCutoff:src.event.cutoff,date:cmd.date,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,control:sourcePin(src.event),differenceCents:src.event.amounts.differenceCents,...owner,status:disposition?'resolved':'open',disposition,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+itemTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,item_id,id,revision,previous_revision,previous_sha256,actor,document_version_id,ledger_key,origin_cutoff,effective_date,control_revision,control_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.itemId,e.id,e.revision,last?.event.revision??null,e.previousSha256,now.subject,disposition?.evidence.versionId??null,ledger(src.event),e.originCutoff,e.date,src.event.revision,src.event.sha256,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(s.replayed?200:201).header('Cache-Control','private, no-store').send(s);
  });
}
