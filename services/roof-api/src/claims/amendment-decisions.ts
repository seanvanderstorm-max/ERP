import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {bad,conflict,corrupt,date,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from './amendment-base.js';
import {personKey,presentationAt} from './amendment-presentations.js';
import {generation,resetDigest,resetFacts} from './amendment-replacement.js';
import {customerReply,isResponse,observedCarrierDecisions,responseFacts,responseInput} from './amendment-responses.js';
import {claimId} from './carrier-estimate.js';
import {amendmentAccess,amendmentAt,requestKey} from './customer-amendments.js';

const table='roof_ops.customer_amendment_decision';
const select=`SELECT d.*,p.event AS prior,p.event_sha256 AS prior_sha,a.event#>>'{base,customerId}' AS original_customer_id FROM ${table} d
  JOIN roof_ops.customer_amendment_event a ON (a.tenant_id,a.entity_id,a.amendment_id,a.revision)=(d.tenant_id,d.entity_id,d.amendment_id,1)
  LEFT JOIN ${table} p ON (p.tenant_id,p.entity_id,p.amendment_id,p.revision)=(d.tenant_id,d.entity_id,d.amendment_id,d.previous_revision)`;
const pin=(p:V)=>({id:p.id,revision:p.revision,sha256:p.sha256});
const editionPin=(p:V)=>({id:p.editionId,revision:p.editionRevision,sha256:p.editionSha256,contentSha256:p.contentSha256});
function parse(p:V):V{
  if(isResponse(p?.action))return responseInput(p);
  const required=['action','expectedRevision','expectedSha256'];
  if(p?.action==='record_signature'){
    exact(p,[...required,'presentationRevision','presentationSha256','contentSha256','signerName','signedDate','evidence']);
    if(!positive(p.presentationRevision)||!sha(p.presentationSha256)||!sha(p.contentSha256))return bad('Select the exact presented edition and its original content checksum.');
    return {action:p.action,...headPin(p),presentationRevision:p.presentationRevision,presentationSha256:p.presentationSha256,contentSha256:p.contentSha256,
      signerName:wording(p.signerName,200,'the signer name'),signedDate:date(p.signedDate),evidence:evidence(p.evidence)};
  }
  exact(p,[...required,'reviewNote']);if(!['verify_signature','return_signature'].includes(p.action))return bad('Choose a signature evidence action.');
  return {action:p.action,...headPin(p),reviewNote:wording(p.reviewNote,500,'the independent signature review note')};
}
function observed(cmd:V,p:V,createdAt:string){
  if(cmd.presentationRevision!==p.revision||cmd.presentationSha256!==p.sha256||cmd.contentSha256!==p.contentSha256)
    return conflict('The presentation or original file checksum changed.');
  if(personKey(cmd.signerName)!==personKey(p.intendedSigner))return bad('The identified signer must match the person named on this presentation.');
  if(cmd.signedDate<p.presentedDate||cmd.signedDate>calendarDay(createdAt,p.timeZone))return bad('Enter the actual signature date from presentation through today.');
  return {signerName:cmd.signerName,signedDate:cmd.signedDate,evidence:cmd.evidence};
}
function reviewed(prior:V|null,cmd:V,actor:string){
  if(prior?.decisionStatus!=='awaiting_verification')return conflict('Select a signature observation awaiting independent verification.');
  if(prior.recordedBy===actor)throw new ApiError('SEPARATION_OF_DUTIES',403,'A different staff member must verify or return the signature evidence.');
  return {signerName:prior.signerName,signedDate:prior.signedDate,evidence:prior.evidence,recordedBy:prior.recordedBy,
    ...(prior.counteroffer?{counteroffer:prior.counteroffer}:{}),
    decisionStatus:cmd.action==='verify_signature'?'signed':'pending',reviewNote:cmd.reviewNote};
}
async function checked(c:PoolClient,row:V):Promise<V>{
  const e=row.event,prior=row.prior;
  if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.previousSha256!==row.prior_sha||prior&&proposalHash(prior)!==row.prior_sha||e.amendmentId!==row.amendment_id||e.claimId!==row.claim_id||
    e.jobId!==row.job_id||e.branchId!==row.branch_id||e.customerId!==row.original_customer_id||e.action!==row.action||e.decisionStatus!==row.decision_status||e.financialEffect!=='none'||
    e.presentation?.revision!==row.presentation_revision||e.presentation.sha256!==row.presentation_sha256||(e.evidence?.versionId??null)!==row.document_version_id)return corrupt();
  const p=await presentationAt(c,e.claimId,e.amendmentId,row.presentation_revision);
  if(!p||p.branchId!==e.branchId||p.jobId!==e.jobId||proposalHash(e.presentation)!==proposalHash(pin(p))||proposalHash(e.edition)!==proposalHash(editionPin(p)))return corrupt();
  try{
    if(e.action==='replace_presentation'){
      const replacement=resetFacts(p,prior?{...prior,sha256:row.prior_sha}:null,e.customerId);
      if(proposalHash(replacement)!==row.event_sha256||resetDigest(p)!==row.request_sha256||row.request_key!=='replacement/'+p.id)return corrupt();
      return {...e,sha256:row.event_sha256};
    }
    const pins={expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
    let cmd:V,details:V;
    if(isResponse(e.action)){
      const fields=e.action==='accept_counter_terms'?{note:e.acceptanceNote}:{presentationRevision:p.revision,presentationSha256:p.sha256,contentSha256:p.contentSha256,
        respondentName:e.respondentName,responseDate:e.responseDate,sourceReference:e.sourceReference,...(e.action==='counteroffer'?{counterTerms:e.counterTerms,proposedNetCents:e.proposedNetCents}:{})};
      cmd=parse({action:e.action,...pins,...fields});
      details=responseFacts(cmd,prior?{...prior,sha256:row.prior_sha}:null,p,e.createdAt,e.actor);
      if(e.action==='accept_counter_terms'&&(proposalHash(prior.presentation)!==proposalHash(e.presentation)||proposalHash(prior.edition)!==proposalHash(e.edition)))return corrupt();
      if(e.evidence!==undefined||e.signerName!==undefined||e.signedDate!==undefined)return corrupt();
    }else if(e.action==='record_signature'){
      if(prior&&prior.decisionStatus!=='pending')return corrupt();
      cmd=parse({action:e.action,...pins,presentationRevision:p.revision,presentationSha256:p.sha256,contentSha256:p.contentSha256,signerName:e.signerName,signedDate:e.signedDate,evidence:e.evidence});
      details={...observed(cmd,p,e.createdAt),...(p.counteroffer?{counteroffer:p.counteroffer}:{}),recordedBy:e.actor,reviewNote:null,decisionStatus:'awaiting_verification'};
    }else{
      cmd=parse({action:e.action,...pins,reviewNote:e.reviewNote});details=reviewed(prior,cmd,e.actor);
      if(prior.customerId!==e.customerId||proposalHash(prior.presentation)!==proposalHash(e.presentation)||proposalHash(prior.edition)!==proposalHash(e.edition))return corrupt();
    }
    if(!Object.entries(details).every(([k,v])=>proposalHash(e[k])===proposalHash(v))||proposalHash({claimId:e.claimId,amendmentId:e.amendmentId,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  if(e.evidence)await verifyPrivateEvidence(c,e.jobId,e.evidence,false);return {...e,sha256:row.event_sha256};
}
export async function decisionAt(c:PoolClient,claim:string,amendment:string,revision?:number){
  const row=(await c.query(select+' WHERE d.claim_id=$1 AND d.amendment_id=$2 AND ($3::int IS NULL OR d.revision=$3) ORDER BY d.revision DESC LIMIT 1',[claim,amendment,revision??null])).rows[0];
  return row?checked(c,row):null;
}
export async function decisionManifest(c:PoolClient,claims:string[]){
  const out=[],rows=(await c.query(select+' WHERE d.claim_id=ANY($1::uuid[]) ORDER BY d.amendment_id,d.revision',[claims])).rows;
  for(const row of rows)out.push({event:await checked(c,row),requestKey:row.request_key,requestSha256:row.request_sha256});return out;
}
export function registerAmendmentDecisions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/customer-amendments/:amendmentId/customer-decisions',opts={preHandler:guard};
  app.get(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),q=request.query as V;
    exact(q,['beforeRevision'],[]);if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid decision history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      await amendmentAccess(c,ctx,claim,false);
      const a=await amendmentAt(c,claim,amendment);if(!a)throw new ApiError('NOT_FOUND',404,'Customer amendment not found.');
      const rows=(await c.query(select+' WHERE d.claim_id=$1 AND d.amendment_id=$2 AND ($3::int IS NULL OR d.revision<$3) ORDER BY d.revision DESC LIMIT 26',[claim,amendment,q.beforeRevision??null])).rows;
      const items=[];for(const row of rows.slice(0,25))items.push(await checked(c,row));
      const latest=q.beforeRevision===undefined?items[0]??null:await decisionAt(c,claim,amendment);
      const currentPresentation=await presentationAt(c,claim,amendment);
      return {revision:latest?.revision??0,sha256:latest?.sha256??null,currentPresentation,activeFromPresentationRevision:currentPresentation?generation(currentPresentation):null,
        latest,decisionStatus:latest?.decisionStatus??'pending',carrierDeterminations:await observedCarrierDecisions(c,a),items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),key=requestKey(request);exact(request.query as V,[]);
    const cmd=parse(request.body as V),digest=proposalHash({claimId:claim,amendmentId:amendment,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,true),recording=cmd.action==='record_signature',responding=customerReply(cmd.action);
      requireGrant(now,recording||responding?'contracts:create':'contracts:accept',job.branchId);
      const row=(await c.query(select+' WHERE d.actor=$1 AND d.request_key=$2',[now.subject,key])).rows[0];
      if(row){
        if(row.claim_id!==claim||row.amendment_id!==amendment||row.request_sha256!==digest)return conflict('This key belongs to another customer decision.');
        return {event:await checked(c,row),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot accept a customer decision.');
      const current=await amendmentAt(c,claim,amendment);if(!current)throw new ApiError('NOT_FOUND',404,'Customer amendment not found.');
      const prior=await decisionAt(c,claim,amendment);
      if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return conflict('The decision history changed. Refresh before saving.');
      const createdAt=new Date().toISOString();let p:V|null,details:V;
      if(recording||responding){
        if(recording&&prior&&prior.decisionStatus!=='pending')return conflict('The current customer decision does not accept a signature observation.');
        p=await presentationAt(c,claim,amendment,cmd.presentationRevision);const head=await presentationAt(c,claim,amendment);
        if(!p||!head||head.editionId!==p.editionId||generation(head)!==generation(p)||personKey(head.intendedSigner)!==personKey(p.intendedSigner))return conflict('Choose a receipt for the active presentation of this edition and signer.');
        details=responding?responseFacts(cmd,prior,p,createdAt,now.subject):{...observed(cmd,p,createdAt),...(p.counteroffer?{counteroffer:p.counteroffer}:{}),recordedBy:now.subject,reviewNote:null,decisionStatus:'awaiting_verification'};
      }else{
        if(!prior)return conflict('Select a recorded customer decision.');
        p=await presentationAt(c,claim,amendment,prior.presentation.revision);if(!p)return corrupt();
        details=cmd.action==='accept_counter_terms'?responseFacts(cmd,prior,p,createdAt,now.subject):reviewed(prior,cmd,now.subject);
      }
      if(details.evidence?.kind==='job_document'){
        requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,details.evidence,cmd.action!=='return_signature');
      }
      const e:V={id:randomUUID(),claimId:claim,amendmentId:amendment,jobId:job.id,branchId:job.branchId,customerId:current.base.customerId,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,action:cmd.action,actor:now.subject,createdAt,presentation:pin(p),edition:editionPin(p),...details,financialEffect:'none'};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,action,decision_status,
        presentation_revision,presentation_sha256,document_version_id,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,amendment,e.id,e.revision,prior?.revision??null,e.previousSha256,now.subject,e.action,e.decisionStatus,
          p.revision,p.sha256,e.evidence?.versionId??null,e,hash,key,digest]);return {event:{...e,sha256:hash},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
