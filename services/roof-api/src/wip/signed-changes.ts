import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {contractBasePin,factVisibility,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export const changeTable='roof_ops.wip_signed_change_event';
const keys=['reference','signer','signedDate','effectiveDate','amountCents','description','evidence','reason'];
const dataOf=(p:V)=>Object.fromEntries(keys.map(k=>[k,p[k]]));
const pin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
const digest=(jobId:string,changeId:string|null,p:V)=>proposalHash({jobId,changeId,...p});
function input(p:V):V{
  const shared=['action','expectedRevision','expectedSha256'];
  if(p?.action==='record_change'){
    exact(p,[...shared,'baseRevision','baseSha256',...keys]);const head=headPin(p);
    if(!positive(p.baseRevision)||!sha(p.baseSha256)||typeof p.amountCents!=='string'||!/^(0|-?[1-9]\d{0,14})$/.test(p.amountCents))return bad('Select the verified contract and enter the signed change in whole cents.');
    if(!head.expectedRevision&&(p.reason!==null||p.amountCents==='0'))return bad('Enter the nonzero initial signed change with its original evidence.');
    return {action:p.action,...head,baseRevision:p.baseRevision,baseSha256:p.baseSha256,reference:wording(p.reference,160,'the signed change reference'),
      signer:wording(p.signer,160,'the actual customer signer'),signedDate:sourceDay(p.signedDate),effectiveDate:sourceDay(p.effectiveDate),amountCents:p.amountCents,
      description:sourceParagraph(p.description,1000,'the signed change description'),evidence:evidence(p.evidence),reason:head.expectedRevision?wording(p.reason,500,'the reason for revising this change'):null};
  }
  exact(p,[...shared,'decision','reason']);if(p.action!=='review_change'||!['verify','return'].includes(p.decision))return bad('Choose an independent verification or return.');
  return {action:p.action,...headPin(p),decision:p.decision,reason:sourceParagraph(p.reason,1000,'the review reason')};
}
export type ChangeReceipt={event:V;source:V;requestKey:string;requestSha256:string};
export async function changeHistory(c:PoolClient,job:V,changeId:string,through?:number){
  const {rows}=await c.query('SELECT * FROM '+changeTable+' WHERE job_id=$1 AND change_id=$2 AND ($3::integer IS NULL OR revision<=$3) ORDER BY revision',[job.id,changeId,through??null]);
  const out:ChangeReceipt[]=[],bases=new Map<number,V>();
  for(const r of rows){
    const e=r.event,prev=out.at(-1)?.event;let b=bases.get(r.base_revision);
    if(!b){b=await baseAt(c,job.id,r.base_revision)??workpaperCorrupt();bases.set(r.base_revision,b);}
    if(!e||e.id!==r.id||r.job_id!==job.id||e.jobId!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||e.branchId!==job.branchId||r.branch_id!==job.branchId||
      e.actor!==r.actor||e.changeId!==r.change_id||r.change_id!==changeId||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||(!prev&&e.id!==changeId)||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      b.status!=='verified'||b.sha256!==r.base_sha256||b.customerId!==job.customerId||b.branchId!==job.branchId||proposalHash(contractBasePin(b))!==proposalHash(e.base)||
      (e.data.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    try{
      const shared={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256};let cmd:V;
      if(e.action==='record_change'){
        cmd=input({...shared,baseRevision:b.revision,baseSha256:b.sha256,...e.data});
        if(e.status!=='pending'||e.review!==null||proposalHash(dataOf(cmd))!==proposalHash(e.data))return workpaperCorrupt();
      }else{
        if(!prev||prev.status!=='pending'||e.actor===prev.actor||proposalHash(e.review.proposed)!==proposalHash(pin(prev))||proposalHash(e.data)!==proposalHash(prev.data)||
          proposalHash(e.base)!==proposalHash(prev.base)||e.status!==(e.review.decision==='verify'?'verified':'returned'))return workpaperCorrupt();
        cmd=input({...shared,decision:e.review.decision,reason:e.review.reason});
      }
      if(digest(job.id,prev?changeId:null,cmd)!==r.request_sha256)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    await verifyPrivateEvidence(c,job.id,e.data.evidence,false);out.push({event:{...e,sha256:r.event_sha256},source:b,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return out;
}
export function changeVisible(now:RequestContext,r:ChangeReceipt){return factVisibility(now,r.source)&&(r.event.data.evidence.kind!=='job_document'||now.grants.includes('documents:read'));}
export function directPriceAuthority(history:ChangeReceipt[],cutoff:string,through?:string){
  const accepted=history.filter(r=>r.event.status==='verified'&&r.event.data.effectiveDate<=cutoff);
  const at=through===undefined?accepted.length-1:accepted.findIndex(r=>r.event.sha256===through);
  if(at<0)return null;const r=accepted[at]!,e=r.event,d=e.data;
  const row={sourceKind:'job_signed_change',jobId:e.jobId,changeId:e.changeId,customerId:e.customerId,id:e.id,revision:e.revision,sha256:e.sha256,reference:d.reference,
    baseSha256:e.base.sha256,signedDate:d.signedDate,effectiveDate:d.effectiveDate,verifiedAt:e.createdAt,amountCents:d.amountCents,instrumentSha256:d.evidence.sha256,
    originalInstrumentSha256:accepted[0]!.event.data.evidence.sha256,priorInstrumentSha256s:[...new Set(accepted.slice(0,at).map(a=>a.event.data.evidence.sha256).filter(s=>s!==d.evidence.sha256))],
    apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/signed-changes/'+e.changeId+'/revisions/'+e.revision};
  return {row,privateProof:accepted.slice(0,at+1).some(v=>v.source.evidence.kind==='job_document'||v.event.data.evidence.kind==='job_document')};
}
export async function jobChangeHistories(c:PoolClient,job:V){
  const ids=(await c.query('SELECT change_id FROM '+changeTable+' WHERE job_id=$1 AND revision=1 ORDER BY change_id',[job.id])).rows;
  const out=new Map<string,ChangeReceipt[]>();for(const {change_id} of ids)out.set(change_id,await changeHistory(c,job,change_id));return out;
}
export function registerSignedChanges(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const C='/v1/jobs/:jobId/wip-workpaper/signed-changes',opts={preHandler:guard};
  for(const suffix of ['','/:changeId','/:changeId/revisions/:revision'])app.get(C+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),q=req.query as V;exact(q,suffix?[]:['afterId','limit'],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const docs=now.grants.includes('documents:read'),scope=docs?'available':'restricted',b=await baseAt(c,jobId),base=b?.status==='verified'&&factVisibility(now,b)?contractBasePin(b):null;
      const canRecord=!!base&&job.state!=='archived'&&now.grants.includes('finance:write');
      if(!suffix){
        const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
        const {rows}=await c.query('SELECT h.change_id FROM (SELECT DISTINCT ON(change_id) change_id,document_version_id,base_revision FROM '+changeTable+
          ' WHERE job_id=$1 AND ($2::uuid IS NULL OR change_id>$2) ORDER BY change_id,revision DESC) h JOIN roof_ops.job_amendment_base_event b ON b.job_id=$1 AND b.revision=h.base_revision '+
          'WHERE ($3 OR (h.document_version_id IS NULL AND b.document_version_id IS NULL)) ORDER BY h.change_id LIMIT $4',[jobId,after,docs,limit+1]);
        const items:V[]=[];for(const row of rows.slice(0,limit)){const r=(await changeHistory(c,job,row.change_id)).at(-1)??workpaperCorrupt();if(!changeVisible(now,r))return workpaperCorrupt();items.push(r.event);}
        return {items,nextAfterId:rows.length>limit?items.at(-1)!.changeId:null,canRecord,base,scope,financialEffect:'none'};
      }
      const revision=p.revision===undefined?undefined:workpaperRevision(p.revision),h=await changeHistory(c,job,id(p.changeId),revision),r=h.at(-1)??workpaperMissing();
      if(revision!==undefined&&r.event.revision!==revision)return workpaperMissing();if(!changeVisible(now,r))requireGrant(now,'documents:read',job.branchId);
      if(revision!==undefined)return {event:r.event};
      const active=directPriceAuthority(h,workpaperToday()),canInspectHistory=h.every(item=>changeVisible(now,item));
      return {latest:r.event,active:active&&(!active.privateProof||docs)?active.row:null,scope,canRecord:canInspectHistory&&canRecord&&r.event.base.sha256===base?.sha256&&r.event.status!=='pending',
        canReview:canInspectHistory&&job.state!=='archived'&&r.event.status==='pending'&&r.event.actor!==now.subject&&now.grants.includes('finance:review')&&r.event.base.sha256===base?.sha256,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:changeId'])app.post(C+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),changeId=p.changeId?id(p.changeId):null,key=requestKey(req),cmd=input(req.body as V),hash=digest(jobId,changeId,cmd);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='record_change'?'finance:write':'finance:review',job.branchId);
      const used=(await c.query('SELECT job_id,change_id,id,request_sha256 FROM '+changeTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==hash||used.job_id!==jobId)return workpaperConflict('This key belongs to another signed change action.');
        const r=(await changeHistory(c,job,used.change_id)).find(v=>v.event.id===used.id)??workpaperCorrupt();if(!changeVisible(now,r))requireGrant(now,'documents:read',job.branchId);return {event:r.event,replayed:true};
      }
      const h=changeId?await changeHistory(c,job,changeId):[],prior=h.at(-1)?.event,b=await baseAt(c,jobId);
      if(changeId&&!prior)return workpaperMissing();
      if(h.some(r=>!changeVisible(now,r)))requireGrant(now,'documents:read',job.branchId);
      if(job.state==='archived'||cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null)||b?.status!=='verified'||prior&&prior.base.sha256!==b.sha256)
        return workpaperConflict('Refresh the current signed agreement and change edition before saving.');
      if(!factVisibility(now,b))requireGrant(now,'documents:read',job.branchId);
      const approved=h.filter(v=>v.event.status==='verified'),old=approved.at(-1)?.event;let data:V,review:V|null=null,status:string;
      if(cmd.action==='record_change'){
        if(prior?.status==='pending'||cmd.baseRevision!==b.revision||cmd.baseSha256!==b.sha256)return workpaperConflict('Decide the pending instrument, then select the current verified signed agreement.');
        if(cmd.signedDate>workpaperToday()||cmd.signedDate<b.signedDate||cmd.effectiveDate<b.signedDate||old&&(cmd.signedDate<old.data.signedDate||cmd.effectiveDate<old.data.effectiveDate))return bad('Use the actual signature date and an effective date within the contract lineage.');
        if(cmd.amountCents==='0'&&(!old||old.data.amountCents==='0'))return workpaperConflict('A signed rescission requires a previously verified nonzero change.');
        // An independent review may correct a transcription against the same signed file.
        // A rescission or later signed instrument must carry its own dated evidence.
        if(approved.some(v=>v.event.data.evidence.sha256===cmd.evidence.sha256)&&
          (!old||old.data.evidence.sha256!==cmd.evidence.sha256||cmd.amountCents==='0'||cmd.effectiveDate!==old.data.effectiveDate||cmd.signedDate!==old.data.signedDate||
            old.data.amountCents===cmd.amountCents&&old.data.signer===cmd.signer&&old.data.reference===cmd.reference&&old.data.description===cmd.description))
          return workpaperConflict('Use a distinct signed successor or identify a changed transcription of this exact current instrument.');
        if(cmd.evidence.sha256===b.evidence.sha256)return workpaperConflict('Select the distinct document evidencing the change to the signed base.');
        const duplicate=await c.query('SELECT 1 FROM '+changeTable+" WHERE job_id=$1 AND ($2::uuid IS NULL OR change_id<>$2) AND event#>>'{data,evidence,sha256}'=$3 AND event->>'status'='verified' LIMIT 1",[jobId,changeId,cmd.evidence.sha256]);
        if(duplicate.rowCount)return workpaperConflict('This instrument is already recorded on the job. Open its existing change to correct the observed terms.');
        data=dataOf(cmd);status='pending';
      }else{
        if(!prior||prior.status!=='pending'||now.subject===prior.actor)return workpaperConflict('A different authorized reviewer must decide the pending change.');
        data=prior.data;status=cmd.decision==='verify'?'verified':'returned';review={decision:cmd.decision,reason:cmd.reason,proposed:pin(prior)};
        if(status==='verified'&&(await c.query('SELECT 1 FROM '+changeTable+" WHERE job_id=$1 AND change_id<>$2 AND event#>>'{data,evidence,sha256}'=$3 AND event->>'status'='verified' LIMIT 1",[jobId,changeId,data.evidence.sha256])).rowCount)
          return workpaperConflict('This signed instrument has already been verified on another change.');
      }
      if(data.evidence.kind==='job_document'){requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,data.evidence,status!=='returned');}
      const eid=randomUUID(),e={id:eid,changeId:changeId??eid,jobId,branchId:job.branchId,customerId:job.customerId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        actor:now.subject,action:cmd.action,status,createdAt:new Date().toISOString(),base:contractBasePin(b),data,review,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+changeTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,change_id,id,revision,previous_revision,previous_sha256,base_revision,base_sha256,actor,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',[now.tenantId,now.entityId,e.branchId,jobId,e.customerId,e.changeId,e.id,e.revision,
          prior?.revision??null,e.previousSha256,b.revision,b.sha256,now.subject,data.evidence.versionId??null,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
