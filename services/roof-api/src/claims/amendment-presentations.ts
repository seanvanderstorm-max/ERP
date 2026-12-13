import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay,zone} from '../supplements/package-submissions.js';
import {bad,conflict,corrupt,date,headPin,id,positive,sha,wording,type V} from './amendment-base.js';
import {customerEditionAt} from './amendment-editions.js';
import {decisionAt} from './amendment-decisions.js';
import {appendReset,canReplace,generation,replacementPins} from './amendment-replacement.js';
import {claimId} from './carrier-estimate.js';
import {amendmentAccess,amendmentAt,requestKey} from './customer-amendments.js';

const table='roof_ops.customer_amendment_presentation',channels=['email','mail','in_person','customer_portal','other'];
const select=`SELECT r.*,p.event AS prior,p.event_sha256 AS prior_sha FROM ${table} r LEFT JOIN ${table} p
  ON (p.tenant_id,p.entity_id,p.amendment_id,p.revision)=(r.tenant_id,r.entity_id,r.amendment_id,r.previous_revision)`;
export const personKey=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
function parse(p:V){
  const required=['expectedRevision','expectedSha256','editionRevision','editionSha256','contentSha256','recipientName','intendedSigner','presentedDate','channel','sourceReference'];
  const replacing=p?.action==='replace';
  if(replacing)required.push('action','replacementReason','expectedDecisionRevision','expectedDecisionSha256');
  exact(p,[...required,'timeZone'],required);
  if(!positive(p.editionRevision)||!sha(p.editionSha256)||!sha(p.contentSha256)||!channels.includes(p.channel))return bad('Select the saved edition, its content checksum and the actual presentation channel.');
  if(replacing&&(!Number.isSafeInteger(p.expectedDecisionRevision)||p.expectedDecisionRevision<0||p.expectedDecisionRevision>=2147483647||
    (p.expectedDecisionRevision===0?p.expectedDecisionSha256!==null:!sha(p.expectedDecisionSha256))))return bad('Use the current customer decision revision.');
  return {...headPin(p),...(replacing?{action:'replace',replacementReason:wording(p.replacementReason,500,'the reason for replacement'),
    expectedDecisionRevision:p.expectedDecisionRevision,expectedDecisionSha256:p.expectedDecisionSha256}:{}),
    editionRevision:p.editionRevision,editionSha256:p.editionSha256,contentSha256:p.contentSha256,recipientName:wording(p.recipientName,200,'the actual recipient'),
    intendedSigner:wording(p.intendedSigner,200,'the intended signer'),presentedDate:date(p.presentedDate),channel:p.channel,
    sourceReference:wording(p.sourceReference,200,'the delivery evidence reference'),timeZone:zone(p.timeZone??'America/Chicago')};
}
function chronology(cmd:ReturnType<typeof parse>,edition:V,recordedAt:string){
  if(cmd.presentedDate<calendarDay(edition.createdAt,cmd.timeZone)||cmd.presentedDate>calendarDay(recordedAt,cmd.timeZone))
    return bad('Use an actual presentation date from creation of the saved edition through today in the reporting time zone.');
}
async function checked(c:PoolClient,row:V):Promise<V>{
  const e=row.event,p=row.prior;
  if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.previousSha256!==row.prior_sha||p&&proposalHash(p)!==row.prior_sha||e.amendmentId!==row.amendment_id||e.claimId!==row.claim_id||
    e.jobId!==row.job_id||e.branchId!==row.branch_id||e.editionRevision!==row.edition_revision||e.editionSha256!==row.edition_sha256||
    e.contentSha256!==row.content_sha256||e.decisionStatus!=='pending'||e.financialEffect!=='none')return corrupt();
  const edition=await customerEditionAt(c,e.claimId,e.amendmentId,e.editionRevision);
  if(!edition||edition.id!==e.editionId||edition.sha256!==e.editionSha256||edition.jobId!==e.jobId||edition.branchId!==e.branchId||edition.contentSha256!==e.contentSha256)return corrupt();
  try{
    const cmd=parse({expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...(e.action==='replace'?{action:e.action,replacementReason:e.replacementReason,
      expectedDecisionRevision:e.replacesDecision?.revision??0,expectedDecisionSha256:e.replacesDecision?.sha256??null}:{}),editionRevision:e.editionRevision,editionSha256:e.editionSha256,contentSha256:e.contentSha256,
      recipientName:e.recipientName,intendedSigner:e.intendedSigner,presentedDate:e.presentedDate,channel:e.channel,sourceReference:e.sourceReference,timeZone:e.timeZone});
    chronology(cmd,edition,e.createdAt);
    if(cmd.sourceReference!==e.sourceReference||cmd.recipientName!==e.recipientName||cmd.intendedSigner!==e.intendedSigner||
      proposalHash({claimId:e.claimId,amendmentId:e.amendmentId,...cmd})!==row.request_sha256)return corrupt();
    if(e.action==='replace'){
      const d=e.replacesDecision?await decisionAt(c,e.claimId,e.amendmentId,e.replacesDecision.revision):null;
      const approved=await amendmentAt(c,e.claimId,e.amendmentId,edition.approvalRevision);
      if(!p||!approved||!canReplace({...p,sha256:row.prior_sha},approved,edition,d)||e.activeFromPresentationRevision!==e.revision||
        p.timeZone===e.timeZone&&e.presentedDate<p.presentedDate||
        p.editionId===edition.id&&personKey(p.intendedSigner)===personKey(e.intendedSigner))return corrupt();
      const pins=replacementPins({...p,sha256:row.prior_sha},d,approved);
      if(!Object.entries(pins).every(([k,v])=>proposalHash(v)===proposalHash(e[k])))return corrupt();
    }else if(e.action!==undefined||p&&(p.editionId!==edition.id||personKey(p.intendedSigner)!==personKey(e.intendedSigner)||
      generation(p)!==generation(e)||proposalHash(p.counteroffer??null)!==proposalHash(e.counteroffer??null)))return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function presentationAt(c:PoolClient,claim:string,amendment:string,revision?:number){
  const row=(await c.query(select+' WHERE r.claim_id=$1 AND r.amendment_id=$2 AND ($3::int IS NULL OR r.revision=$3) ORDER BY r.revision DESC LIMIT 1',[claim,amendment,revision??null])).rows[0];
  return row?checked(c,row):null;
}
export async function presentationManifest(c:PoolClient,claims:string[]){
  const out=[],rows=(await c.query(select+' WHERE r.claim_id=ANY($1::uuid[]) ORDER BY r.amendment_id,r.revision',[claims])).rows;
  for(const row of rows)out.push({event:await checked(c,row),requestKey:row.request_key,requestSha256:row.request_sha256});return out;
}
export function registerAmendmentPresentations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/customer-amendments/:amendmentId/presentations',opts={preHandler:guard};
  app.get(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),q=request.query as V;
    exact(q,['beforeRevision'],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid presentation revision cursor.');
    const result=await withScope(pool,ctx,async c=>{
      await amendmentAccess(c,ctx,claim,false);const current=await amendmentAt(c,claim,amendment);
      if(!current)throw new ApiError('NOT_FOUND',404,'Customer amendment not found.');
      const rows=(await c.query(select+' WHERE r.claim_id=$1 AND r.amendment_id=$2 AND ($3::int IS NULL OR r.revision<$3) ORDER BY r.revision DESC LIMIT 26',[claim,amendment,q.beforeRevision??null])).rows;
      const items=[];for(const row of rows.slice(0,25))items.push(await checked(c,row));
      const latest=q.beforeRevision===undefined?items[0]??null:await presentationAt(c,claim,amendment);
      const edition=current.status==='approved_for_presentation'?await customerEditionAt(c,claim,amendment):null;
      const d=await decisionAt(c,claim,amendment);
      const eligibleEdition=edition&&edition.approvalSha256===current.sha256&&(!latest||latest.editionId===edition.id)&&(!d||d.decisionStatus==='pending')
        ?{id:edition.id,revision:edition.revision,sha256:edition.sha256,contentSha256:edition.contentSha256}:null;
      const replacementEdition=edition&&canReplace(latest,current,edition,d)?{id:edition.id,revision:edition.revision,sha256:edition.sha256,contentSha256:edition.contentSha256}:null;
      return {revision:latest?.revision??0,sha256:latest?.sha256??null,eligibleEdition,replacementEdition,decisionRevision:d?.revision??0,decisionSha256:d?.sha256??null,
        latest,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),key=requestKey(request);exact(request.query as V,[]);
    const cmd=parse(request.body as V),requestSha=proposalHash({claimId:claim,amendmentId:amendment,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,true);requireGrant(now,'contracts:create',job.branchId);
      const duplicate=(await c.query(select+' WHERE r.actor=$1 AND r.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.claim_id!==claim||duplicate.amendment_id!==amendment||duplicate.request_sha256!==requestSha)return conflict('This key belongs to another presentation observation.');
        return {event:await checked(c,duplicate),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept presentation observations.');
      const d=await decisionAt(c,claim,amendment);
      if(!cmd.action&&d&&d.decisionStatus!=='pending')return conflict('The current customer decision requires review or controlled replacement.');
      const current=await amendmentAt(c,claim,amendment),edition=await customerEditionAt(c,claim,amendment,cmd.editionRevision);
      if(!current)throw new ApiError('NOT_FOUND',404,'Customer amendment not found.');
      if(!edition||edition.sha256!==cmd.editionSha256||edition.contentSha256!==cmd.contentSha256||current.status!=='approved_for_presentation'||edition.approvalSha256!==current.sha256)
        return conflict('Select the saved customer copy for the current presentation approval.');
      const prior=await presentationAt(c,claim,amendment);
      if((prior?.revision??0)!==cmd.expectedRevision||(prior?.sha256??null)!==cmd.expectedSha256)return conflict('Presentation history changed. Refresh before saving.');
      const different=!!prior&&(prior.editionId!==edition.id||personKey(prior.intendedSigner)!==personKey(cmd.intendedSigner));
      let references:V={};
      if(cmd.action==='replace'){
        if(!prior||!canReplace(prior,current,edition,d)||!different||cmd.expectedDecisionRevision!==(d?.revision??0)||cmd.expectedDecisionSha256!==(d?.sha256??null))
          return conflict('Select a changed pending edition or intended signer and the current decision. An accepted counteroffer requires its newly approved customer copy.');
        if(prior.timeZone===cmd.timeZone&&cmd.presentedDate<prior.presentedDate)return bad('The replacement presentation must be on or after the presentation it replaces.');
        references={...replacementPins(prior,d,current),decisionEventId:randomUUID(),activeFromPresentationRevision:cmd.expectedRevision+1};
      }else if(different)return conflict('The pending edition and intended signer must match the prior presentation.');
      else if(prior?.activeFromPresentationRevision)references={activeFromPresentationRevision:generation(prior),...(prior.counteroffer?{counteroffer:prior.counteroffer}:{})};
      const createdAt=new Date().toISOString();chronology(cmd,edition,createdAt);
      const {expectedRevision,expectedSha256,expectedDecisionRevision,expectedDecisionSha256,...observed}=cmd;
      const e={...observed,...references,id:randomUUID(),editionId:edition.id,claimId:claim,jobId:job.id,branchId:job.branchId,amendmentId:amendment,
        revision:expectedRevision+1,previousSha256:expectedSha256,actor:now.subject,createdAt,decisionStatus:'pending',financialEffect:'none'};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,edition_revision,edition_sha256,
        content_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,amendment,e.id,e.revision,prior?.revision??null,e.previousSha256,now.subject,edition.revision,edition.sha256,
          edition.contentSha256,e,hash,key,requestSha]);
      const event={...e,sha256:hash};if(cmd.action==='replace')await appendReset(c,now,event,d,job.customerId);
      return {event,replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
