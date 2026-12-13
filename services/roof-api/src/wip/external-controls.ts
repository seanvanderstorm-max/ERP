import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {positionHistory,positionPin,positionVisible,type PositionReceipt} from './contract-positions.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export const controlTable='roof_ops.wip_external_control_event';
export const controlPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/positions/'+e.cutoff+'/control/revisions/'+e.revision});
const fields=['sourceSystem','accountReference','reportReference','throughDate','reportDate','currency','signConvention','externalCents','evidence'];
const terms=(cmd:V)=>Object.fromEntries(fields.map(k=>[k,cmd[k]]));
function input(p:V,cutoff:string):V{
  const h=headPin(p),common=['action','expectedRevision','expectedSha256','reason'],reason=sourceParagraph(p.reason,1000,'the source or review basis');
  if(p.action==='review_external_control'){
    exact(p,[...common,'targetId','targetSha256','decision']);if(!sha(p.targetSha256)||!['accept','return'].includes(p.decision))return bad('Select an independent decision on the reported control.');
    return {action:p.action,...h,targetId:id(p.targetId),targetSha256:p.targetSha256,decision:p.decision,reason};
  }
  exact(p,[...common,'positionRevision','positionSha256',...fields]);
  if(p.action!=='record_external_control'||!positive(p.positionRevision)||!sha(p.positionSha256)||p.currency!=='USD'||!['underbilling_positive','overbilling_positive'].includes(p.signConvention)||
    typeof p.externalCents!=='string'||!/^(0|-?[1-9]\d{0,19})$/.test(p.externalCents))return bad('Identify the accepted USD job position and enter the signed external control in whole cents.');
  const throughDate=sourceDay(p.throughDate),reportDate=sourceDay(p.reportDate);
  if(throughDate!==cutoff||reportDate<throughDate)return bad('Use the same reporting cutoff and the actual date the external report was issued.');
  return {action:p.action,...h,positionRevision:p.positionRevision,positionSha256:p.positionSha256,sourceSystem:wording(p.sourceSystem,100,'the accounting system'),accountReference:wording(p.accountReference,160,'the accounting company and control account'),
    reportReference:wording(p.reportReference,200,'the dated job-level control report'),currency:p.currency,throughDate,reportDate,signConvention:p.signConvention,externalCents:p.externalCents,evidence:evidence(p.evidence),reason};
}
function amounts(position:V,control:V){
  const roofUs=BigInt(position.candidate.amounts.positionCents),raw=BigInt(control.externalCents),normalized=control.signConvention==='overbilling_positive'?-raw:raw;
  return {roofUsPositionCents:String(roofUs),normalizedExternalCents:String(normalized),differenceCents:String(roofUs-normalized)};
}
export type ControlReceipt={event:V;position:PositionReceipt;requestKey:string;requestSha256:string};
export const controlVisible=(now:RequestContext,r:ControlReceipt)=>positionVisible(now,r.position)&&(r.event.control.evidence.kind!=='job_document'||now.grants.includes('documents:read'));
export async function controlHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+controlTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const out:ControlReceipt[]=[],positions=new Map<string,PositionReceipt>();
  for(const r of rows){
    const e=r.event,last=out.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||e.cutoff!==cutoff||r.day!==cutoff||
      e.revision!==r.revision||e.revision!==(last?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(last?.sha256??null)||e.actor!==r.actor||
      e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.control.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    let pos=positions.get(r.position_sha256);if(!pos){
      const found=(await positionHistory(c,job,cutoff,r.position_revision)).at(-1);
      if(!found||found.event.sha256!==r.position_sha256||found.event.decision!=='accept')return workpaperCorrupt();pos=found;positions.set(pos.event.sha256,pos);
    }
    if(proposalHash(positionPin(pos.event))!==proposalHash(e.position)||proposalHash(amounts(pos.event,e.control))!==proposalHash(e.amounts))return workpaperCorrupt();
    const h={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason};let cmd:V;
    if(e.action==='record_external_control'){
      if(last?.action==='record_external_control'||e.target!==null||e.decision!==null)return workpaperCorrupt();cmd=input({...h,positionRevision:r.position_revision,positionSha256:r.position_sha256,...e.control},cutoff);
      if(proposalHash(terms(cmd))!==proposalHash(e.control))return workpaperCorrupt();
    }else{
      if(last?.action!=='record_external_control'||last.actor===e.actor||proposalHash(e.target)!==proposalHash(controlPin(last))||e.position.sha256!==last.position.sha256||
        proposalHash(e.control)!==proposalHash(last.control))return workpaperCorrupt();
      cmd=input({...h,targetId:e.target.id,targetSha256:e.target.sha256,decision:e.decision},cutoff);
    }
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();await verifyPrivateEvidence(c,job.id,e.control.evidence,false);
    out.push({event:{...e,sha256:r.event_sha256},position:pos,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return out;
}
export async function controlPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT x.job_id,x.cutoff::text AS day,j.branch_id,j.customer_id FROM '+controlTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await controlHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))
    out.push(controlVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:{id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerExternalControls(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const C='/v1/jobs/:jobId/wip-workpaper/positions/:cutoff/control',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(C+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision),ctx=context(req);exact(req.query as V,[]);
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const h=await controlHistory(c,job,cutoff,rev),last=h.at(-1),visible=(r:ControlReceipt|undefined)=>r&&controlVisible(now,r)?r.event:null;
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return visible(last)?{event:last.event}:{event:null,restricted:true};}
      const pos=(await positionHistory(c,job,cutoff)).filter(r=>r.event.decision==='accept').at(-1),p=pos&&positionVisible(now,pos)?pos.event:null;
      const pending=last?.event.action==='record_external_control'?last:undefined,accepted=h.filter(r=>r.event.decision==='accept').at(-1),live=job.state!=='archived';
      const canReview=live&&!!pending&&!!visible(pending)&&pending.event.actor!==now.subject&&now.grants.includes('finance:review');
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,position:p?positionPin(p):null,positionCents:p?.candidate.amounts.positionCents??null,
        latest:visible(last),latestRestricted:!!last&&!visible(last),accepted:visible(accepted),pending:visible(pending),canRecord:live&&!!p&&!pending&&now.grants.includes('finance:write'),
        canReview,canAccept:canReview&&pending?.event.position.sha256===p?.sha256,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(s);
  });
  app.post(C,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=input(req.body as V,cutoff),ctx=context(req),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='record_external_control'?'finance:write':'finance:review',job.branchId);
      const h=await controlHistory(c,job,cutoff),last=h.at(-1),old=(await c.query('SELECT id,request_sha256 FROM '+controlTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){if(old.request_sha256!==hash)return workpaperConflict('This request key belongs to another external control or review.');const r=h.find(i=>i.event.id===old.id)??workpaperCorrupt();return controlVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||(last?.event.revision??0)!==cmd.expectedRevision||(last?.event.sha256??null)!==cmd.expectedSha256)return workpaperConflict('Refresh the current job and control before acting.');
      const pos=(await positionHistory(c,job,cutoff)).filter(r=>r.event.decision==='accept').at(-1);
      let control:V,position:V,derived:V,target=null,decision=null;
      if(cmd.action==='record_external_control'){
        if(!pos||!positionVisible(now,pos)||cmd.positionRevision!==pos.event.revision||cmd.positionSha256!==pos.event.sha256||last?.event.action==='record_external_control')return workpaperConflict('Select the current accepted job position and decide any outstanding comparison.');
        if(cmd.reportDate>workpaperToday())return bad('Use the date on the issued external report through today.');
        control=terms(cmd);const accepted=h.filter(r=>r.event.decision==='accept').at(-1);
        if(accepted&&accepted.event.position.sha256===pos.event.sha256&&proposalHash(accepted.event.control)===proposalHash(control))return workpaperConflict('Change the actual report, evidence or accepted position before recording another comparison.');
        if(control.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,control.evidence,true);
        position=positionPin(pos.event);derived=amounts(pos.event,control);
      }else{
        if(!last||last.event.action!=='record_external_control'||!controlVisible(now,last)||last.event.actor===now.subject||last.event.id!==cmd.targetId||last.event.sha256!==cmd.targetSha256)return workpaperConflict('An independent reviewer must decide the exact pending external control.');
        if(cmd.decision==='accept'&&(!pos||!positionVisible(now,pos)||pos.event.sha256!==last.event.position.sha256))return workpaperConflict('A new accepted position superseded this comparison. Return it and compare the current workpaper.');
        control=last.event.control;position=last.event.position;derived=last.event.amounts;target=controlPin(last.event);decision=cmd.decision;
      }
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,control,position,amounts:derived,decision,target,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+controlTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,document_version_id,position_revision,position_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.event.revision??null,e.previousSha256,now.subject,control.evidence.versionId??null,position.revision,position.sha256,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(s.replayed?200:201).header('Cache-Control','private, no-store').send(s);
  });
}
